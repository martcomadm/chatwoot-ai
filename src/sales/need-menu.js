// Menú numerado en el segundo seguimiento (pedido 4-nov, punto 1).
// Export 29-oct al 4-nov: 92 de 294 clientes escribieron una sola vez y no contestaron la
// primera pregunta (qué buscan o cuándo cotizaron). Responder "2" cuesta menos que contar su
// historial, así que el seguimiento ofrece opciones y Mia sigue la venta con lo que elijan.

export const NEED_MENU_MARK = "Responde con el número";

export const NEED_MENU_TEXT = `Hola de nuevo 😊 Para darte la información correcta, ¿qué te interesa más? ${NEED_MENU_MARK}:
1️⃣ Servicio médico del IMSS
2️⃣ Seguir sumando semanas para mi pensión
3️⃣ Todo lo anterior y además AFORE e INFONAVIT`;

// Lo que equivale a cada opción, en palabras que el resto de Mia ya entiende.
const OPTION_TEXT = {
  1: "Me interesa el servicio médico",
  2: "Quiero seguir sumando semanas para mi pensión",
  3: "Me interesa todo: servicio médico, semanas y también AFORE e INFONAVIT",
};

function norm(value) {
  return String(value ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\u{FE0F}\u{20E3}]/gu, "").replace(/\s+/g, " ").trim();
}

export function menuWasSent(lastReply = "") {
  return String(lastReply || "").includes(NEED_MENU_MARK);
}

// "2", "la 2", "opción 3", "el uno", "2️⃣", "1 y 2", "las 3". Devuelve el texto equivalente o null.
export function menuChoiceText(lastReply = "", text = "") {
  if (!menuWasSent(lastReply)) return null;
  const v = norm(text).replace(/[.!,;:]+$/g, "").trim();
  if (!v || v.length > 40) return null;
  const WORD = { uno: 1, un: 1, dos: 2, tres: 3 };
  const tokens = [...v.matchAll(/\b([123]|uno|dos|tres)\b/g)].map(m => WORD[m[1]] || Number(m[1]));
  if (!tokens.length) return null;
  // Solo el número con palabras de relleno: "la 2", "opcion 3", "el 1 por favor", "1 y 2", "las dos" (= 3? no: ambigua).
  // 18-nov: "Número 2 / Gracias", "Si sigo aquí / 1,3" (#11900, #11863) también son respuesta al menú.
  const filler = v.replace(/\b(?:[123]|uno|dos|tres|la|el|las|los|opcion|opciones|numero|num|no|y|e|por favor|porfavor|porfa|si|me interesa|quiero|seria|creo que|mejor|gracias|muchas|sigo|aqui|hola|buenas|buen|dia|tardes|noches|ok|va|claro)\b/g, "").replace(/[^a-z]/g, "");
  if (filler.length) return null;
  if (/^las dos$|^los dos$|^ambas?$/.test(v)) return null;
  const unique = [...new Set(tokens)];
  const choice = unique.includes(3) || (unique.includes(1) && unique.includes(2)) ? (unique.includes(3) ? 3 : 2) : unique[0];
  return OPTION_TEXT[choice] || null;
}

// 23-nov (#12114): después de "Te lo resumo para que elijas: el Plan 1 (…) el Plan 2 (…) ¿Cuál te interesa más?" el
// cliente contestó "2" y recibió otra vez "¿Qué te interesa principalmente…?". El número es el plan.
export function overviewChoiceText(lastReply = "", text = "") {
  if (!/te lo resumo para que elijas|cual te interesa mas, el plan 1/.test(norm(lastReply))) return null;
  // 3-dic (#12655): "Seguir cotizando para mi pensión" + "Plan 2" en el mismo turno: el último mensaje es su elección
  // (recibió la recomendación del Plan 1 y luego la explicación del 2).
  const lines = String(text || "").split(/\n+/).map(l => l.trim()).filter(Boolean);
  if (lines.length > 1) return overviewChoiceText(lastReply, lines.at(-1));
  const v = norm(text).replace(/[.!,;:]+/g, " ").replace(/\s+/g, " ").trim();
  // 30-nov (#12540): "el de 1.100" / "el de 1,500" / "el de mil cien" eligen por el precio.
  const byPrice = v.replace(/[$\s]/g, " ").replace(/\s+/g, " ").match(/^(?:(?:el|la|plan|opcion|me interesa|quiero|si|ok|okey|va|seria)\s+)*(?:el\s+)?de\s+(1[ .,]?100|1[ .,]?500|mil cien|mil quinientos)(?:\s+(?:pesos|mxn|por favor|porfa|gracias))*$/);
  if (byPrice) return `Me interesa el Plan ${/^1[ .,]?100$|^mil cien$/.test(byPrice[1]) ? 1 : 2}`;
  const m = v.match(/^(?:(?:el|la|plan|opcion|numero|me interesa|quiero|si|ok|okey|okay|oki|va|vale|sale|bueno|seria)\s+)*(1|2|uno|dos)(?:\s+(?:por favor|porfa|gracias))?$/);
  if (!m) return null;
  const n = { uno: 1, dos: 2 }[m[1]] || Number(m[1]);
  return `Me interesa el Plan ${n}`;
}
