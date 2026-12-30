// Datos que Mía junta antes de pasar el chat a un asesor.
import { INTENTS } from "../intent/catalog.js";

export const MIA_NAME = "Mía";
export const MIA_INTRO = "Hola, soy Mía, asistente virtual de MARTCOM.";

// Veces que se pide cada dato. Al llegar al límite se sigue con lo demás: ningún chat se queda atorado.
export const MAX_ASKS = { necesidad_principal: 2, nombre: 3, edad: 3, actividad: 3, curp: 3, nss: 1 };
const WAIT_MS = 2 * 60 * 60 * 1000;

const NOT_AVAILABLE = ["unavailable", "no_disponible", "declined", "refused"];
const LATER = ["promised_later", "searching", "ask_later"];
const NO_NEED = new Set([undefined, null, INTENTS.OTRO, INTENTS.INFORMACION_GENERAL, INTENTS.COTIZACION, INTENTS.NSS, INTENTS.CURP, INTENTS.CONFIANZA_EMPRESA, INTENTS.LLAMADA, INTENTS.CITA, INTENTS.SEGUIMIENTO, INTENTS.PAGO, INTENTS.QUEJA]);

const present = value => value !== null && value !== undefined && value !== "";

export function timesAsked(memory, key) {
  return Number(memory?.intentos?.[key] ?? ((memory?.preguntas_realizadas || []).includes(key) ? 1 : 0));
}

export function hasNeed(memory) {
  return present(memory?.necesidad_principal) || Object.values(memory?.intereses || {}).some(Boolean) || !NO_NEED.has(memory?.intent?.id);
}

// "Mañana te la mando", "la estoy buscando": no se insiste durante un rato.
export function waitingForClient(memory, key, now = Date.now()) {
  if (!LATER.includes(memory?.slots?.[`${key}_estado`])) return false;
  const since = Date.parse(memory?.data_collection?.last_state_at || "");
  return !Number.isFinite(since) || now - since < WAIT_MS;
}

function done(memory, key) {
  if ((memory?.resolved_questions || []).includes(key)) return true;
  if (key === "necesidad_principal") return hasNeed(memory);
  if (key === "curp") return Boolean(memory?.curp_recibida) || memory?.slots?.curp_disponible === false || NOT_AVAILABLE.includes(memory?.slots?.curp_estado);
  if (key === "nss") return Boolean(memory?.nss_recibido) || present(memory?.slots?.nss_estado);
  return present(memory?.[key]);
}

const ACTIONS = { necesidad_principal: "preguntar_necesidad", nombre: "preguntar_nombre", edad: "preguntar_edad", actividad: "preguntar_actividad", curp: "solicitar_curp", nss: "solicitar_nss" };

export function planCapture(memory) {
  const order = memory?.intent?.id === INTENTS.COTIZACION_SEMANAS
    ? ["necesidad_principal", "edad", "nombre", "actividad", "curp", "nss"]
    : ["necesidad_principal", "nombre", "edad", "actividad", "curp", "nss"];
  for (const key of order) {
    if (done(memory, key) || timesAsked(memory, key) >= MAX_ASKS[key]) continue;
    if (key === "curp" && waitingForClient(memory, key)) return { action: "esperar_o_continuar_sin_dato_sensible", question_key: null };
    return { action: ACTIONS[key], question_key: key, rephrase: timesAsked(memory, key) > 0 };
  }
  return { action: "transferir", question_key: null };
}

const LABELS = { necesidad_principal: "necesidad", nombre: "nombre", edad: "edad", actividad: "ocupación", curp: "CURP" };
export function missingData(memory) {
  return Object.keys(LABELS).filter(key => !(key === "necesidad_principal" ? hasNeed(memory) : key === "curp" ? memory?.curp_recibida : present(memory?.[key]))).map(key => LABELS[key]);
}

