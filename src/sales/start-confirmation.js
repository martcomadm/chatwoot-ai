// Señales de compromiso que dependen del turno anterior de Mia.
// - Interés genérico ("sí me interesa") cuando ya hay un plan en conversación.
// - Un "sí" corto justo después de que Mia preguntó si iniciamos el trámite.
import { negatesCommitment } from "./commitment-negation.js";

function norm(value) {
  return String(value ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

// "sí me interesa", "me interesa mucho", "suena bien", "me convence", "sí, me gusta ese plan"…
// Solo frases de interés sin otro contenido: "me interesa AFORE" es una necesidad, no esto.
const GENERIC_INTEREST_RE = /^(?:(?:si|claro|ok|okay|va|sale|perfecto|bueno|excelente|muy bien)[ ,.!]*)*(?:si[ ,]*)?(?:me interesa|me gusta|me late|suena bien|me sirve|me convence|me parece bien|creo que si)(?:[ ,]*(?:mucho|bastante|si|entonces|el plan|ese plan|esa opcion|esta opcion|el plan (?:1|uno|2|dos)|(?:el|su) servicio(?: que (?:ofrecen|ofreces|manejan))?|lo que (?:ofrecen|ofreces|me ofrecen|manejan)))*[ .!]*$/;
// "Pero definitivamente, son la mejor opción para mí" (13-nov, #11692).
const BEST_OPTION_RE = /^(?:(?:pero|pues|y|si|definitivamente|claro)[ ,]+)*(?:ustedes\s+)?(?:son|es|seria|serian)\s+(?:la|mi)\s+mejor\s+opcion(?:\s+para\s+mi)?[ .!]*$/;

// Respuesta afirmativa corta: "sí", "sí, por favor", "claro", "va", "adelante", "ok, sí"…
// Incluye "muy bien", "bien", "bueno", "listo", "excelente": tras "¿iniciamos?" significan que sí.
// "Confirmo", "Sii", "si por favor" también (caso real 19-oct: "Confirmo" no abría el trámite).
// 14-dic (#12774): "Así es correcto." a "¿Deseas que iniciemos tu trámite?" (cinco veces) también es sí.
const SHORT_AFFIRMATIVE_RE = /^(?:(?:si+|sip|claro|ok|okay|okey|oki|va|vale|sale|adelante|perfecto|de acuerdo|estoy de acuerdo|esta bien|por supuesto|dale|andale|orale|correcto|es correcto|asi es|exacto|exactamente|eso es|muy bien|bien|bueno|listo|excelente|genial|me parece bien|me parece perfecto|confirmo|lo confirmo|si confirmo|acepto)[ ,.!]*){1,3}(?:por favor|porfavor|porfa|x favor|gracias|hagamoslo|iniciemos|comencemos|empecemos|con mucho gusto|con muchisimo gusto)?[ .!🙏👍]*$/;

// Mia preguntó explícitamente si iniciamos/comenzamos el trámite o la contratación.
// Incluye las formas que usa la IA: "¿Deseas que inicie tu trámite con el Plan 1?",
// "¿Quieres que proceda con Plan 1…?", "¿Confirmas que deseas iniciar…?" (casos reales 19 y 20-oct).
// 9-nov: cierre de la prueba A/B "para apartarte un lugar solo necesito tu CURP… ¿me la compartes?".
// 18-nov (#11902, Mia libre): "¿Quieren que iniciemos su trámite…?" / "¿Le gustaría…?" (usted o plural) también es la pregunta de cierre.
// 16-dic (guía de voz): "¿Te aparto tu lugar y empezamos?" y "Tengo tu lugar listo para iniciar… ¿Arrancamos?".
const AGENT_ASKED_TO_START_RE = /para apartar(?:te)? (?:un|tu) lugar|te aparto un lugar|te aparto tu lugar y (?:empezamos|iniciamos|arrancamos)|tengo tu lugar listo para iniciar|solo necesito tu curp|(?:quieres|quiere|quieren|deseas|desea|desean|te gustaria|le gustaria|les gustaria|gustas|gusta|gustan) que (?:iniciemos|comencemos|empecemos|procedamos|continuemos|inicie|comience|empiece|proceda|demos de alta|te demos de alta|te de de alta|tramitemos|prepare|preparemos|registre|realice|realicemos)|(?:quieres|quiere|quieren|deseas|desea|desean|te gustaria|le gustaria|les gustaria) (?:iniciar|comenzar|empezar|proceder|contratar|continuar con el tramite)|confirmas que (?:deseas|quieres) (?:iniciar|comenzar|proceder)|confirmas que (?:iniciemos|comencemos|empecemos|procedamos|te demos de alta)|(?:podemos|puedo) (?:iniciar|comenzar|empezar) (?:el|tu) (?:tramite|alta)|si estas de acuerdo, podemos iniciar|iniciamos (?:tu|el) tramite|(?:proceder|iniciar|continuar|seguir) con (?:el|tu) tramite\?|para iniciar necesito que me envies/;

export function genericInterest(text) {
  // "Pero si me inyeresa", "Pues sí me interesó" (caso real 5-nov: recibió una pregunta genérica).
  const value = norm(text)
    .replace(/\bin[yt]ere[sz][ao]\b|\binteres[o]\b/g, "interesa")
    .replace(/^(?:(?:pero|pues|y|ah|a|bueno pero|claro que)[ ,]+)+/, "");
  return Boolean(value) && !negatesCommitment(value) && (GENERIC_INTEREST_RE.test(value) || BEST_OPTION_RE.test(value.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()));
}

// "Ojalá me hiciera el favor", "Si me hace el favor", "Hágame el favor" (caso real 16-oct, con faltas).
const FAVOR_RE = /^(?:si|ojala|pues|claro)?[ ,]*(?:que )?(?:me |nos )?(?:hiciera|iciera|hicieran|haria|harias|hace|haces|hagas|haga|hagame|aga|agame)s? (?:el |ese )?(?:favor|fabor)[ .!]*(?:gracias)?[ .!]*$/;
export function shortAffirmative(text) {
  // ". .si" (caso real 27-oct): los signos sueltos al inicio no cambian el sí.
  // "Si porfsvor", "si porfa vor", "si x fa" (caso real 6-nov: recibió dos respuestas genéricas).
  const value = norm(text).replace(/^[\s.,;:!¡¿?-]+/, "").replace(/\bpor\s*f[sa]v[oa]r\b|\bporf[sa]vor\b|\bporfavo[a-z]\b|\bporfa\s*vor\b|\bporfabor\b|\bx\s*fa(?:vor)?\b|\bxfavor\b|\bpls\b/g, "por favor");
  return Boolean(value) && !negatesCommitment(value) && (SHORT_AFFIRMATIVE_RE.test(value) || FAVOR_RE.test(value));
}

export function agentAskedToStart(memory = {}) {
  return AGENT_ASKED_TO_START_RE.test(norm(memory?.ultima_respuesta_agente || ""));
}

// "Sí" en respuesta directa a "¿Quieres que iniciemos el trámite?" equivale a autorizar.
export function confirmsStart(text, memory = {}) {
  // "Si me interesa" y una CURP enviada justo después de "¿Quieres que iniciemos tu trámite?" también
  // aceptan (casos reales 23 y 24-oct: recibieron "¿Actualmente tienes un alta activa ante el IMSS?").
  const curpOnly = /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/i.test(String(text || "").replace(/\s+/g, "").trim())
    // "Mi CURP es XXXX…" o la CURP con un saludo (9-nov, cierre que pide la CURP).
    || (/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/i.test(String(text || "")) && !/\bno\b/i.test(String(text || "").replace(/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/gi, "")));
  // "Okey gracias", "Está bien, gracias" (23-nov, #12025 y #12116: recibieron la petición de la CURP) agradecen la
  // información; no dicen que sí. "Sí, gracias" sí acepta.
  const ackThanks = /^(?:ok\w*|oki|okey|esta bien|de acuerdo|entendido|enterad[oa])\s+(?:muchas\s+)?gracias(?:\s+(?:por (?:la|su|tu) (?:informacion|atencion|ayuda)))?$/.test(norm(text).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim());
  if (ackThanks) return false;
  const v = norm(text).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  // "ok / una duda" (28-nov, #12508: se le pidió la CURP) todavía tiene una pregunta.
  if (/\b(?:una|otra|tengo|tengo una|me queda una)\s+(?:duda|pregunta)\b/.test(v)) return false;
  // "No tengo ninguna… me gustaría empezar con el trámite" (29-nov, #12514: le volvieron a preguntar "¿iniciamos?").
  const wantsToStart = /\b(?:me gustaria|quisiera|quiero|deseo|me interesa)\s+(?:empezar|iniciar|comenzar|arrancar)(?:\s+(?:con\s+)?(?:el|mi)\s+tramite)?\b/.test(v) && !negatesCommitment(v);
  if (wantsToStart && agentAskedToStart(memory)) return true;
  // 7-dic (#12878): "Siii le mando los datos de mi hermano" a "¿Te gustaría que iniciemos?" es que sí.
  if (agentAskedToStart(memory) && /^(?:si+|claro|ok\w*|va|sale|de acuerdo)\b.{0,6}\b(?:le|te|les|se los?|se las?)\s+(?:mando|envio|paso|comparto)\s+(?:los|mis|sus|unos|el|la)?\s*(?:datos|documentos|papeles|curp)\b/.test(norm(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim())) return true;
  // 3-dic (#12731): "Con el plan uno" a "¿Confirmas que deseas iniciar tu trámite con el Plan 1…?" es que sí (recibía
  // "dejamos seleccionado el Plan 1… ¿Quieres que iniciemos?"). Solo si nombra el mismo plan de la pregunta.
  const named = /^(?:(?:si|claro|ok|okey|va|pues|seria|sera|quiero|me quedo)\s+)*(?:con\s+)?(?:el\s+)?plan\s+(1|uno|2|dos)(?:\s+(?:por favor|porfa|gracias))*$/.exec(norm(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim())?.[1];
  const asked = /\bplan\s+([12])\b/.exec(norm(memory?.ultima_respuesta_agente || ""))?.[1];
  if (named && asked && agentAskedToStart(memory)) return String({ uno: 1, dos: 2 }[named] || named) === asked;
  return (shortAffirmative(text) || affirmsWithDocuments(text) || genericInterest(text) || curpOnly) && agentAskedToStart(memory);
}

// "Si cuando Curp y nss ine ok" a "¿Quieres que inicie el trámite?" (caso real 20-oct): un sí que
// habla de mandar sus documentos también es aceptar.
export function affirmsWithDocuments(text) {
  const raw = String(text || "");
  // "Ok muy bien...ahorita estoy en mi trabajo...puedo mandarte la documentacion mañana" (12-nov, #11649).
  const value = norm(raw).replace(/\.{2,}|[.,;]+/g, " ").replace(/\s+/g, " ").trim();
  if (!value || /[?¿]/.test(raw) || negatesCommitment(value) || value.length > 110) return false;
  return /^(?:(?:a|ah|pues|bueno)\s+)?(?:si+|claro|ok|okay|va|sale|de acuerdo|esta bien|bueno|listo|perfecto)\b/.test(value)
    && /\b(?:curp|nss|ine|documentos?|documentacion|papeles|credencial|fotos?|mis datos|todos mis datos)\b/.test(value)
    // "Si solo que estoy trabajando puedo enviarle papeles mañana" (caso real 21-oct) también acepta:
    // los documentos llegan después, pero quiere iniciar.
    && !/\b(?:no tengo|no cuento|lo pienso|lo voy a pensar|todavia no se)\b/.test(value)
    && (!/\b(?:despues|luego|manana|mas tarde)\b/.test(value) || /\b(?:envi\w*|mand\w*|pas\w*|comparto)\b.{0,20}\b(?:papeles|documentos?|documentacion|curp|ine|nss)\b|\b(?:papeles|documentos?|documentacion)\b.{0,20}\b(?:envi\w*|mand\w*)\b/.test(value));
}
