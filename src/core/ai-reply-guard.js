// Mejora 2 (plan de diciembre, 2-dic): filtro a lo que escribe la IA antes de mandarlo.
// - La IA no puede afirmar estados del trámite que el sistema no confirma (28-nov, #12460: "Queda confirmada la
//   autorización de tu hermano… prepararemos su expediente" sin que nadie hubiera aceptado; 1-dic, #12348:
//   "iniciaremos tu trámite" antes de que el cliente aceptara).
// - Si el cliente ya dijo que no o se despidió, se quita la pregunta de cierre ("¿iniciamos tu trámite?") que la IA
//   tiende a agregar (27 al 30-nov: #12421, #12629, #12417).
const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Afirmaciones que solo son ciertas con el trámite aceptado.
const NEEDS_AUTHORIZED_RE = /\b(?:queda(?:\s+\w+){0,2}\s+confirmad[oa]|(?:esta|quedo|queda)\s+confirmad[oa]\s+(?:la|tu|su)\s+(?:autorizacion|alta|tramite)|autorizacion\s+(?:confirmada|registrada)|iniciaremos\s+(?:tu|su|el)\s+tramite|(?:ya\s+)?(?:inicie|iniciamos|arrancamos|arranque)\s+(?:tu|su|el)\s+tramite|prepararemos\s+(?:tu|su|el)\s+(?:expediente|alta|tramite)|(?:tu|su)\s+expediente\s+(?:ya\s+)?(?:esta|quedo|queda)\s+(?:completo|listo|abierto)|(?:ya\s+)?(?:estas|esta|quedaste|quedo)\s+dad[oa]\s+de\s+alta|(?:tu|su)\s+alta\s+(?:ya\s+)?(?:esta|quedo|queda)\s+(?:lista|vigente|activa|registrada))\b/;
// Afirmaciones que solo son ciertas con el alta vigente.
const NEEDS_VALIDITY_RE = /\b(?:(?:tu|su)\s+alta\s+(?:ya\s+)?(?:esta|quedo|aparece)\s+vigente|ya\s+(?:estas|esta)\s+vigente)\b/;
// Pregunta de cierre o de venta al final.
const PUSH_QUESTION_RE = /\b(?:iniciemos|iniciamos|iniciar tu tramite|comenzar con tu tramite|empezar tu tramite|te explique como funciona|te cuento como funciona|te aparto tu lugar y empezamos|tengo tu lugar listo|alguna duda sobre el plan|deseas comenzar|te gustaria que iniciemos|quieres que te explique)\b/;

const CLOSED_FALLBACK = "De acuerdo. Cuando quieras continuar, escríbeme por aquí.";

function sentences(text) {
  // Separa en oraciones conservando los signos; "¿…?" cuenta como una.
  return String(text || "").match(/[^.!?¿]*(?:¿[^?]*\?|[^.!?]*[.!?]+|[^.!?]+$)/g)?.map(s => s.trim()).filter(Boolean) || [];
}

export function guardAiReply(reply, { memory = {}, customerClosed = false } = {}) {
  const original = String(reply || "").trim();
  if (!original) return { reply: original, removed: [] };
  const authorized = Boolean(memory?.sales_cycle?.authorized);
  const valid = Boolean(memory?.operations?.validity_confirmed || memory?.operations?.vigente);
  const removed = [];
  let parts = sentences(original).filter(s => {
    const v = norm(s);
    if (!authorized && NEEDS_AUTHORIZED_RE.test(v)) { removed.push(s); return false; }
    if (!valid && NEEDS_VALIDITY_RE.test(v)) { removed.push(s); return false; }
    return true;
  });
  if (customerClosed) {
    parts = parts.filter(s => {
      if (/[?]\s*$/.test(s) && PUSH_QUESTION_RE.test(norm(s))) { removed.push(s); return false; }
      return true;
    });
    // "Si te parece bien," / "Si gustas," que se quedan colgando antes de la pregunta quitada.
    parts = parts.map(s => s.replace(/\s*(?:si te parece bien|si gustas|si lo deseas),?\s*$/i, "").trim()).filter(Boolean);
  }
  if (!removed.length) return { reply: original, removed };
  let out = parts.join(" ").replace(/\s+/g, " ").trim();
  if (!out || out.length < 8) out = customerClosed ? CLOSED_FALLBACK : "";
  return { reply: out, removed };
}
