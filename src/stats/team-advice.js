// Recomendaciones para todo el equipo. Cada una sale de un dato medido y pide un mínimo de casos.
import { spanText } from "./performance.js";

export const MIN_TEAM_CHATS = 10;
const MIN_MESSAGES = 40, GOAL = 0.8;
const percent = (a, b) => `${Math.round(a / b * 100)}%`;
const hourText = hour => hour % 24 === 0 ? "12 a.m." : hour === 12 ? "12 p.m." : hour < 12 ? `${hour} a.m.` : `${hour - 12} p.m.`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const NEEDS = { "Servicio médico": "servicio médico", "Alta en el IMSS": "alta en el IMSS", "Semanas cotizadas": "semanas cotizadas", INFONAVIT: "INFONAVIT", AFORE: "AFORE" };

// Las 3 horas seguidas con más mensajes de clientes.
export function peakHours(heat) {
  const byHour = Array.from({ length: 24 }, (_, hour) => heat.reduce((total, day) => total + day[hour], 0));
  let best = { from: 0, n: -1 };
  for (let from = 0; from <= 21; from += 1) { const n = byHour[from] + byHour[from + 1] + byHour[from + 2]; if (n > best.n) best = { from, n }; }
  return { ...best, to: best.from + 3 };
}

export function teamAdvice(stats, performance, settings) {
  const items = [], target = settings.target * 60000, team = performance.equipo;
  const add = (titulo, detalle, accion, urgente = false) => items.push({ titulo, detalle, accion, urgente });

  // Lo urgente se avisa aunque haya pocos chats.
  const late = stats.esperando.filter(item => item.con_asesor && item.espera > target).length;
  if (late) add(`${plural(late, "cliente espera", "clientes esperan")} a un asesor`, `Llevan más de ${settings.target} min sin respuesta.`, "Repartir estos chats entre quienes estén disponibles y contestarlos primero.", true);

  if (stats.asignados >= MIN_TEAM_CHATS) {
    if (stats.medibles >= MIN_TEAM_CHATS && stats.cumplen / stats.medibles < GOAL) {
      const missed = stats.medibles - stats.cumplen, silent = Math.max(0, stats.medibles - stats.contestados);
      const never = silent > missed / 2;
      add(`Se contesta a tiempo ${percent(stats.cumplen, stats.medibles)} de los chats nuevos`,
        never ? `La causa principal: ${silent} de los ${missed} que fallaron siguen sin respuesta.` : `La causa principal es la demora: el tiempo usual es ${spanText(stats.primera.mediana)}.`,
        never ? "Revisar dos veces al día los chats sin contestar y pasarlos a otro asesor si nadie los toma." : "Acordar que todos saluden en cuanto llega el chat, aunque la explicación venga después.");
    }
    if (performance.lento && stats.primera.n >= MIN_TEAM_CHATS) add(`El equipo se atrasa ${performance.lento.label}`, `Tarda ${spanText(performance.lento.slow)}, contra ${spanText(performance.lento.other)} el resto del día.`, "Tener más asesores activos en ese horario o escalonar comidas y descansos.");
    const timed = stats.asesores.filter(item => item.primera.n >= 5).map(item => item.primera.mediana);
    if (timed.length >= 2) {
      const fast = Math.min(...timed), slow = Math.max(...timed);
      if (slow >= 3 * Math.max(fast, 60000) && slow > target) add("Hay mucha diferencia entre asesores", `El más rápido contesta en ${spanText(fast)} y el más lento en ${spanText(slow)}.`, "Que el más rápido comparta cómo organiza sus chats. En Desempeño está el detalle de cada uno.");
    }
    if (team.sin_seguimiento >= 5) add(`${team.sin_seguimiento} clientes dejaron de contestar y nadie les volvió a escribir`, "Llevan más de un día sin un segundo mensaje.", "Definir un segundo mensaje el mismo día. En WhatsApp, después de 24 horas sin que el cliente escriba solo se puede mandar una plantilla.");
    if (stats.completos / stats.asignados < 0.7) add(`Solo ${percent(stats.completos, stats.asignados)} de los chats llega con todos los datos`, "A los demás les falta al menos un dato: nombre, edad, ocupación, necesidad o CURP.", "Que el asesor pida lo que falta en su primer mensaje; la nota interna le dice qué es.");
    const upset = stats.motivos.find(item => item.label === "molestia")?.n || 0;
    if (upset >= 3 && upset / stats.asignados >= 0.1) add(`${upset} clientes llegaron molestos con el asesor`, `Son ${percent(upset, stats.asignados)} de los chats asignados.`, "Leer esos chats en Auditoría para encontrar qué los molestó y corregirlo.");
    const top = stats.necesidades[0];
    if (top && top.n >= MIN_TEAM_CHATS && top.n / (stats.asignados + stats.con_mia) >= 0.4) add(`Lo que más buscan es ${NEEDS[top.label] || top.label}`, `Lo pidió ${percent(top.n, stats.asignados + stats.con_mia)} de los clientes.`, "Preparar respuestas rápidas en Chatwoot con costos, requisitos y dudas frecuentes de ese servicio.");
    if (!team.ventas) add("No hay ventas marcadas", "Ningún chat del periodo tiene la etiqueta venta.", "Pedir a todos que la pongan al cerrar; así se sabrá qué funciona mejor.");
  }
  if (stats.mensajes_cliente >= MIN_MESSAGES) {
    const peak = peakHours(stats.calor);
    if (peak.n / stats.mensajes_cliente >= 0.3) add(`La hora fuerte es de ${hourText(peak.from)} a ${hourText(peak.to)}`, `Ahí llega ${percent(peak.n, stats.mensajes_cliente)} de los mensajes de clientes.`, "Evitar juntas y comidas de todo el equipo en ese horario.");
    if (stats.fuera_horario / stats.mensajes_cliente >= 0.2) add(`${percent(stats.fuera_horario, stats.mensajes_cliente)} de los mensajes llega fuera de horario`, `El horario de atención es de ${hourText(settings.from)} a ${hourText(settings.to).replace(/\.$/, "")}.`, "Dejar un asesor de guardia o empezar el día contestando lo que llegó en la noche.");
  }
  if (stats.mia.n >= 20 && stats.mia.mediana > 60000) add("Mía está tardando en contestar", `Su tiempo usual es ${spanText(stats.mia.mediana)}.`, "Revisar el servicio en EasyPanel y el saldo de OpenAI.");
  return { suficientes: stats.asignados >= MIN_TEAM_CHATS, items: items.sort((a, b) => Number(b.urgente) - Number(a.urgente)) };
}
