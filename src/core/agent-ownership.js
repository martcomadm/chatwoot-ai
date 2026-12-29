// Conversaciones que ya atiende una persona del equipo, aunque no estén asignadas a ella.
//
// Casos reales 23 al 26-oct: Isela Galicia, Yair Ruiz y otros asesores abren el chat desde el número de
// MARTCOM ("Muchas gracias por recibir mi llamada, por este medio seguiremos nuestra comunicación.
// Regáleme un mensaje de confirmación"). El cliente contestaba "Sí" y Mia le preguntaba qué necesitaba,
// le recomendaba un plan o le pedía su nombre, a clientes que ya pagan su servicio con esa asesora.

import { messagesOf } from "../utils/conversation.js";

function norm(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

function isOutgoing(m) {
  return m?.message_type === 1 || m?.message_type === "outgoing";
}

function isActivity(m) {
  return m?.message_type === 2 || m?.message_type === "activity";
}

// true si el primer mensaje público de la conversación lo mandó una persona del equipo (no Mia) y Mia
// todavía no ha escrito nada: el chat lo abrió un asesor y es suyo.
export function agentStartedConversation(conversation, miaAgentId, selfSenders = null) {
  const msgs = messagesOf(conversation)
    .filter(m => m && m.private !== true && !isActivity(m))
    .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
  if (!msgs.length) return false;
  const isHuman = m => isOutgoing(m)
    && !selfSenders?.isOwn?.(m)
    && String(m?.sender_type || m?.sender?.type || "").toLowerCase() === "user"
    && (selfSenders?.tracking || Number(m?.sender_id || m?.sender?.id || 0) !== Number(miaAgentId));
  if (!isHuman(msgs[0])) return false;
  return !msgs.some(m => isOutgoing(m) && !isHuman(m));
}

// 19-nov (#11962 Arcadia, #11839): una persona del equipo escribió al último ("¿Me dice qué clínica le queda
// cerca?") y el cliente le contestó a ella; Mia respondía con su mensaje del expediente. Igual que el rescate de
// chats (pending-sweep.js): si quien contestó al último fue una persona, ese mensaje del cliente es suyo.
// Cuenta solo si la persona escribió en las últimas `windowMs` y después de que el chat se regresó a Mia.
export function personAnsweredLast(conversation, batchIds = [], { miaAgentId, selfSenders = null, sinceIso = null, windowMs = 24 * 3600 * 1000 } = {}) {
  const ids = new Set(batchIds.map(String));
  const msgs = messagesOf(conversation)
    .filter(m => m && m.private !== true && !isActivity(m))
    .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
  const firstBatch = msgs.find(m => ids.has(String(m.id)));
  if (!firstBatch) return null;
  const startAt = Number(firstBatch.created_at || 0);
  const notice = m => /^¡Gracias por escribir a MARTCOM! Nuestro horario de atención es/.test(String(m?.content || "").trim());
  const before = msgs.filter(m => isOutgoing(m) && !notice(m) && Number(m.created_at || 0) <= startAt);
  const last = before.at(-1);
  if (!last) return null;
  const isHuman = m => !selfSenders?.isOwn?.(m)
    && String(m?.sender_type || m?.sender?.type || "").toLowerCase() === "user"
    && (selfSenders?.tracking || Number(m?.sender_id || m?.sender?.id || 0) !== Number(miaAgentId));
  if (!isHuman(last)) return null;
  // 8-dic (#12348): el equipo llevaba el chat (vigencia, fecha de pago, "¿tuvo algún inconveniente para pagar?") y la
  // clienta contestó dos días después "salí de la ciudad, cancelo todo": Mia le contestó "para iniciar no pagas nada".
  // Si los últimos mensajes fueron todos del equipo, el chat sigue siendo suyo hasta 7 días.
  let trailing = 0;
  for (let i = before.length - 1; i >= 0 && isHuman(before[i]); i--) trailing++;
  const window = trailing >= 3 ? Math.max(windowMs, 7 * 24 * 3600 * 1000) : windowMs;
  const at = Number(last.created_at || 0) * 1000;
  if (!at || startAt * 1000 - at > window) return null;
  const since = Date.parse(sinceIso || "");
  if (Number.isFinite(since) && at <= since) return null;
  return { by: last?.sender?.name || null, at: new Date(at).toISOString() };
}

// Palabras que siguen a "que siga / que continúe" y no son nombres de asesores.
const NOT_A_NAME = new Set(["sin", "con", "igual", "asi", "activo", "activa", "vigente", "cotizando", "pagando", "corriendo", "normal", "bien", "mismo", "misma", "el", "la", "los", "las", "mi", "mis", "su", "sus", "mas", "siempre", "todo", "mientras", "hasta", "desde", "en", "por", "para", "cuando", "como", "si", "no", "ya", "aun", "todavia", "despues", "luego", "un", "una", "contando", "sumando", "funcionando", "vigencia", "seguro", "servicio", "afiliado", "afiliada", "inscrito", "inscrita", "dado", "dada", "de"]);

// "Ya tengo asesora, es Isela Galicia", "Mi asesor es…", "Solo una cosa más, me atiende la Srta. Isela".
// Devuelve el nombre si lo dice, true si no, o null.
export function mentionsOwnAdvisor(text = "") {
  const v = norm(text).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!v) return null;
  const title = "(?:(?:la|el|srita|srta|senorita|sr|senor|lic|licenciada|licenciado)\\s+)*";
  const patterns = [
    new RegExp(`\\bya tengo (?:mi |una |un )?(?:asesor|asesora|hacedor|ejecutiva|ejecutivo)\\b(?:\\s+(?:es|se llama|y es|que es))?\\s*${title}([a-z]+(?: [a-z]+)?)?`),
    new RegExp(`\\b(?:mi|su) (?:asesor|asesora|hacedor|ejecutiva|ejecutivo) (?:es|se llama)\\s+${title}([a-z]+(?: [a-z]+)?)`),
    new RegExp(`\\bme (?:atiende|esta atendiendo|lleva el tramite)\\s+${title}([a-z]+(?: [a-z]+)?)`),
    new RegExp(`\\bprefiero (?:seguir|continuar) con\\s+${title}([a-z]+(?: [a-z]+)?)`),
    new RegExp(`\\bque (?:siga|continue) (?:gestionando |atendiendome |con mi tramite )?${title}([a-z]+(?: [a-z]+)?)`),
  ];
  for (const re of patterns) {
    const m = v.match(re);
    if (!m) continue;
    // "Si quiero que siga sin interrupción", "que continúe activo/vigente" (caso real 5-nov: se pasó la
    // conversación a "Sin Interrupcion"). Hablan de su seguro, no de un asesor.
    const first = String(m[1] || "").split(" ")[0];
    if (NOT_A_NAME.has(first)) continue;
    const name = String(m[1] || "").replace(/\b(?:gracias|saludos|y|pero|con|mi|tramite)\b.*$/, "").trim();
    if (!name || /^(?:que|para|de|el|la|en|es|un|una|el tramite)$/.test(name)) return true;
    return name.replace(/\b\w/g, c => c.toUpperCase());
  }
  return null;
}

