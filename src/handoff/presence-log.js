import fs from "node:fs";
import path from "node:path";

const GAP_MS = 5 * 60 * 1000, KEEP_MS = 120 * 24 * 60 * 60 * 1000;
const STATES = ["online", "busy", "offline"];
const connected = estado => estado === "online" || estado === "busy";

// Registro de cuándo cambia la disponibilidad de cada asesor. Chatwoot no guarda ese historial, así que se revisa cada minuto.
export class PresenceLog {
  constructor(filePath) {
    this.filePath = filePath;
    this.seenPath = `${filePath}.visto`;
    this.events = [];        // { id, nombre, estado, at, inicial? }; estado null = sin registro
    this.seen = 0;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try { if (fs.existsSync(filePath)) this.events = JSON.parse(fs.readFileSync(filePath, "utf8")).events || []; }
    catch (error) { fs.renameSync(filePath, `${filePath}.danado-${Date.now()}`); console.error("Conexiones: el archivo estaba dañado y se guardó aparte:", error.message); }
    try { this.seen = Number(fs.readFileSync(this.seenPath, "utf8")) || 0; } catch {}
    this.last = new Map();
    for (const event of this.events) this.last.set(event.id, event);
  }

  write(filePath, text) { const tmp = `${filePath}.tmp`; fs.writeFileSync(tmp, text, "utf8"); fs.renameSync(tmp, filePath); }
  add(event) { this.events.push(event); this.last.set(event.id, event); }

  record(users, now = Date.now()) {
    let changed = false;
    // El servicio estuvo apagado o Chatwoot no respondió: ese rato queda como "sin registro".
    if (this.seen && now - this.seen > GAP_MS) {
      for (const [id, event] of this.last) if (event.estado) { this.add({ id, nombre: event.nombre, estado: null, at: this.seen }); changed = true; }
    }
    const present = new Set();
    for (const user of users) {
      const id = Number(user.id), estado = user.availability_status, nombre = user.available_name || user.name || `Agente ${id}`;
      if (!id || !STATES.includes(estado)) continue;
      present.add(id);
      const previous = this.last.get(id);
      if (previous?.estado === estado) { previous.nombre = nombre; continue; }
      this.add({ id, nombre, estado, at: now, ...(previous?.estado ? {} : { inicial: true }) });
      changed = true;
    }
    for (const [id, event] of this.last) if (event.estado && !present.has(id)) { this.add({ id, nombre: event.nombre, estado: null, at: now }); changed = true; }
    this.seen = now;
    if (changed) {
      // Se conserva el último estado de cada quien aunque sea viejo.
      this.events = this.events.filter(event => event.at > now - KEEP_MS || this.last.get(event.id) === event);
      this.write(this.filePath, JSON.stringify({ events: this.events }));
    }
    this.write(this.seenPath, String(now));
  }

  // days: [{ fecha, dia, desde, hasta }]. Devuelve un renglón por asesor y día.
  report(days, { names = new Map(), expected = () => false, hidden = new Set() } = {}) {
    const byAgent = new Map();
    for (const event of this.events) { if (!byAgent.has(event.id)) byAgent.set(event.id, []); byAgent.get(event.id).push(event); }
    const rows = [];
    for (const [id, events] of byAgent) {
      if (hidden.has(id)) continue;
      const spans = events.map((event, i) => ({ estado: event.estado, desde: event.at, hasta: events[i + 1]?.at ?? Math.max(this.seen, event.at), exacto: !event.inicial, sigue: i === events.length - 1, corte: events[i + 1]?.estado === null })).filter(span => span.estado);
      for (const day of days) {
        const tramos = spans.filter(span => span.desde < day.hasta && span.hasta >= day.desde && (span.hasta > day.desde || span.sigue))
          .map(span => ({ estado: span.estado, desde: Math.max(span.desde, day.desde), hasta: Math.min(span.hasta, day.hasta), exacto: span.exacto && span.desde >= day.desde, sigue: span.sigue && span.hasta < day.hasta, cruza: span.hasta > day.hasta, corte: span.corte && span.hasta <= day.hasta }));
        const on = tramos.filter(span => connected(span.estado));
        if (!tramos.length || (!on.length && !expected(id, day.dia))) continue;
        const total = estado => tramos.filter(span => span.estado === estado).reduce((sum, span) => sum + span.hasta - span.desde, 0);
        const lastOn = on.at(-1);
        rows.push({
          fecha: day.fecha, id, nombre: names.get(id) || events.at(-1).nombre,
          entrada: on[0]?.desde ?? null, entrada_exacta: Boolean(on[0]?.exacto),
          salida: lastOn && !lastOn.sigue && !lastOn.cruza ? lastOn.hasta : null, conectado: Boolean(lastOn?.sigue),
          // cruza: seguía conectado a medianoche. sin_registro: se perdió el registro mientras estaba conectado.
          cruza: Boolean(lastOn?.cruza), sin_registro: Boolean(lastOn?.corte),
          disponible: total("online"), ocupado: total("busy"),
          desconexiones: tramos.filter((span, i) => span.estado === "offline" && i > 0 && connected(tramos[i - 1].estado)).length,
          tramos: tramos.map(({ estado, desde, hasta, exacto }) => ({ estado, desde, hasta, exacto })),
        });
      }
    }
    return rows.sort((a, b) => b.fecha.localeCompare(a.fecha) || (a.entrada ?? Infinity) - (b.entrada ?? Infinity) || a.nombre.localeCompare(b.nombre, "es"));
  }

  startedAt() { return this.events[0]?.at || null; }
}
