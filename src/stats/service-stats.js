// Niveles de servicio calculados con la hora real de cada mensaje.
import { isIncoming } from "../utils/conversation.js";

const MIN = 60 * 1000, HOUR = 60 * MIN, QUARTER = 15 * MIN;
const norm = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
// "Gracias", "ok" o un emoji no están esperando respuesta.
export const isCourtesy = text => {
  const value = norm(text).replace(/[^\p{L}\p{N}?]+/gu, " ").trim();
  return !value || /^(?:(?:muchas|mil|muchisimas|ok|okay|okey|vale|va|si|claro|perfecto|excelente|muy|bien|de|acuerdo|esta|gracias|igualmente|listo|enterad[oa]|hasta|luego|buen[oa]?s?|dias?|tardes?|noches?)(?: |$))+$/.test(value);
};

// Mensaje compacto: [hora, quién, id de usuario, es cortesía]. Quién: c = cliente, m = Mía, a = persona.
export function compact(message, miaId) {
  if (message.private || ![0, 1, "incoming", "outgoing"].includes(message.message_type)) return null;
  const at = Number(message.created_at) > 0 ? (Number(message.created_at) < 1e12 ? Number(message.created_at) * 1000 : Number(message.created_at)) : Date.parse(message.created_at);
  if (!Number.isFinite(at)) return null;
  if (isIncoming(message)) return [at, "c", 0, !message.attachments?.length && isCourtesy(message.content) ? 1 : 0];
  if (String(message.sender?.type || "").toLowerCase().includes("bot")) return [at, "b", 0, 0];
  const id = Number(message.sender?.id) || 0;
  return [at, id === miaId ? "m" : "a", id, 0];
}

export function localClock(timezone) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" });
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }, cache = new Map();
  return time => {
    const key = Math.floor(time / QUARTER);
    if (!cache.has(key)) {
      const part = Object.fromEntries(format.formatToParts(new Date(key * QUARTER)).map(item => [item.type, item.value]));
      cache.set(key, { day: days[part.weekday], hour: Number(part.hour), date: `${part.year}-${part.month}-${part.day}` });
    }
    return cache.get(key);
  };
}

