// Respuestas automáticas de otros negocios ("Gracias por tu mensaje… en este momento no
// podemos responder"). No son del cliente: Mia no contesta (caso real 16-oct).
function norm(v) { return String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim(); }

export function isAutoReply(text) {
  const v = norm(text);
  if (!v || /\b(imss|afiliar\w*|plan\s*[12]|semanas|pension\w*|martcom|mia)\b/.test(v)) return false;
  const signals = [
    /\bgracias por (?:tu|su) (?:mensaje|preferencia|comunicarte|comunicarse|contactarnos)\b/,
    /\ben este momento no (?:podemos|puedo|nos es posible) (?:responder|atender|contestar)/,
    /\b(?:te|le) (?:responderemos|contestaremos|atenderemos)\b|\blo haremos lo antes posible\b|\ba la brevedad\b/,
    /\b(?:respuesta|mensaje) automatic[oa]\b|\bfuera de (?:nuestro )?horario\b/,
    /\b(?:te|le) agradecemos (?:tu|su) preferencia\b/,
  ].filter(re => re.test(v)).length;
  return signals >= 2;
}

// 7-dic (#12887): cadenas reenviadas ("Regalo navideño de $2,000… haz clic en el enlace… ¡yo ya recibí el mío!") con un
// enlace que no es de redes sociales: no son una consulta y Mia no contesta.
export function isChainSpam(text) {
  const raw = String(text || "");
  const links = raw.match(/https?:\/\/[^\s]+/gi) || [];
  if (!links.length || links.every(l => /(?:facebook|fb\.watch|instagram|tiktok|youtu|whatsapp|wa\.me|martcom)/i.test(l))) return false;
  const v = norm(raw);
  if (/\b(imss|afiliar\w*|plan\s*[12]|semanas|martcom|mia)\b/.test(v)) return false;
  // 8-dic (#12940): "🤏😫 Me falta literalmente UN toque https://temu.com/s/…": invitaciones de juegos/compras de
  // tiendas en línea que se reenvían a todos los contactos. Mia no les contesta.
  if (links.some(l => /(?:^|[/.])(?:temu|shein|aliexpress)\.[a-z]/i.test(l)) && v.replace(/https?:\/\/\S+/g, " ").split(/\s+/).filter(Boolean).length <= 25) return true;
  const signals = [
    /\b(?:haz|haga|da|de) clic\b|\bclic (?:en|aqui)\b|\bentra (?:aqui|al enlace)\b/,
    /\b(?:regalo|bono|premio|apoyo economico|ganaste|ganador|reclama\w*|cobra\w* tu)\b/,
    /\b(?:yo ya (?:recibi|cobre) el mio|para todos los mexicanos|comparte (?:con|este))\b/,
    /\$\s?\d/,
  ].filter(re => re.test(v)).length;
  return signals >= 2;
}
