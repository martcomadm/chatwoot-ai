// Desempeño por asesor: solo datos medidos y recomendaciones con los chats que las respaldan.
import { elapsed, localClock, percentile, waits } from "./service-stats.js";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const MIN_CHATS = 5;                 // con menos chats no se juzga a nadie
const GOAL = 0.8;                           // se espera que 8 de cada 10 cumplan la meta
const BLOCKS = [["en la madrugada", 0, 6], ["en la mañana", 6, 12], ["en la tarde", 12, 19], ["en la noche", 19, 24]];
const blockOf = hour => BLOCKS.find(([, from, to]) => hour >= from && hour < to)[0];
const ratio = (a, b) => b ? a / b : null;
const percent = value => `${Math.round(value * 100)}%`;

export function spanText(ms) {
  const minutes = Math.round(ms / MIN);
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `${Math.floor(minutes / 1440)} d${Math.floor(minutes % 1440 / 60) ? ` ${Math.floor(minutes % 1440 / 60)} h` : ""}`;
}
const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const link = (chat, note = "") => ({ id: chat.id, nombre: chat.nombre, url: chat.url, nota: note });

// Bloque del día con respuesta claramente más lenta que el resto (mínimo 3 chats en cada lado).
function slowBlock(items) {
  let worst = null;
  for (const [label] of BLOCKS) {
    const inside = items.filter(item => item.block === label).map(item => item.time), rest = items.filter(item => item.block !== label).map(item => item.time);
    if (inside.length < 3 || rest.length < 3) continue;
    const slow = percentile(inside, 0.5), other = percentile(rest, 0.5);
    if (slow >= 1.5 * Math.max(other, MIN) && slow - other >= 5 * MIN && (!worst || slow > worst.slow)) worst = { label, slow, other };
  }
  return worst;
}