// Ya es cliente de MARTCOM: "Ya estoy inscrita", "Ya tengo ese plan", "Ya estoy pagando el plan 2",
// "Ya pago el servicio con ustedes" (casos reales 21 al 25-oct).
export function existingClient(text = "") {
  const v = norm(text);
  return /\bya (?:estoy|soy) (?:inscrit[oa]|client[ea]|afiliad[oa] con ustedes|dad[oa] de alta con ustedes)\b|\bya tengo (?:ese|el|mi|este) (?:plan|paquete|servicio con ustedes)\b|\bya (?:estoy|estaba) pagando (?:el |mi |este |ese )?(?:plan|paquete|servicio)\b|\bya (?:pago|le pago|les pago) (?:el servicio|mi servicio|el plan|con ustedes)\b|\bya tengo (?:\d+|varios|unos) meses (?:pagando|con ustedes)\b/.test(v)
    // 19-nov (#10957): "Hoy haré el pago acordado, Yair" recibió preguntas de qué buscaba. Habla de un pago de su
    // servicio: es cliente (lo ve Cobranza / Atención), no prospecto.
    || /\b(?:el )?pago acordado\b|\b(?:hoy|manana|ahorita|en un rato|el (?:lunes|martes|miercoles|jueves|viernes|sabado))\s+(?:hare|hago|realizo|realizare|deposito|depositare|transfiero|mando) (?:el|mi) (?:pago|deposito|transferencia)\b|\bya (?:hice|realice|di|mande) (?:el|mi) (?:pago|deposito|transferencia)\b|\b(?:aqui (?:esta|le mando|te mando)|le (?:mando|envio)) (?:el|mi) comprobante\b|\bcomprobante de (?:la )?(?:transferencia|pago|deposito)\b/.test(v)
    // 23-nov (#12218): "Ya estoy contigo en el IMSS" recibió el resumen de los planes y su comprobante en PDF, la
    // pregunta de qué plan le interesa.
    // 29-nov (#12527): "Pensé que me tenían en cuenta como cliente activo", "con lo que aporto a ustedes" (recibió el Plan 2).
    || /\bme (?:tenian|tienen|tenia) (?:en cuenta )?(?:como )?(?:cliente|afiliad[oa]|en sus (?:afiliados|clientes))\b|\bcon lo que (?:les |le )?(?:aporto|pago|doy) a ustedes\b/.test(v)
    // 22-dic (export 17-dic): clientes con el mensaje de cobranza del equipo: "Este es el pago del mes de diciembre",
    // "Ya pagué!!", "Ya lo había pagado el 4", "Me envían recordatorios de pago pero pagué antes".
    || /\b(?:este es|aqui esta|le envio|te envio|le mando|te mando) el pago (?:del|de este|de) mes\b|\bel pago del mes de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|^\W*ya pague\W*$|\bya (?:lo |la )?(?:habia|avia|abia) pagado\b|\b(?:me )?(?:envian|mandan|llegan|llega) (?:los |el )?recordatorios? de pago\b/.test(v)
    // 28-dic (#13781): "solo recibí un mensaje que no había dado el pago" (mensaje de Cobranza).
    || /\b(?:recibi|me llego|me mandaron|me enviaron|llego)\s+(?:un|el|este)\s+mensaje\b.{0,40}\b(?:pago|pagos|adeudo|mensualidad|cobro)\b/.test(v)
    || /\bya (?:estoy|estamos|soy) (?:contigo|con ustedes|afiliad[oa] con ustedes|cliente de ustedes)\b|(?:^|[^a-z])comprobante\w*.*\.(?:pdf|jpe?g|png)\b/.test(v);
}

export function ownAdvisorReply(name) {
  return typeof name === "string"
    ? `Perfecto, gracias por avisarme. Le aviso a ${name} para que continúe contigo por este medio.`
    : "Perfecto, gracias por avisarme. Le aviso a tu asesor para que continúe contigo por este medio.";
}

export const EXISTING_CLIENT_TEXT = "Gracias por avisarme. Como ya eres cliente, le paso tu conversación a nuestro equipo de Atención a Clientes para que te ayude con lo que necesitas. Ya les dejo el contexto para que no tengas que repetirlo.";
