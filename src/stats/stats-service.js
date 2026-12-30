import fs from "node:fs";
import path from "node:path";
import { buildPerformance } from "./performance.js";
import { teamAdvice } from "./team-advice.js";
import { buildStats, compact } from "./service-stats.js";

const PARALLEL = 4, WAIT_MS = 6000, RETRY_MS = 60 * 1000, KEEP_MS = 120 * 24 * 60 * 60 * 1000;

export function cleanSettings(raw = {}) {
  const from = Number(raw.from), to = Number(raw.to), target = Number(raw.target);
  const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map(Number))].filter(day => Number.isInteger(day) && day >= 0 && day <= 6).sort();
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > 24 || from >= to) throw new Error("La hora de inicio debe ser menor que la de cierre");
  if (!days.length) throw new Error("Elige al menos un día de atención");
  if (!Number.isInteger(target) || target < 1 || target > 1440) throw new Error("La meta debe ser de 1 a 1440 minutos");
  const espera = raw.espera === undefined ? 20 : Number(raw.espera);
  if (!Number.isInteger(espera) || espera < 5 || espera > 1440) throw new Error("La espera con Mía debe ser de 5 a 1440 minutos");
  // rotar: pasar el chat si el asesor no contesta. espera: minutos sin que el cliente le conteste a Mía.
  // disponibles: asignar solo a quien está Disponible en Chatwoot.
  return { from, to, days, target, rotar: raw.rotar !== false, espera, disponibles: raw.disponibles !== false };
}

// Guarda solo la hora y el autor de cada mensaje (no el texto) para no volver a pedir a Chatwoot lo que no cambió.
export class StatsService {
  constructor({ config, chatwoot, memories, audit, filePath }) {
    Object.assign(this, { config, chatwoot, memories, audit, filePath });
    this.chats = {};
    this.settings = { from: config.ai.startHour, to: config.ai.endHour, days: [0, 1, 2, 3, 4, 5, 6], target: 15, rotar: true, espera: 20, disponibles: true };
    this.errors = new Map(); this.inflight = new Map(); this.queue = []; this.running = 0; this.saveTimer = null;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, "utf8"));
      this.chats = saved.chats || {};
      if (saved.settings) this.settings = cleanSettings(saved.settings);
    } catch (error) { if (error.code !== "ENOENT") console.error("Estadísticas: se vuelven a calcular:", error.message); }
  }

  save() {
    for (const [id, chat] of Object.entries(this.chats)) if (Date.now() - chat.activity > KEEP_MS) delete this.chats[id];
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ settings: this.settings, chats: this.chats }), "utf8");
    fs.renameSync(tmp, this.filePath);
  }
  saveSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; try { this.save(); } catch (error) { console.error("Estadísticas:", error.message); } }, 3000);
    this.saveTimer.unref?.();
  }
  setSettings(raw) { this.settings = cleanSettings(raw); this.save(); return this.settings; }

  // Lee un chat de Chatwoot, con pocas consultas a la vez.
  read(row) {
    if (this.inflight.has(row.id)) return this.inflight.get(row.id);
    const task = new Promise(resolve => this.queue.push(async () => {
      try {
        const since = row.asignado ? row.asignado - 24 * 60 * 60 * 1000 : 0;
        const { messages } = await this.audit.messages(row.id, since);
        this.chats[row.id] = { activity: row.actividad, m: messages.map(item => compact(item, this.config.chatwoot.agentId)).filter(Boolean) };
        this.errors.delete(row.id); this.saveSoon();
      } catch (error) { this.errors.set(row.id, Date.now()); console.warn(`Estadísticas ${row.id}: ${error.message}`); }
      finally { this.inflight.delete(row.id); resolve(); }
    }));
    this.inflight.set(row.id, task);
    this.pump();
    return task;
  }
  pump() {
    while (this.running < PARALLEL && this.queue.length) {
      this.running += 1;
      this.queue.shift()().finally(() => { this.running -= 1; this.pump(); });
    }
  }

  async chatsIn(from, until) {
    const { items, truncated } = await this.audit.list(from, until, "asignado");
    const failedLately = id => Date.now() - (this.errors.get(id) || 0) < RETRY_MS;
    const stale = items.filter(row => this.chats[row.id]?.activity !== row.actividad && !failedLately(row.id));
    if (stale.length) await Promise.race([Promise.all(stale.map(row => this.read(row))), new Promise(resolve => setTimeout(resolve, WAIT_MS))]);
    const ready = items.filter(row => this.chats[row.id]);
    const chats = ready.map(row => {
      const memory = this.memories.data?.[String(row.id)];
      return { ...row, kind: memory?.handoff?.kind || null, completo: Boolean(memory) && row.datos_completos, mensajes: this.chats[row.id].m };
    });
    return { chats, estado: {
      settings: this.settings, truncated,
      pendientes: items.filter(row => this.inflight.has(row.id)).length,
      sin_leer: items.filter(row => failedLately(row.id)).length,
    } };
  }

  async get(from, until, onlyHours) {
    const { chats, estado } = await this.chatsIn(from, until);
    const options = { settings: this.settings, onlyHours, timezone: this.config.ai.timezone };
    const result = buildStats(chats, options);
    return { ...estado, ...result, recomendaciones: teamAdvice(result, buildPerformance(chats, options), this.settings) };
  }

  async performance(from, until, onlyHours) {
    const { chats, estado } = await this.chatsIn(from, until);
    return { ...estado, ...buildPerformance(chats, { settings: this.settings, onlyHours, timezone: this.config.ai.timezone }) };
  }
}
