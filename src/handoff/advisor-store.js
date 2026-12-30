import fs from "node:fs";
import path from "node:path";

// Días como en JavaScript: 0 = domingo … 6 = sábado.
export const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const LEGACY_DAYS = { weekday: [1, 2, 3, 4, 5], saturday: [6], sunday: [0] };
const MAX_ASSIGNMENTS = 20000;

function cleanDays(days) {
  return [...new Set((Array.isArray(days) ? days : []).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
}

// Convierte los turnos anteriores (entre semana / sábado / domingo) en una sola lista de asesores con días.
export function advisorsFromGroups(groups = {}) {
  const byId = new Map();
  for (const [group, days] of Object.entries(LEGACY_DAYS)) {
    for (const agent of groups?.[group] || []) {
      const id = Number(agent?.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const item = byId.get(id) || { id, name: String(agent.name || `Agente ${id}`).trim(), active: false, days: [] };
      if (agent.enabled !== false) { item.active = true; item.days = cleanDays([...item.days, ...days]); }
      byId.set(id, item);
    }
  }
  return [...byId.values()];
}

// Asesores, días en que reciben chats y a quién le tocó cada conversación.
// El turno siempre es de quien lleva más tiempo sin recibir un chat entre los que trabajan ese día.
export class AdvisorStore {
  constructor(filePath, { legacyFile = null, defaults = {} } = {}) {
    this.filePath = filePath;
    this.state = { version: 1, advisors: [], assignments: {}, shares: {} };
    this.queue = Promise.resolve();
    this.load(legacyFile, defaults);
  }

  load(legacyFile, defaults) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        this.state = { version: 1, advisors: saved.advisors || [], assignments: saved.assignments || {}, shares: saved.shares || {} };
        return;
      } catch (error) {
        // No se pisa un archivo dañado: se guarda aparte para poder revisarlo.
        fs.renameSync(this.filePath, `${this.filePath}.danado-${Date.now()}`);
        console.error("Asesores: el archivo estaba dañado y se guardó aparte:", error.message);
      }
    }
    let legacy = {};
    try { if (legacyFile && fs.existsSync(legacyFile)) legacy = JSON.parse(fs.readFileSync(legacyFile, "utf8"))?.groups || {}; }
    catch (error) { console.error("Asesores: no se pudo leer la rotación anterior:", error.message); }
    const groups = {};
    for (const group of Object.keys(LEGACY_DAYS)) groups[group] = legacy[group]?.length ? legacy[group] : defaults[group] || [];
    this.state.advisors = advisorsFromGroups(groups);
    this.write();
  }

  write() {
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
    fs.renameSync(tmp, this.filePath);
  }

  exclusive(fn) {
    const task = this.queue.then(fn);
    this.queue = task.catch(() => {});
    return task;
  }

  list() { return structuredClone(this.state.advisors); }

  // Asesores que reciben chats ese día, en el orden en que les toca.
  queueFor(day) {
    return this.list()
      .filter(advisor => advisor.active && advisor.days.includes(day))
      .sort((a, b) => String(a.last_assigned_at || "").localeCompare(String(b.last_assigned_at || "")));
  }

  // Por turno: quienes no tienen porcentaje. Los de porcentaje solo reciben su parte.
  poolFor(day) { return this.queueFor(day).filter(advisor => !advisor.percent); }

  // Decide de quién es un chat que acaba de llegar. Cada parte acumula su porcentaje y gana la que va más atrasada,
  // así el reparto queda parejo desde los primeros chats. Devuelve el asesor con porcentaje o null (por turno).
  decide({ day, available = null }) {
    return this.exclusive(() => {
      const fixed = this.queueFor(day).filter(advisor => advisor.percent && (advisor.fijo || !available || available.has(advisor.id)));
      if (!fixed.length) return null;
      const total = fixed.reduce((sum, advisor) => sum + advisor.percent, 0), pool = this.poolFor(day).length > 0;
      const parts = fixed.map(advisor => ({ key: String(advisor.id), advisor, weight: pool ? advisor.percent / 100 : advisor.percent / total }));
      if (pool && total < 100) parts.push({ key: "turno", advisor: null, weight: 1 - total / 100 });
      const shares = this.state.shares;
      for (const part of parts) shares[part.key] = (shares[part.key] || 0) + part.weight;
      const winner = parts.reduce((best, part) => shares[part.key] > shares[best.key] + 1e-9 ? part : best);
      shares[winner.key] -= 1;
      this.write();
      return winner.advisor;
    });
  }

  uncoveredDays() { return [1, 2, 3, 4, 5, 6, 0].filter(day => !this.queueFor(day).length); }

  assignment(id) { return this.state.assignments[String(id)] || null; }

  assignmentsSince(iso) {
    return Object.entries(this.state.assignments).filter(([, item]) => item.at >= iso).map(([id, item]) => ({ conversation_id: Number(id), ...item }));
  }

  // Quita a alguien del panel (no lo borra de Chatwoot). Sus chats ya asignados no cambian.
  remove({ id, name }) {
    return this.exclusive(() => {
      const agentId = Number(id);
      if (!Number.isInteger(agentId) || agentId <= 0) throw new Error("Asesor inválido");
      let advisor = this.state.advisors.find(item => item.id === agentId);
      if (!advisor) this.state.advisors.push(advisor = { id: agentId, name: String(name || `Agente ${agentId}`).trim().slice(0, 80) });
      Object.assign(advisor, { active: false, days: [], hidden: true, percent: 0 });
      this.state.shares = {};
      this.write();
    });
  }

  // Guardar a alguien también lo regresa al panel si estaba quitado.
  // percent: parte fija de los chats que llegan (0 = por turno). directo: se le asigna sin que Mía escriba.
  // fijo: recibe aunque no esté Disponible y no se le quita el chat.
  save({ id, name, active, days, percent, directo, fijo }) {
    return this.exclusive(() => {
      const agentId = Number(id);
      if (!Number.isInteger(agentId) || agentId <= 0) throw new Error("Asesor inválido");
      const nextDays = cleanDays(days);
      if (active && !nextDays.length) throw new Error("Elige al menos un día para que reciba chats");
      const current = this.state.advisors.find(advisor => advisor.id === agentId);
      const next = { ...(current || {}), id: agentId, name: String(name || current?.name || `Agente ${agentId}`).trim().slice(0, 80), active: Boolean(active), days: nextDays, hidden: false };
      next.percent = percent === undefined ? current?.percent || 0 : Number(percent);
      next.directo = directo === undefined ? Boolean(current?.directo) : directo === true;
      next.fijo = fijo === undefined ? Boolean(current?.fijo) : fijo === true;
      if (!Number.isInteger(next.percent) || next.percent < 0 || next.percent > 100) throw new Error("El porcentaje debe ser un número de 1 a 100");
      const others = this.state.advisors.filter(advisor => advisor.id !== agentId && advisor.active).reduce((sum, advisor) => sum + (advisor.percent || 0), 0);
      if (next.active && next.percent && others + next.percent > 100) throw new Error(`Los porcentajes suman más de 100. Quedan ${100 - others}% libres`);
      if ((current?.percent || 0) !== next.percent || Boolean(current?.active) !== next.active) this.state.shares = {};
      if (current) Object.assign(current, next); else this.state.advisors.push(next);
      this.write();
      return structuredClone(next);
    });
  }

  // Asigna al siguiente asesor. Un cliente que regresa vuelve con el mismo si trabaja ese día.
  // `reserved`: asesor con porcentaje al que le tocó el chat; con `only` no se intenta con nadie más.
  assign({ conversationId, day, assignFn, available = null, reserved = 0, only = false }) {
    return this.exclusive(async () => {
      const today = this.queueFor(day), previousId = this.state.assignments[String(conversationId)]?.agent_id;
      if (!today.length) return { status: "skipped", reason: "no_agents_configured" };
      const free = advisor => !available || available.has(advisor.id) || advisor.fijo;
      const first = today.filter(advisor => (advisor.id === previousId || (!previousId && advisor.id === reserved)) && free(advisor));
      const pool = this.poolFor(day), rest = (pool.length ? pool : today).filter(advisor => free(advisor) && !first.some(item => item.id === advisor.id));
      const queue = only ? first : [...first, ...rest];
      if (!queue.length) return { status: "skipped", reason: "no_agents_available" };
      return this.place(conversationId, queue, assignFn, at => ({ first_at: at, turnos: [] }));
    });
  }

  // El asesor no contestó: pasa a uno que no lo haya tenido en esta vuelta.
  reassign({ conversationId, day, assignFn, available = null }) {
    return this.exclusive(async () => {
      const current = this.state.assignments[String(conversationId)];
      if (!current) return { status: "skipped", reason: "no_assignment" };
      const used = new Set([current.agent_id, ...(current.turnos || []).map(turn => turn.id)]);
      const queue = this.poolFor(day).filter(advisor => !used.has(advisor.id) && (!available || available.has(advisor.id)));
      if (!queue.length) return { status: "skipped", reason: "no_more_advisors" };
      return this.place(conversationId, queue, assignFn, at => ({
        first_at: current.first_at || current.at,
        turnos: [...(current.turnos || []), { id: current.agent_id, nombre: current.agent_name, desde: current.at, hasta: at }],
      }));
    });
  }

  // Si Chatwoot rechaza a un asesor, prueba con el que sigue.
  async place(conversationId, queue, assignFn, extra) {
    const key = String(conversationId), errors = [];
    for (const advisor of queue) {
      try { await assignFn(advisor); }
      catch (error) { errors.push(`${advisor.name}: ${error.message}`); continue; }
      // Nunca dos iguales: con chats en el mismo instante el turno dejaría de ser parejo.
      this.lastTime = Math.max(Date.now(), (this.lastTime || 0) + 1);
      const at = new Date(this.lastTime).toISOString();
      const stored = this.state.advisors.find(item => item.id === advisor.id);
      stored.last_assigned_at = at;
      delete this.state.assignments[key];
      this.state.assignments[key] = { agent_id: advisor.id, agent_name: advisor.name, at, watch: !advisor.fijo, ...extra(at) };
      const ids = Object.keys(this.state.assignments);
      if (ids.length > MAX_ASSIGNMENTS) {
        ids.sort((a, b) => this.state.assignments[a].at.localeCompare(this.state.assignments[b].at));
        for (const old of ids.slice(0, ids.length - MAX_ASSIGNMENTS)) delete this.state.assignments[old];
      }
      // El chat ya quedó asignado en Chatwoot: un fallo de disco no debe repetir la asignación.
      try { this.write(); } catch (error) { console.error("Asesores: no se pudo guardar la asignación:", error.message); }
      return { status: "completed", agent: { id: advisor.id, name: advisor.name }, assigned_at: at, skipped: errors };
    }
    return { status: "failed", error: errors.join(" | ") };
  }

  // Chats recién asignados que esperan la primera respuesta del asesor.
  watched() { return Object.entries(this.state.assignments).filter(([, item]) => item.watch).map(([id, item]) => ({ conversation_id: Number(id), ...item })); }
  change(id, patch) { return this.exclusive(() => { const item = this.state.assignments[String(id)]; if (item) { Object.assign(item, patch); this.write(); } }); }
  stopWatching(id) { return this.change(id, { watch: false }); }
  markNotified(id) { return this.change(id, { avisado: true }); }
}