export function buildPerformance(chats, { settings, onlyHours = true, timezone, now = Date.now() }) {
  const clock = localClock(timezone), hours = onlyHours ? settings : null, target = settings.target * MIN;
  const span = (from, to) => elapsed(from, to, hours, clock);
  const people = new Map();

  for (const chat of chats) {
    if (!chat.asignado) continue;
    const personOf = (id, nombre) => {
      if (!people.has(id)) people.set(id, { id, nombre, asignados: 0, perdidos: [], reasignados: 0, contestados: 0, cumplen: 0, medibles: 0, cerrados: 0, ventas: 0, mensajes: 0, first: [], later: [], waiting: [], unanswered: [], cold: [], good: 0, errors: [], days: new Map() });
      return people.get(id);
    };
    // Chats que se le quitaron por no contestar a tiempo.
    for (const turn of chat.turnos || []) { const lost = personOf(turn.id, turn.nombre); lost.asignados += 1; lost.medibles += 1; lost.perdidos.push(link(chat, `pasó a ${chat.asignado_a}`)); }
    const id = chat.asignado_id, start = chat.turno_desde || chat.asignado, person = personOf(id, chat.asignado_a);
    person.asignados += 1;
    const messages = chat.mensajes.filter(item => item[0] >= start);
    // Sin identificador (por ejemplo, contestó desde el teléfono) se toma como suyo.
    const own = messages.filter(item => item[1] === "a" && (item[2] === id || !item[2]));
    const reassigned = Boolean(chat.asesor_id) && chat.asesor_id !== id;
    for (const [at] of own) {
      const local = clock(at), minute = local.hour * 60 + new Date(at).getUTCMinutes();
      const day = person.days.get(local.date) || { fecha: local.date, chats: new Set(), mensajes: 0, first: minute, last: minute };
      day.chats.add(chat.id); day.mensajes += 1; day.first = Math.min(day.first, minute); day.last = Math.max(day.last, minute);
      person.days.set(local.date, day); person.mensajes += 1;
    }
    if (reassigned && !own.length) { person.reasignados += 1; continue; }
    if (reassigned) person.reasignados += 1;
    if (chat.status === "cerrado") person.cerrados += 1;
    if (chat.etiquetas?.includes("venta")) person.ventas += 1;
    if (chat.revision?.result === "bien") person.good += 1;
    if (chat.revision?.result === "error") person.errors.push(link(chat, chat.revision.note));

    const reply = own[0], time = span(start, reply ? reply[0] : now);
    if (reply || time > target) person.medibles += 1;
    if (reply) {
      person.contestados += 1; person.first.push({ time, block: blockOf(clock(start).hour) });
      if (time <= target) person.cumplen += 1;
    } else if (time > target && chat.status !== "cerrado") person.unanswered.push({ ...link(chat, spanText(time)), time });

    const list = waits(messages);
    for (const wait of list) if (wait.end && wait.who === "a" && wait.start > (reply?.[0] ?? Infinity) && (wait.id === id || !wait.id)) person.later.push(span(wait.start, wait.end));
    const open = list.at(-1);
    if (reassigned || chat.status === "cerrado") continue;
    if (reply && open && !open.end && span(open.start, now) > target) person.waiting.push({ ...link(chat, spanText(span(open.start, now))), time: span(open.start, now) });
    // El asesor escribió, el cliente dejó de contestar hace más de un día y no hubo un segundo intento.
    const last = messages.at(-1);
    if (reply && last[1] === "a" && now - last[0] > DAY && !chat.etiquetas?.some(label => ["venta", "cliente", "no_quiere_el_servicio", "rechazado", "ya_tiene_servicio"].includes(label))) {
      const lastClient = messages.findLastIndex(item => item[1] === "c");
      const firstTry = messages.slice(lastClient + 1).find(item => item[1] === "a");
      if (last[0] - firstTry[0] < HOUR) person.cold.push(link(chat, `hace ${spanText(now - last[0])}`));
    }
  }

  const list = [...people.values()], all = key => list.flatMap(person => person[key]);
  const sum = key => list.reduce((total, person) => total + person[key], 0);
  const team = {
    asignados: sum("asignados"), cumple: ratio(sum("cumplen"), sum("medibles")), primera: percentile(all("first").map(item => item.time), 0.5), siguientes: percentile(all("later"), 0.5),
    ventas: sum("ventas"), conversion: ratio(sum("ventas"), sum("asignados") - sum("reasignados") - all("perdidos").length), esperando: all("waiting").length + all("unanswered").length, sin_seguimiento: all("cold").length,
  };

  const asesores = list.map(person => {
    const first = person.first.map(item => item.time), handled = person.asignados - person.reasignados - person.perdidos.length;
    const days = [...person.days.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
    const byTime = items => [...items].sort((a, b) => b.time - a.time).map(({ time: _time, ...item }) => item);
    const data = {
      id: person.id, nombre: person.nombre, asignados: person.asignados, reasignados: person.reasignados, perdidos: person.perdidos.length, contestados: person.contestados, sin_contestar: person.unanswered.length, esperando: person.waiting.length,
      cumplen: person.cumplen, medibles: person.medibles, cumple: ratio(person.cumplen, person.medibles), primera: percentile(first, 0.5), siguientes: percentile(person.later, 0.5),
      cerrados: person.cerrados, ventas: person.ventas, conversion: ratio(person.ventas, handled), sin_seguimiento: person.cold.length, mensajes: person.mensajes,
      dias_activos: days.length, chats_dia: days.length ? Math.round(days.reduce((total, day) => total + day.chats.size, 0) / days.length * 10) / 10 : null,
      inicio: percentile(days.map(day => day.first), 0.5), fin: percentile(days.map(day => day.last), 0.5),
      revisados_bien: person.good, revisados_error: person.errors.length, dias: days.map(day => ({ fecha: day.fecha, chats: day.chats.size, mensajes: day.mensajes })),
      suficientes: handled + person.perdidos.length >= MIN_CHATS,
    };
    const areas = [], strengths = [];
    // Lo urgente se avisa siempre, aunque haya pocos chats.
    if (person.unanswered.length) areas.push({ urgente: true, titulo: `${n(person.unanswered.length, "cliente asignado sigue", "clientes asignados siguen")} sin primera respuesta`, accion: "Escribirles hoy, empezando por el que más ha esperado.", chats: byTime(person.unanswered) });
    if (person.waiting.length) areas.push({ urgente: true, titulo: `${n(person.waiting.length, "cliente espera", "clientes esperan")} que le contesten`, accion: "Contestar primero estos chats antes de tomar nuevos.", chats: byTime(person.waiting) });
    if (person.perdidos.length) areas.push({ titulo: `Se le quitaron ${n(person.perdidos.length, "chat", "chats")} por no contestar a tiempo`, accion: "Si no va a estar disponible, conviene apagarlo en Asesores para que no reciba chats.", chats: person.perdidos });
    if (person.errors.length) areas.push({ titulo: `${n(person.errors.length, "chat marcado", "chats marcados")} con error en la auditoría`, accion: "Revisar juntos las notas y acordar cómo responder la próxima vez.", chats: person.errors });
    if (data.suficientes) {
      if (person.medibles >= MIN_CHATS && data.cumple < GOAL) {
        const slow = slowBlock(person.first);
        areas.push({
          titulo: `Contesta a tiempo ${percent(data.cumple)} de sus chats nuevos`,
          detalle: `Se espera al menos ${percent(GOAL)} en ${settings.target} min o menos. ${data.primera === null ? "" : `Su tiempo usual es ${spanText(data.primera)}.`}${slow ? ` Se atrasa más ${slow.label}: ${spanText(slow.slow)}, contra ${spanText(slow.other)} el resto del día.` : ""}`.trim(),
          accion: slow ? `Reforzar su atención ${slow.label} o darle menos chats a esa hora.` : "Mandar un saludo en cuanto le llega el chat, aunque la explicación venga después.", chats: [],
        });
      }
      if (person.later.length >= MIN_CHATS && data.siguientes > 2 * target) areas.push({ titulo: `Tarda ${spanText(data.siguientes)} en seguir la plática`, detalle: `Es su tiempo usual después de la primera respuesta${team.siguientes !== null && list.length > 1 ? `; el del equipo es ${spanText(team.siguientes)}` : ""}.`, accion: "Tener listas las respuestas de costos, requisitos y formas de pago.", chats: [] });
      if (person.cold.length >= 2) areas.push({ titulo: `${person.cold.length} clientes dejaron de contestar y no hubo un segundo intento`, accion: "Dar seguimiento el mismo día. En WhatsApp, después de 24 horas sin que el cliente escriba solo se puede mandar una plantilla.", chats: person.cold });
      if (team.ventas >= 5 && list.length > 1 && handled >= 10 && data.conversion < team.conversion / 2) areas.push({ titulo: `Cierra ${percent(data.conversion)} de sus chats en venta`, detalle: `El equipo cierra ${percent(team.conversion)}.`, accion: "Escuchar cómo cierran los asesores con más ventas y revisar en qué punto se pierden sus clientes.", chats: [] });

      if (person.medibles >= MIN_CHATS && data.cumple >= GOAL) strengths.push(`Contesta a tiempo ${percent(data.cumple)} de sus chats nuevos.`);
      const others = percentile(list.filter(item => item !== person).flatMap(item => item.first.map(x => x.time)), 0.5);
      if (others !== null && first.length >= MIN_CHATS && data.primera < others * 0.75) strengths.push(`Su primera respuesta (${spanText(data.primera)}) es más rápida que la del resto del equipo (${spanText(others)}).`);
      if (!person.unanswered.length && !person.waiting.length) strengths.push("No tiene clientes esperando.");
      if (team.ventas >= 5 && list.length > 1 && handled >= 10 && data.conversion > team.conversion * 1.25) strengths.push(`Cierra ${percent(data.conversion)} de sus chats en venta; el equipo, ${percent(team.conversion)}.`);
      if (person.good >= 3 && !person.errors.length) strengths.push(`Sus ${person.good} chats auditados salieron bien.`);
    }
    return { ...data, areas, fortalezas: strengths };
  }).sort((a, b) => b.asignados - a.asignados || a.nombre.localeCompare(b.nombre, "es"));

  // Recomendaciones para el equipo completo.
  const general = [], firsts = all("first"), slow = slowBlock(firsts);
  if (slow && firsts.length >= 10) general.push(`El equipo contesta más lento ${slow.label}: ${spanText(slow.slow)}, contra ${spanText(slow.other)} el resto del día. Conviene tener más asesores a esa hora.`);
  if (team.esperando) general.push(`Hay ${n(team.esperando, "cliente esperando", "clientes esperando")} respuesta de un asesor. Es lo primero por atender.`);
  if (team.sin_seguimiento >= 5) general.push(`${team.sin_seguimiento} clientes dejaron de contestar y nadie les volvió a escribir. Un segundo mensaje el mismo día puede recuperar parte de ellos.`);
  if (team.asignados >= 10 && !team.ventas) general.push("Ningún chat tiene la etiqueta venta. Si los asesores la ponen al cerrar, aquí se podrá ver quién vende más.");
  return { equipo: team, general, asesores, lento: slow };
}