// Tiempo transcurrido; con `hours` cuenta solo lo que cae dentro del horario de atención.
export function elapsed(from, to, hours, clock) {
  if (!hours) return Math.max(0, to - from);
  let total = 0;
  for (let time = from; time < to;) {
    const next = Math.min(to, (Math.floor(time / QUARTER) + 1) * QUARTER), local = clock(time);
    if (hours.days.includes(local.day) && local.hour >= hours.from && local.hour < hours.to) total += next - time;
    time = next;
  }
  return total;
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
const summary = values => ({ n: values.length, mediana: percentile(values, 0.5), p90: percentile(values, 0.9) });

// Cada espera del cliente: desde que escribe hasta que alguien le contesta.
export function waits(messages) {
  const out = [];
  let start = null, real = false;
  for (const [at, who, id, courtesy] of messages) {
    if (who === "c") { if (start === null || !real) { if (!courtesy) { start = at; real = true; } } }
    else if (who !== "b" && start !== null) { out.push({ start, end: at, who, id }); start = null; real = false; }
  }
  if (start !== null) out.push({ start, end: null });
  return out;
}

const BUCKETS = [["Hasta 5 min", 5 * MIN], ["5 a 15 min", 15 * MIN], ["15 a 60 min", HOUR], ["1 a 4 horas", 4 * HOUR], ["Más de 4 horas", Infinity]];

// chats: [{ id, asignado, asignado_id, asignado_a, status, nombre, url, necesidad, kind, completo, mensajes }]
export function buildStats(chats, { settings, onlyHours = false, timezone, now = Date.now() }) {
  const clock = localClock(timezone), hours = onlyHours ? settings : null, target = settings.target * MIN;
  const span = (from, to) => elapsed(from, to, hours, clock);
  const mia = [], toAssign = [], first = [], later = [], heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const advisors = new Map(), senders = new Map(), byDay = new Map(), byHour = Array.from({ length: 24 }, () => []), waiting = [];
  const buckets = BUCKETS.map(([label]) => ({ label, n: 0 }));
  const count = { asignados: 0, contestados: 0, sin_contestar: 0, cumplen: 0, medibles: 0, cerrados: 0, mensajes_cliente: 0, fuera_horario: 0, completos: 0, con_mia: 0, cambios: 0 };
  const reasons = {}, needs = {};
  const inHours = time => { const local = clock(time); return settings.days.includes(local.day) && local.hour >= settings.from && local.hour < settings.to; };

  for (const chat of chats) {
    const since = chat.asignado ? chat.asignado - 24 * HOUR : 0;
    const messages = chat.mensajes.filter(item => item[0] >= since);
    for (const [at, who] of messages) if (who === "c") {
      const local = clock(at);
      heat[local.day][local.hour] += 1; count.mensajes_cliente += 1;
      if (!inHours(at)) count.fuera_horario += 1;
    }
    const chatWaits = waits(messages);
    for (const wait of chatWaits) if (wait.end) {
      const time = span(wait.start, wait.end);
      if (wait.who === "m") mia.push(time);
      else if (chat.asignado && wait.start >= chat.asignado) {
        later.push(time);
        if (!senders.has(wait.id)) senders.set(wait.id, []);
        senders.get(wait.id).push(time);
      }
    }
    // Espera quien escribió y no tiene respuesta, y también quien ya fue asignado y su asesor aún no le escribe.
    const reply = chat.asignado ? messages.find(item => item[1] === "a" && item[0] >= chat.asignado) : null;
    const open = chatWaits.at(-1), openSince = open && !open.end ? open.start : null;
    const waitingSince = chat.asignado && !reply ? Math.min(chat.asignado, openSince ?? Infinity) : openSince;
    if (waitingSince && chat.status !== "cerrado") waiting.push({ id: chat.id, nombre: chat.nombre, asesor: chat.asesor || (chat.asignado ? chat.asignado_a : "Mía"), con_asesor: Boolean(chat.asignado), espera: span(waitingSince, now), url: chat.url });
    if (chat.necesidad) for (const need of chat.necesidad.split(", ")) needs[need] = (needs[need] || 0) + 1;
    if (!chat.asignado) { count.con_mia += 1; continue; }

    count.asignados += 1;
    if (chat.status === "cerrado") count.cerrados += 1;
    if (chat.completo) count.completos += 1;
    reasons[chat.kind || "otro"] = (reasons[chat.kind || "otro"] || 0) + 1;
    const entry = messages.find(item => item[1] === "c" && item[0] <= chat.asignado);
    if (entry) toAssign.push(span(entry[0], chat.asignado));

    const time = span(chat.asignado, reply ? reply[0] : now);
    // Sin contestar pero todavía dentro de la meta: aún no cuenta ni a favor ni en contra.
    const measurable = Boolean(reply) || time > target, ok = Boolean(reply) && time <= target;
    const local = clock(chat.asignado);
    if (!byDay.has(local.date)) byDay.set(local.date, { fecha: local.date, asignados: 0, medibles: 0, cumplen: 0 });
    const day = byDay.get(local.date);
    const advisorOf = (id, nombre) => {
      if (!advisors.has(id)) advisors.set(id, { id, nombre, asignados: 0, perdidos: 0, sin_contestar: 0, medibles: 0, cumplen: 0, cerrados: 0, tiempos: [] });
      return advisors.get(id);
    };
    // El cliente espera desde la primera asignación; cada asesor responde solo por el tiempo que lo tuvo.
    for (const turn of chat.turnos || []) { const item = advisorOf(turn.id, turn.nombre); item.asignados += 1; item.perdidos += 1; item.medibles += 1; count.cambios += 1; }
    const advisor = advisorOf(chat.asignado_id, chat.asignado_a), own = span(chat.turno_desde || chat.asignado, reply ? reply[0] : now);
    day.asignados += 1; advisor.asignados += 1;
    if (chat.status === "cerrado") advisor.cerrados += 1;
    if (measurable) { count.medibles += 1; day.medibles += 1; }
    if (ok) { count.cumplen += 1; day.cumplen += 1; }
    if (reply || own > target) advisor.medibles += 1;
    if (reply && own <= target) advisor.cumplen += 1;
    if (reply) {
      count.contestados += 1; first.push(time); advisor.tiempos.push(own); byHour[local.hour].push(time);
      buckets[BUCKETS.findIndex(([, max]) => time <= max)].n += 1;
    } else { count.sin_contestar += 1; advisor.sin_contestar += 1; }
  }

  const sorted = object => Object.entries(object).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
  return {
    ...count,
    mia: summary(mia), asignacion: summary(toAssign), primera: summary(first), siguientes: summary(later),
    distribucion: [...buckets, { label: "Sin contestar", n: count.sin_contestar }],
    asesores: [...advisors.values()].map(({ tiempos, ...item }) => ({ ...item, primera: summary(tiempos), siguientes: summary(senders.get(item.id) || []) })).sort((a, b) => b.asignados - a.asignados),
    dias: [...byDay.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)),
    horas: byHour.map((values, hour) => ({ hora: hour, ...summary(values) })),
    calor: heat, esperando: waiting.sort((a, b) => b.espera - a.espera),
    motivos: sorted(reasons), necesidades: sorted(needs),
  };
}