// La CURP trae la fecha de nacimiento: el carácter 17 es dígito para nacidos antes del 2000 y letra después.
export function birthDateFromCurp(curp) {
  const match = /^[A-Z]{4}(\d{2})(\d{2})(\d{2})[HM][A-Z]{5}([A-Z0-9])\d$/.exec(String(curp || ""));
  return match ? `${/\d/.test(match[4]) ? "19" : "20"}${match[1]}-${match[2]}-${match[3]}` : null;
}

export function ageFrom(birthDate, now = new Date()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate || "");
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const before = now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day);
  const age = now.getFullYear() - year - (before ? 1 : 0);
  return age >= 0 && age <= 110 ? age : null;
}

// Algo que parece CURP pero le faltan o le sobran caracteres.
export function looksLikeBrokenCurp(text) {
  const token = String(text || "").toUpperCase().match(/\b[A-Z]{4}[ -]?\d{5,7}[ -]?[A-Z0-9]{4,9}\b/)?.[0];
  return token ? token.replace(/[^A-Z0-9]/g, "") : null;
}

const INTERESTS = { servicio_medico: "Servicio médico", imss: "Alta en el IMSS", semanas_cotizadas: "Semanas cotizadas", infonavit: "INFONAVIT", afore: "AFORE" };
const NEEDS = { plan_2: "INFONAVIT / AFORE", servicio_medico: "Servicio médico", afiliacion_imss: "Alta en el IMSS" };
export function needText(memory) {
  const interests = Object.keys(INTERESTS).filter(key => memory?.intereses?.[key]).map(key => INTERESTS[key]);
  if (interests.length) return interests.join(", ");
  if (memory?.necesidad_principal) return NEEDS[memory.necesidad_principal] || memory.necesidad_principal;
  return hasNeed(memory) ? memory.intent.label : null;
}

// Nota interna para el asesor, armada con los datos guardados (sin IA, para que nunca invente).
export function advisorNote(memory, reason, phone = null) {
  const slot = key => memory?.slots?.[`${key}_estado`];
  const missing = "No informado";
  const curp = memory.curp_valor || (memory.curp_recibida ? "La mandó en el chat"
    : memory.curp_invalida ? `Por corregir (mandó ${memory.curp_invalida})`
      : NOT_AVAILABLE.includes(slot("curp")) ? "No la tiene o no quiso darla" : missing);
  const nss = memory.nss_valor || (memory.nss_recibido ? "Lo mandó en el chat" : slot("nss") || timesAsked(memory, "nss") ? "Se le pidió y no lo tiene" : missing);
  const third = memory.caso_sujeto?.tipo === "tercero" ? `Es para: ${memory.caso_sujeto.relacion || "otra persona"}` : null;
  // Solo cuando pide llamada o asesor: el número va arriba para que el asesor marque sin buscarlo.
  const given = memory.telefono_dado && memory.telefono_dado !== phone ? memory.telefono_dado : null;
  const number = given ? `${given} (lo dio en el chat)${phone ? ` · Su WhatsApp: ${phone}` : ""}` : phone;
  const call = memory.pide_llamada ? `📞 QUIERE QUE LE LLAMEN: ${number || "no tiene número registrado, pídeselo"}`
    : memory.handoff?.kind === "pide_asesor" && number ? `📞 Teléfono: ${number}` : null;
  return [
    call,
    "📋 DATOS DEL CLIENTE",
    `Nombre: ${memory.nombre || missing}`,
    `Edad: ${memory.edad ?? missing}`,
    `Ocupación: ${memory.actividad || missing}`,
    `Necesidad: ${needText(memory) || missing}`,
    `CURP: ${curp}`,
    `NSS: ${nss}`,
    third,
    memory.tiene_imss === true ? "Ya tiene IMSS: sí" : memory.tiene_imss === false ? "Ya tiene IMSS: no" : null,
    memory.documentos_recibidos?.length ? `Archivos: ${memory.documentos_recibidos.join(", ")}` : null,
    `Motivo: ${reason}`,
  ].filter(Boolean).join("\n");
}
