// Decide si el cliente pide explícitamente hablar con una persona del equipo.
// Una solicitud de "asesoría"/"orientación" pertenece a Mia; el handoff exige
// pedir a un humano. La palabra "persona" sola NO basta: "es para otra persona"
// o "¿cuánto cuesta por persona?" son preguntas comerciales normales.

function norm(text) {
  return String(text || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const TARGET = "(?:asesor|asesora|ejecutivo|ejecutiva|persona|humano|humana|alguien|agente)";
const DET = "(?:(?:un|una|el|la|algun|alguna|tu|su|otro|otra)\\s+)?(?:\\w+\\s+)?";

const PATTERNS = [
  // 28-dic (export 22 al 28-dic, #13627): "busco algún asesor (que) me pueda asesorar" se quedó con Mia.
  /\bbusco (?:algun|un|una|a un|a algun) (?:asesor|asesora|persona)\b/,
  // #13771: quien quiere revender ("¿precio especial para asesores? me gustaría ofrecer estos servicios").
  /\bprecio (?:especial|preferencial) (?:para|a) (?:asesores|agentes|vendedores|distribuidores|revendedores)\b|\b(?:me gustaria|quisiera|quiero) (?:ofrecer|vender|revender|promocionar) (?:estos|sus|este|su|los) (?:servicios?|planes?)\b/,
  /\b(?:quiero|necesito|prefiero|dame|deme)\s+(?:a\s+)?(?:un|una)\s+(?:humano|persona real|agente real|asesor humano|asesora humana)\b/,
  /\b(?:agente real|persona real|atencion personal(?:izada)?)\b/,
  new RegExp(`\\b(?:hablar|platicar|comunicar|comunicarme|contactar|contactarme)\\s+(?:directamente\\s+)?con\\s+${DET}${TARGET}\\b`),
  new RegExp(`\\b(?:pasame|pasenme|comunicame|comuniquenme|comuniqueme|transfiereme|canalizame)\\s+(?:con|a)\\s+${DET}${TARGET}\\b`),
  new RegExp(`\\bque me (?:atienda|llame|marque|contacte)\\s+${DET}${TARGET}\\b`),
  /\b(?:asesor|asesora|ejecutivo|ejecutiva)\s+human[oa]\b/,
  /\b(?:pueden|puede|podrian|podria)\s+(?:llamarme|marcarme)\b|\bquiero una llamada\b|\bhablenme\b|\bmarquenme\b/,
  /\bno quiero (?:hablar con )?(?:un |una )?(?:bot|robot|maquina|ia|inteligencia artificial)\b/,
  // "llamada con un agente que no sea IA", "alguien que no sea AI" (casos reales 19-oct, con faltas).
  /\b(?:alguien|persona|agente|asesor|asesora|humano)\s+(?:que|sue|q|k|ke)\s+no\s+sea[^a-z]{0,6}(?:una?\s+)?(?:ia|ai|bot|robot|maquina|inteligencia artificial)\b/,
  /\bllamada con (?:un |una |el |la |mi )?(?:agente|asesor|asesora|ejecutivo|persona)\b/,
  // Molestia porque le contesta un sistema (caso real 2-nov, Irma: "no sé si es una computadora la que me está
  // contestando, siempre les pregunto lo mismo y no me contestan" y luego "pinche computadoras"): pasa a una persona.
  /\b(?:es|sea|son)\s+(?:una?\s+)?(?:computadora|maquina|robot|bot|grabadora|contestadora)s?\b.{0,40}\b(?:contest|respond)\w*/,
  /\b(?:me|nos)\s+(?:esta\s+)?(?:contesta|responde|atiende)\s+(?:una?\s+)?(?:computadora|maquina|robot|bot|contestadora)\b/,
  /\bpinches?\s+(?:computadoras?|maquinas?|robots?|bots?)\b/,
  // Cliente que ya está (o estuvo) con MARTCOM y reclama (caso real 10-nov: "ya pagué más de un año con ustedes… no me
  // dieron de baja… no sé con quién hablo que no entiende" recibió los planes dos veces y terminó insultando).
  /\bya (?:pague|cumpli|estuve|termine)\b.{0,40}\bcon ustedes\b|\b(?:llevo|tengo|pague|estuve)\b.{0,25}\b(?:ano|anos|meses)\b.{0,25}\bcon ustedes\b/,
  /\bno (?:me )?(?:han dado|dieron|pueden dar|quieren dar|han podido dar)\s+(?:de\s+)?(?:la\s+)?baja\b|\bno presentan la baja\b|\bmi tramite esta detenido\b/,
  /\bno he (?:tenido|recibido) (?:ninguna |una )?respuesta\b|\bsigo esperando\b.{0,30}\b(?:respuesta|llamada|que me)\b|^sigo esperando$/,
  /\bno se con quien hablo\b|\b(?:que|usted|ustedes) no entiend\w+\b|\bno me entiend\w+\b/,
  // 9-dic (#13021): "Pero no me contestas lo que te pregunto", "Es que no me resuelves mis dudas", "Ese no es el
  // punto": Mia siguió repitiendo el Plan 1; pasa a una persona.
  /\bno me (?:contestas|contesta|contestan|respondes|responde|responden)\b.{0,25}\b(?:lo que|mis? (?:dudas?|preguntas?)|pregunt\w*)\b|\bno me (?:resuelves|resuelve|resuelven|aclaras|aclara|aclaran)\b.{0,15}\bdudas?\b|^(?:pero\s+|es que\s+)?ese no es el punto\b/,
  // 14-dic (#13129): "Mendiga I.A. no sirves para nada, solo pones el mismo… repetitivo… máquina estúpida": recibió
  // "gracias por tu tiempo"; pasa a una persona.
  /\bno (?:sirves|sirbes|sirve|sirven) (?:para|pa) nada\b|\b(?:maquin\w*|robot|bot|i ?a|computadora)\s+(?:estupid\w*|tont\w*|inutil\w*|mens[oa])\b|\b(?:estupid\w*|inutil\w*|tont\w*)\s+(?:maquin\w*|robot|bot|i ?a|computadora)\b|\b(?:repetitiv\w*|repetitib\w*)\b.{0,30}\b(?:mismo|misma|siempre)\b|\b(?:mismo|misma|siempre)\b.{0,40}\b(?:repetitiv\w*|repetitib\w*)\b/,
  /\b(?:hdspm|chspm|hdp|hijos? de (?:su|tu) (?:puta|perra|chingada)|chingu?en a su|pendej[oa]s?|rater[oa]s|ladrones|estafadores)\b/,
];

export function explicitHumanRequest(text) {
  const value = norm(text);
  if (!value) return false;
  return PATTERNS.some(pattern => pattern.test(value));
}

// Mia ofreció "¿Quieres que te comunique con un asesor?" y el cliente dijo que sí.
export function acceptsAdvisorOffer(text, lastReply = "") {
  // "¿…o prefieres que un asesor revise tu caso primero?" → "Sí, revisarlo por favor" (caso real 27-oct).
  if (/prefieres que un asesor revise tu caso/.test(norm(lastReply)) && /\b(?:asesor|r?revis\w*|que lo revise|que lo vea|revision)\b/.test(norm(text)) && !/\b(?:iniciemos|iniciar|no)\b/.test(norm(text))) return true;
  // "Puedo comunicarte con un asesor para que revise tu caso" → "Si me interesa la asesoría" (12-nov, #11645).
  // 8-dic (#12302): "…lo mejor es que lo vea un asesor. ¿Quieres que te comunique con uno?" → "Ok".
  // 28-dic (#13730): "¿Quieres que un asesor te apoye?" → "Sí" recibió otra vez el plan.
  if (/\b(?:quieres|deseas|te gustaria) que un (?:asesor|asesora) te (?:apoye|contacte|llame|atienda|ayude|marque|escriba)\b/.test(norm(lastReply))) {
    const v = norm(text).replace(/[^a-z0-9n ]+/g, " ").trim();
    return /^(?:si|claro|por favor|porfavor|ok|okay|va|sale|de acuerdo|esta bien|bueno)\b/.test(v) && !/\bno\b/.test(v);
  }
  if (!/(?:quieres que te comunique|puedo comunicarte|te puedo comunicar|te comunico|deseas que te comunique|te gustaria que te comunique) con (?:un asesor|uno|una asesora|una persona)\b/.test(norm(lastReply))) return false;
  const value = norm(text).replace(/[^a-z0-9n ]+/g, " ").replace(/\s+/g, " ").trim();
  // "Ok, voy a buscar la hoja rosa y te envío foto" (caso real 21-oct) no es aceptar al asesor.
  const short = value.split(" ").length <= 5 || /\b(?:asesor|asesora|persona|comuni\w*|pasame|pasenme)\b/.test(value);
  return short && /^(?:si|claro|por favor|porfavor|ok|okay|va|sale|de acuerdo|me parece|esta bien|bueno|me interesa)\b/.test(value) && !/\bno\b/.test(value) && !/\b(?:voy a|luego|despues|manana|te envio|te mando)\b/.test(value);
}

// Pide platicarlo por teléfono ("Le puedo marcar xfa", "me gustaría platicarlo bien x teléfono",
// casos reales 20-oct). Este número no recibe llamadas, pero un asesor sí puede regresarle la llamada.
const CALL_PATTERNS = [
  // "Por favor comuníquense conmigo" (10-nov: recibió "¿tienes alguna duda sobre el Plan 1?").
  /\b(?:comuniquen?se|comuniquese|comunicarse|contactenme|contactense|llamenme|llameme|marqueme)\b(?:\s+con\s*migo|\s+conmigo)?/,
  /\bque (?:alguien |un asesor |una persona )?se (?:comunique|comuniquen|contacte|contacten) con\s*migo\b/,
  /\b(?:le|te|les)?\s*(?:puedo|podria|puedes|pueden|podrian)\s+(?:marcar|llamar)(?:le|te|les)?\b/,
  /\b(?:me|nos)\s+(?:puede|pueden|podria|podrian|puedes|podrias)\s+(?:marcar|llamar|hablar por telefono)\b/,
  /\b(?:platicar\w*|hablar\w*|explicar\w*|ver\w*|tratar\w*)\b.{0,25}\b(?:por|x|via)\s+(?:telefono|llamada|cel|celular)\b/,
  /\b(?:prefiero|quiero|quisiera|me gustaria)\s+(?:una\s+)?(?:llamada|por telefono|que me (?:llamen|marquen|hablen))\b/,
  /\b(?:a que|que|cual)\s+(?:numero|telefono)\s+(?:les?|te)?\s*(?:puedo\s+)?(?:marco|llamo|marcar|llamar)\b/,
  /\bllamenme\b|\bmarqueme\b|\bmarcame\b|\bllamame\b/,
  // "Su tel. Cel.", "Tel", "¿Me da su número de teléfono?" (casos reales 25 y 26-oct): quiere llamar.
  /^(?:(?:su|tu|un|el|me da su|me das tu|me pasa su|me pasas tu|cual es su|cual es tu)\s+)?(?:tel|telefono|cel|celular|numero de telefono|numero telefonico|whats para llamar)(?:\s+(?:cel|celular|por favor|porfa|para llamar))*$/,
  /\b(?:me (?:da|das|pasa|pasas|comparte|compartes|proporciona)|cual es)\s+(?:su|tu|el|un)\s+(?:numero de )?(?:telefono|tel|celular|cel)\b/,
  // "¿Algún teléfono para poder marcar?", "comunicación vía telefónica", "no puedo hablar con nadie" (caso real 27-oct).
  /\b(?:algun|un|su|otro)\s+(?:numero|telefono|tel)\s+(?:para|donde|al que|a donde)\s+(?:pode\w*\s+|pueda\s+|les\s+)?(?:marcar|llamar|hablar|comunicarme)\b/,
  /\b(?:comunicacion|hablar|platicar)\s+(?:via|por)\s+(?:telefonica|telefono|llamada)\b|\bno puedo hablar con nadie\b/,
  // "Si me permites que sea personal, mejor con un contacto" (13-nov, #11719 recibió "aquí te espero").
  /\b(?:que sea|sea|seria|mejor)\s+(?:en\s+)?personal\b|\bmejor\s+con\s+(?:un|una)\s+(?:contacto|persona|asesor\w*)\b/,
  // "¿me las podrían aclarar por medio de una llamada?" (12-nov, #11633: recibió la lista de precios).
  /\b(?:por medio de|mediante|con)\s+una\s+llamada\b|\b(?:aclarar|resolver|explicar|platicar|ver)\w*\b.{0,40}\b(?:en|por|x)\s+(?:una\s+)?(?:llamada|telefono)\b/,
];

export function callRequest(text, lastReply = "") {
  const value = norm(text).replace(/[^a-z0-9n ]+/g, " ").replace(/\s+/g, " ").trim();
  // 28-dic (#13624): "no quiero que me marquen" recibió la oferta de llamada.
  if (!value || /\bno (?:me )?(?:llamen|marquen|quiero llamada)\b|\bno quiero (?:que me (?:llamen|marquen|hablen)|llamadas?)\b/.test(value)) return false;
  // 4-dic (#12771): "Cuánto me va a costar… quiero que me hablen con claridad" pasó a llamada sin darle el precio.
  if (/\bme (?:hablen|hables|hable) (?:con claridad|claro|derecho|con la verdad|con sinceridad)\b/.test(value)) return false;
  // 27-nov (#12114, #12393): Mia acababa de pedir el NSS y le mandaron 10 dígitos (al NSS le faltaba uno): no es un
  // teléfono para que le llamen.
  const asksNss = /\b(?:nss|numero de seguridad social|numero de seguro social)\b/.test(norm(lastReply));
  // 23-nov (#12181): mandó solo su número de 10 dígitos y recibió la oferta del plan. Es para que le llamen.
  if (!asksNss && /^(?:(?:mi (?:numero|cel|celular|telefono|whatsapp)(?: es)?|marcame al|llamame al|marquen al|al)\s+)?\d{10}(?: este| es| ese)?$/.test(value.replace(/(\d)\s+(?=\d)/g, "$1"))) return true;
  // 1-dic (#11787): "¿Me pueden regalar una llamada por WhatsApp?" recibió la recomendación del plan.
  if (/\b(?:regalar|regalan|regalas|regala|dar|dan|das|hacer|hacen|haces)\s+(?:me\s+)?(?:una\s+)?llamad\w*\b/.test(value)) return true;
  return CALL_PATTERNS.some(pattern => pattern.test(value));
}

// Cuando ya mandó el número (24-nov, #12181), no se le vuelve a preguntar a qué número.
export const CALL_NUMBER_TEXT = "Gracias. Un asesor te llama a ese número; ya le dejo el contexto de lo que platicamos para que no tengas que repetirlo. ¿En qué horario te queda mejor?";
export function callHandoffText(text = "") {
  return /\d{10}/.test(String(text).replace(/[\s-]+(?=\d)/g, "")) ? CALL_NUMBER_TEXT : CALL_HANDOFF_TEXT;
}
export const CALL_HANDOFF_TEXT = "Este número de WhatsApp no recibe llamadas, pero con gusto un asesor te llama. Ya le dejo el contexto de lo que platicamos para que no tengas que repetirlo. ¿A qué número y en qué horario te queda mejor que te marquemos?";

// Último seguimiento (4-nov): "¿Prefieres que un asesor te llame…? Dime sí y a qué hora…".
// "Sí", "a las 5", "mañana en la tarde", "después de las 6" aceptan la llamada.
export const CALL_OFFER_MARK = "prefieres que un asesor te llame";
// 12-nov: también cuentan las ofertas de llamada de las respuestas del equipo y de la IA ("podemos agendar una
// llamada el día de mañana a partir de las 10:00 am… ¿Estás de acuerdo?"). Tres clientes dijeron "sí, de acuerdo"
// y nadie registró la llamada (#11638, #11649).
// 19-nov (#11920): "Este número no recibe llamadas, pero un asesor puede regresarte la llamada. ¿En qué horario…?" y el
// cliente dijo "Como a las 7:00pm": la IA preguntó "¿Te parece bien?" y nadie registró la llamada.
const CALL_OFFER_RE = /prefieres que un asesor te llame|(?:un asesor|una asesora|alguien del equipo)\s+(?:puede|podria|te puede|te podria)\s+(?:regresarte|devolverte|hacerte|llamarte|marcarte)\b|(?:agendar|agendemos|programar|programemos|fijar|fijemos)\s+(?:una|tu|la)\s+llamada|(?:que|si)\s+(?:un asesor|una asesora|alguien del equipo)\s+te\s+(?:llame|marque)|te\s+(?:llame|marque)\s+un\s+asesor|(?:realizarle|hacerte|hacerle)\s+una\s+llamada/;
// Hora que Mia ya propuso en la oferta ("mañana a partir de las 10:00 am").
function offeredTime(lastReply = "") {
  const m = norm(lastReply).match(/\b(?:(?:el dia de )?(?:hoy|manana|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))\s+)?(?:a partir de las|despues de las|a las)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a m|p m|hrs?)?/);
  return m ? m[0].replace(/^el dia de /, "").trim() : null;
}
// "ya" solo cuenta como hora cuando es la respuesta ("Ya", "Sí, ya"): "yo ya estoy cotizando" no (19-nov, #11866).
const TIME_RE = /\b(?:a las|alas|despues de las|antes de las|entre las|de las)\s*\d{1,2}(?::\d{2})?|\b\d{1,2}(?::\d{2})?\s*(?:am|pm|hrs?|horas)\b|\b(?:en la|por la)\s+(?:manana|tarde|noche)\b|\ben\s+(?:\d{1,3}|un|una|unos|media|dos|cinco|diez|quince|veinte|treinta)\s*(?:minutos?|mins?|horas?|hrs?|rato|ratito)\b|\b(?:en media hora|al rato|en un rato|en este momento)\b|\b(?:ahorita|ahora|cuando gusten|cuando quieran|a cualquier hora|cualquier hora|hoy|manana)\b|^(?:si |ok |va )?ya(?: mismo)?$/;
export function acceptsCallOffer(text, lastReply = "") {
  if (!CALL_OFFER_RE.test(norm(lastReply))) return null;
  // La llamada ya quedó pedida ("Le dejo tu horario a un asesor…"): "Ok gracias" no es pedirla otra vez
  // (23-nov, #12021: recibió de nuevo "Un asesor te va a llamar… ¿En qué horario?").
  if (/\ble dejo tu horario a un asesor\b|\bagendamos (?:la|su|tu) llamada\b/.test(norm(lastReply)) && !/\d/.test(String(text))) return null;
  if (/\bun asesor te va a llamar a este numero\b/.test(norm(lastReply)) && /^(?:ok\w*|okey|gracias|muchas gracias|ok gracias|okey gracias|esta bien|si gracias|perfecto|listo|va|sale|👍)$/.test(norm(text).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim())) return null;
  const value = norm(text).replace(/[^a-z0-9n: ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!value || /^(?:no|nop|nel)\b|\bno (?:gracias|me llamen|me marquen|puedo|quiero|me interesa)\b|\bya no\b|\bpor mensaje\b|\bpor (?:aqui|escrito|whats)\b/.test(value)) return null;
  // "Ok checo las recomendaciones" (12-nov, #11617) no acepta la llamada: lo va a revisar por su cuenta.
  // "Muchas gracias yo ya estoy cotizando ok" (19-nov, #11866): ya tiene IMSS o ya lo resolvió; no es aceptar la llamada.
  if (/\bya (?:estoy|tengo|cuento|cotizo|consegui|me dieron|lo resolvi|no)\b|\b(?:asi|aqui) (?:esta|estoy) (?:muy )?bien\b/.test(value)) return null;
  // 1-dic (#12565): "Por hoy no tengo IMSS" contestaba otra cosa; el "hoy" no es la hora de la llamada.
  if (/\bno (?:tengo|cuento|estoy|puedo|se)\b/.test(value) && !/\b(?:a las|alas|\d{1,2}\s*(?:am|pm|hrs?))\b/.test(value)) return null;
  if (/\b(?:checo|chequo|reviso|reviso|analizo|lo pienso|lo voy a pensar|lo veo|lo checo|lo reviso|recomendaciones|resenas|facebook|luego le|luego te|yo le (?:marco|aviso|escribo)|yo me comunico|yo les? (?:marco|aviso|escribo))\b/.test(value)) return null;
  const proposed = offeredTime(lastReply);
  const yes = /^(?:si+|sip|claro|ok|okay|va|vale|sale|por favor|porfavor|de acuerdo|me parece|esta bien|bueno|perfecto|adelante|orale)\b/.test(value);
  const time = TIME_RE.test(value);
  if (!yes && !time) return null;
  if (!time && value.split(" ").length > 6) return null;
  return time ? { time: String(text || "").trim().slice(0, 120) } : proposed ? { time: proposed, proposed: true } : { time: null };
}
export function callOfferReply(accepted) {
  return accepted?.time
    ? `¡Perfecto! Le dejo tu horario${accepted.proposed ? ` (${accepted.time})` : ""} a un asesor para que te marque a este número, y también el contexto de lo que platicamos para que no tengas que repetirlo.`
    : "¡Perfecto! Un asesor te va a llamar a este número y ya le dejo el contexto de lo que platicamos. ¿En qué horario te queda mejor que te marque?";
}
