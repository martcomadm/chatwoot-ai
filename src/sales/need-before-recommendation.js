import { plausibleName, addressName } from "../semantic/name-validator.js";
function norm(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

// 23-nov (#12123): "Por lo pronto seguro porque estoy tomando medicamentos", "Lo primero tener seguro", "Tener mi
// seguro", "Para poder consultar" recibieron tres veces la pregunta de qué busca.
// 3-dic (#12733): "estoy enferma", "tengo diabetes", "me van a operar" también es buscar servicio médico.
const MEDICAL = /\b(servicio medico|seguro medico|atencion medica|consultas|medicinas|medicamentos?|hospital|maternidad|guarderia|beneficiarios?|diabetes|diabetic[oa]|hipertens\w*|cirugia|tratamiento medico)\b|(?<!\bno\s)\b(?:estoy|ando|soy|esta|me siento)\s+(?:muy\s+)?enferm[oa]\b|\b(?:tengo|padezco)\s+(?:una\s+|varias\s+)?enfermedad(?:es)?\b|\bme\s+(?:van a|tienen que)\s+operar\b|\b(?:tener|quiero|necesito|ocupo|busco|lo primero|por lo pronto)\s+(?:tener\s+)?(?:mi\s+|un\s+|el\s+)?seguro\b(?!\s+(?:de|para)\s+(?:auto|carro|coche|vida))|\bpara (?:poder )?consultar(?:me)?\b|^(?:solo\s+)?(?:el\s+)?(?:servicio|seguro)(?:\s+(?:solo|nada mas|nomas))?$/;
// 14-dic (#13138): "semana cotizadas" (singular).
const WEEKS = /\b(semanas|semana cotizadas?|cotizar|cotizando|seguir cotizando|recuperar semanas|continuar semanas)\b/;
const AFORE_INFONAVIT = /\b(afore|infonavit|credito de vivienda|credito infonavit|puntos infonavit|vivienda)\b/;
const RETIREMENT = /\b(pension\w*|pensinar\w*|pensionar\w*|retiro|jubilar\w*|jubilacion)\b/;

export function deriveCommercialNeed(text, previous = {}) {
  // 17-nov: "Tener cervicio medico" (#11771) no se reconocía y se le volvió a preguntar qué buscaba.
  const value = norm(text).replace(/\b[cs]er[bv]i[cs]i?o\b/g, "servicio").replace(/\bmedic[oa]s?\b/g, "medico");
  const next = {
    service_medical: Boolean(previous.service_medical),
    weeks: Boolean(previous.weeks),
    afore_infonavit: Boolean(previous.afore_infonavit),
    retirement: Boolean(previous.retirement),
    unknown: previous.unknown !== false,
  };

  // "Solo quiero pensionarme, tengo servicio médico", "Servicio médico no ocupo" (casos reales 23 y 24-oct): lo que ya tiene.
  const hasMedical = /\b(?:ya\s+)?(?:tengo|cuento con)\s+(?:el\s+|mi\s+)?(?:servicio medico|seguro medico|servicing medico)\b|\b(?:servicio medico|seguro medico)\s+(?:no|ya no)\s+(?:ocupo|necesito|requiero)\b|\bno\s+(?:ocupo|necesito|requiero)\s+(?:el\s+)?(?:servicio medico|seguro medico)\b/.test(value);
  if (MEDICAL.test(value.replace(/\b(?:ya\s+)?(?:tengo|cuento con)\s+(?:el\s+|mi\s+)?(?:servicio medico|seguro medico)\b|\b(?:servicio medico|seguro medico)\s+(?:no|ya no)\s+(?:ocupo|necesito|requiero)\b|\bno\s+(?:ocupo|necesito|requiero)\s+(?:el\s+)?(?:servicio medico|seguro medico)\b/g, " "))) next.service_medical = true;
  else if (hasMedical && !previous.service_medical) next.service_medical = false;
  // 8-dic (#12911): "No, ya no voy a cotizar… quiero ver qué me toca de mi afore" no busca seguir cotizando.
  const stopsWeeks = /\b(?:ya no|no)\s+(?:voy a|quiero|pienso|me interesa|necesito)\s+(?:seguir\s+)?cotizar\b/.test(value);
  if (stopsWeeks) next.weeks = false;
  else if (WEEKS.test(value)) next.weeks = true;
  // 3-dic (#12732): "La verdad todo", "Todo lo anterior", "Las tres" a la pregunta de qué busca: las tres cosas (Plan 2).
  const all = /^(?:(?:pues|la verdad|si|me interesa|quiero|de todo un poco|un poco de)\s+)*(?:todo|todo lo anterior|todas|las tres|los tres|de todo)(?:\s+(?:lo anterior|por favor|gracias))*$/.test(value.replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim());
  if (all) { next.service_medical = true; next.weeks = true; next.afore_infonavit = true; }
  // "No Infonavit, no Afore, semanas ok" descarta el Plan 2 aunque mencione esas palabras.
  const rejectsAforeInfonavit = /\b(?:no|sin|ni|menos|excepto|salvo)\s+(?:me interesa\s+|quiero\s+|necesito\s+)?(?:el\s+|la\s+)?(?:afore|infonavit)\b|\b(?:afore|infonavit)\b.{0,20}\b(?:no me interesa|no quiero|no necesito|ya no (?:alcanzo|me alcanza|aplica|me sirve))\b|\brenunci\w*\s+(?:a\s+|al\s+)?(?:mi\s+|la\s+)?afore\b/.test(value);
  // "Ya tengo mi afore y mi seguro" dice lo que tiene, no lo que busca (caso real 20-oct).
  // "Ya no tengo, me dieron el dinero y el aforé" (caso real 21-oct): ya retiró su AFORE.
  const mentionsOwn = /\b(?:ya\s+)?(?:tengo|cuento con)\s+(?:mi\s+|una\s+|mis\s+)?(?:afore|infonavit|credito)\b/.test(value)
    || /\b(?:me dieron|me entregaron|retire|saque|cobre|ya cobre)\b.{0,30}\b(?:afore|dinero)\b/.test(value);
  // 8-dic (#12900, #12911): "quiero retirar lo máximo posible de mi Afore", "quiero ver qué me toca de mi afore":
  // quiere sacar su dinero de la AFORE, no aportar; no es interés en el Plan 2.
  const aforeWithdrawal = /\b(?:retirar|retiro|sacar|cobrar|me toca|me corresponde|lo maximo)\b.{0,40}\bafore\b/.test(value) && !/\b(?:aportar|aportaciones?|puntos|sumar)\b/.test(value);
  if (rejectsAforeInfonavit) next.afore_infonavit = false;
  // "¿Cuánto tengo en mi AFORE?" (24-nov, #12224) pregunta su saldo; no dice que quiera aportar.
  else if (!aforeWithdrawal && AFORE_INFONAVIT.test(value.replace(/\b(?:ya\s+)?(?:tengo|cuento con)\s+(?:mi\s+|una\s+|mis\s+)?(?:afore|infonavit|credito)\b/g, " ").replace(/\b(?:cuanto|cto|cuanto dinero|que saldo)\s+(?:tengo|hay|traigo)\s+(?:en|de)\s+(?:mi\s+|la\s+)?afore\b|\bsaldo (?:de|en) (?:mi |la )?afore\b|\bconsultar (?:mi |la )?afore\b/g, " ")) && !(mentionsOwn && !/\b(?:aportar|aportaciones|sumar|puntos|quiero|me interesa)\b/.test(value))) next.afore_infonavit = true;
  // "¿Cómo puedo hacer esas aportaciones?" = AFORE (caso Laura, 17-oct); "sin aportaciones" no.
  // "Aportar si es posible" a "¿…o también aportar a AFORE e INFONAVIT?" (caso real 21-oct).
  // 14-dic (#13179): "unos meses que dejé de aportar" = dejó de cotizar (semanas), no interés en AFORE.
  else if (/\b(?:deje|dejo|dejamos|deja|dejaron) de aportar\b|\bya no (?:aporto|he aportado|estoy aportando)\b/.test(value)) next.weeks = true;
  else if (/\b(?:aportaciones?|aportar|aporte)\b/.test(value) && !/\b(?:sin|ninguna|no tengo|no hay|no quiero|no puedo)\s+(?:\w+\s+)?(?:aportaciones?|aportar)\b/.test(value)) next.afore_infonavit = true;
  if (RETIREMENT.test(value)) next.retirement = true;
  next.unknown = !(next.service_medical || next.weeks || next.afore_infonavit || next.retirement);
  return next;
}

export function hasCommercialNeed(memory = {}) {
  // Si el cliente ya eligió un plan ("Me interesa el plan 1"), no se le vuelve a preguntar qué busca.
  if (memory.sales_cycle?.selected_plan) return true;
  const need = memory.commercial_need || {};
  // Only deterministic, structured signals count as commercial need. The LLM field
  // necesidad_principal may contain contextual prose (for example "desempleado") and
  // must never bypass the Need Before Recommendation guard by itself.
  return Boolean(need.service_medical || need.weeks || need.afore_infonavit || need.retirement);
}

export function isAdvisoryTurn(text = "") {
  const value = norm(text);
  return /\b(?:no se que me conviene|que me conviene|quiero que me guien|guiame|orientame|asesorame|quiero asesoria|necesito asesoria|busco asesoria|quiero orientacion|necesito orientacion|que opcion me conviene|que opcion seria mejor para mi)\b/.test(value);
}

export function needGuardDecision(memory = {}, combinedText = "") {
  if (memory?.sales_cycle?.authorized || hasCommercialNeed(memory)) return null;
  // An advisory turn must reach the conversational model. The guard still
  // prevents an unsupported recommendation afterwards, but it must not replace
  // the customer's request for guidance with the same discovery question.
  if (isAdvisoryTurn(combinedText)) return null;
  // 02-nov: se pregunta qué busca en cuanto se sabe si tiene IMSS (antes esperaba nombre, edad y actividad).
  if ((memory?.tiene_imss === null || memory?.tiene_imss === undefined) && !(memory?.resolved_questions || []).includes("tiene_imss") && !memory?.nombre) return null;
  // Si el cliente pregunta algo, se le responde primero (la IA contesta); no se repite la
  // pregunta de necesidad encima de su pregunta (caso real: se repitió 3 veces).
  // 24-nov (#12224): también las preguntas indirectas sin signo ("Yo quería saber si cto tengo en afore").
  if (/[?¿]/.test(String(combinedText)) || /^(?:que|cual|cuales|como|cuanto|cuando|donde|por que|tu dime|dime|me puedes|explicame)\b/.test(norm(combinedText)) || /\b(?:queria|quisiera|quiero|necesito|me gustaria) saber\b/.test(norm(combinedText))) return null;
  // 17-nov (#11765, #11777, #11819): ya se le preguntó qué busca y contestó otra cosa ("Tengo 54 años"): en vez de
  // repetir la pregunta se le presentan los dos planes para que elija.
  // 19-nov (#11953): el resumen de los dos planes salió dos veces igual. Ya se le dio: contesta el flujo normal.
  if (memory?.plans_overview_sent) return null;
  const askedBefore = /lo mas importante para ti|que te interesa principalmente|que buscas principalmente|que es lo que buscas principalmente|que te interesa mas/.test(norm(memory?.ultima_respuesta_agente || ""));
  if (askedBefore) return plansOverview();
  // 7-dic (#12821): "Si" otra vez tras un seguimiento recibía la misma pregunta de qué busca.
  if ((memory?.need_discovery_asks || 0) >= 1 && /^(?:si+|ok\w*|claro|va|sale|aja|bueno|de acuerdo)$/.test(norm(combinedText).replace(/[^a-z ]+/g, "").trim())) return plansOverview();
  // 13-nov (#11719): la misma pregunta salió 5 veces. A la tercera se le presentan los dos planes para que elija.
  if ((memory?.need_discovery_asks || 0) >= 2) return plansOverview();
  // "Quisiera información del plan 2": pide un plan o información concreta; se le responde, no se le pregunta qué busca.
  if (/\bplan\s*(?:1|2|uno|dos)\b|\b(?:informacion|info|precio|costo|cuanto)\b/.test(norm(combinedText))) return null;

  const candidateName = addressName(memory) || null;
  const firstName = candidateName && plausibleName(candidateName) ? candidateName : null;
  return {
    reply: `${firstName ? `${firstName}, para` : "Para"} orientarte mejor, ¿qué es lo más importante para ti con la afiliación: tener servicio médico, seguir cotizando semanas o también aportar a AFORE e INFONAVIT?`,
    question_key: "necesidad_principal",
    add_labels: [],
    remove_labels: [],
    handoff: false,
    handoff_reason: "",
  };
}

function plansOverview() {
  return {
    reply: "Te lo resumo para que elijas: el Plan 1 ($1,100 MXN mensuales) incluye servicio médico del IMSS y sigues sumando semanas cotizadas; el Plan 2 ($1,500 MXN mensuales) incluye lo mismo y además aportaciones a tu AFORE y puntos INFONAVIT. ¿Cuál te interesa más, el Plan 1 o el Plan 2?",
    question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", plans_overview: true,
  };
}

export function suppressRecommendationWithoutNeed(decision, memory = {}, combinedText = "") {
  if (hasCommercialNeed(memory) || memory?.sales_cycle?.authorized) return decision;
  // Ya vio los dos planes: la IA puede orientarle hacia uno sin volver a preguntar qué busca.
  if (memory?.plans_overview_sent) return decision;
  const text = String(decision?.reply || "");
  const recommendsPlan = /\b(te recomiendo|recomiendo|mejor opcion|mejor opción|plan\s*[12])\b/i.test(text);
  if (!recommendsPlan) return decision;
  // El cliente preguntó por un plan, los precios o qué ofrecen ("El plan 1 q implica?", "Hello! Can I get more
  // info?", "¿cómo se afilia uno trabajando por su cuenta?"; casos reales 23 al 25-oct): presentar los dos
  // planes (o el que preguntó) no es recomendar sin necesidad.
  const customer = norm(combinedText);
  const asksPlan = /\bplan\s*(?:1|2|uno|dos)\b/.test(customer);
  const asksInfo = /\b(?:informacion|info|more info|precio|precios|costo|costos|cuanto|planes|que ofrecen|que servicios|que manejan|como funciona|que implica|como se afilia|como me afilio|como me aseguro|como se asegura|diferencia)\b/.test(customer);
  const bothPlans = /\bplan\s*1\b/i.test(text) && /\bplan\s*2\b/i.test(text) && !/\b(?:te recomiendo|recomiendo|mejor opcion|mejor opción|te conviene)\b/i.test(text);
  if (asksPlan && !/\b(?:te recomiendo|recomiendo|te conviene)\b/i.test(text)) return decision;
  if (asksInfo && bothPlans) return decision;
  return needGuardDecision(memory, combinedText) || { ...decision, reply: "Con gusto te ayudo. Para recomendarte la mejor opción, ¿qué buscas principalmente: servicio médico, seguir cotizando semanas o también aportar a AFORE e INFONAVIT?", question_key: "necesidad_principal" };
}
