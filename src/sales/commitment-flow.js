import { INFONAVIT_CREDIT_PLAN2_TEXT } from "./infonavit-credit.js";
import { negatesCommitment } from "./commitment-negation.js";
import { confirmsStart, genericInterest } from "./start-confirmation.js";
import { detectDeferral } from "./customer-deferral.js";

function norm(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

function planLabel(plan) { return plan === "plan_2" ? "Plan 2" : plan === "plan_1" ? "Plan 1" : "el plan"; }
function planPrice(plan) { return plan === "plan_2" ? "$1,500 MXN mensuales" : plan === "plan_1" ? "$1,100 MXN mensuales" : null; }

// "Pues iniciar trámite" (caso real 21-oct) también es iniciar.
// "Si puedo iniciar mi trámite hoy mismo" (13-nov, #11692: recibió "sí, podemos iniciar hoy" sin abrir el expediente).
const START_RE = /^(?:(?:si|ok|pues|bueno|entonces|claro)[ ,]+)*(?:puedo|podemos|podria|podriamos)\s+(?:iniciar|empezar|comenzar|arrancar)\s+(?:con\s+)?(?:mi|el)\s+(?:tramite|proceso|alta)\b(?:\s+(?:hoy|hoy mismo|ahorita|ya|de una vez))*[ .!]*$|^(?:(?:si|ok|pues|bueno|va|entonces|claro)[ ,]+)*(?:lo|la)\s+(?:iniciamos|empezamos|comenzamos|hacemos|tramitamos|contratamos)\b|\b(?:iniciamos|empezamos|comenzamos|arrancamos)\s+(?:con\s+)?(?:el\s+|mi\s+)?(?:tramite|proceso|alta)\b|^(?:(?:pues|si|ok|bueno|entonces|claro|va|vamos a|ya)[ ,]*)*(?:iniciar|empezar|comenzar|arrancar)(?:le)?\s+(?:con\s+)?(?:el\s+|mi\s+)?(?:tramite|proceso|alta)\b|\b(?:si[, ]*)?(?:quiero|deseo|podemos|quiero que)\s+(?:iniciar|empezar|proceder|continuar|hacer)\s+(?:con\s+)?(?:el\s+)?(?:tramite|proceso|alta)|\b(?:iniciemos|empecemos|empezemos|comencemos|comenzemos|procedamos)\b|\badelante con (?:el )?(?:tramite|proceso|alta)\b|\b(?:si[, ]*)?me interesa[, ]+(?:iniciemos|empecemos|empezemos|procedamos)(?:\s+(?:con )?(?:el )?(?:tramite|proceso|alta))?\b|(?<!\bno )\bestoy de acuerdo\s+(?:a|en|con)\s+(?:que se (?:inicie|iniciara|empiece|empezara)|que (?:inicien|empiecen)|iniciar|empezar|pagar|contratar)\b|\bquisiera (?:yo )?que se (?:inicie|iniciara|empiece|empezara)\b|(?<!\bno )\b(?:inicia|inicie|inicien|empieza|empiece|empiecen|arranca|arranque)\s+(?:con\s+)?(?:el|mi)\s+(?:tramite|proceso|alta)\b/;
// 10-dic (#13046): "Estoy de acuerdo a pagar lo que es el paquete uno", "estoy de acuerdo a que se inicie para que ya
// tome proceso": aceptó iniciar (recibió una respuesta guardada del equipo sobre agendar una llamada).
// También "Para el plan 1", "con el plan 2", "mejor el 1" (caso real 20-oct).
const SELECTION_RE = /\b(?:me quedo con|elijo|prefiero|escojo|seria|sera|va a ser)(?:\s+el)?\s+plan\s*(1|uno|2|dos)\b|^(?:(?:y|pero|si|mejor)\s+)?(?:para|con|en)\s+(?:el\s+)?plan\s*(1|uno|2|dos)(?:\s+(?:por favor|porfa|mejor|entonces))?[ .!]*$|\bmejor el (?:plan\s*)?(?:1|uno|2|dos)\b/;
const INTEREST_ONLY_RE = /\bme interesa(?:\s+(?:adquirir|contratar|tomar|elegir|escoger))?(?:\s+el)?\s+plan\s*(1|uno|2|dos)\b|\b(?:quiero|deseo)\s+(?:adquirir|contratar|tomar)(?:\s+el)?\s+plan\s*(1|uno|2|dos)\b/;

// Misma frase que abre el trámite en commitmentDecision; next-sales-engine la usa para autorizar (5-nov: Mia
// respondía "Confirmo que deseas iniciar…" pero la venta no quedaba autorizada).
export function saysStart(text) {
  const v = norm(text);
  // "¿Si iniciamos el trámite hoy, cuándo pago?" pregunta, no acepta.
  if (!v || negatesCommitment(v) || (/[?¿]/.test(String(text)) && /^(?:y\s+)?si\s+(?:iniciamos|empezamos|comenzamos|inicio|empiezo|hacemos)\b/.test(v))) return false;
  return START_RE.test(v);
}

export function commitmentDecision(memory = {}, combinedText = "") {
  const text = norm(combinedText);
  const cycle = memory.sales_cycle || {};
  // "Plan 2. Empezamos con el trámite" (caso real 28-oct): vale el plan que nombra.
  const textPlans = [...new Set([...text.matchAll(/\bplan\s*(1|uno|2|dos)\b/g)].map(m => /1|uno/.test(m[1]) ? "plan_1" : "plan_2"))];
  const plan = (textPlans.length === 1 ? textPlans[0] : null) || cycle.selected_plan || cycle.recommended_plan || null;
  if (!text || cycle.authorized || negatesCommitment(text) || (detectDeferral(combinedText) && !confirmsStart(combinedText, memory))) return null;
  // Pide el Plan 2 teniendo crédito INFONAVIT activo: no aplica (22-oct).
  if (cycle.infonavit_credit && /\bplan\s*(?:2|dos)\b|\bpaquete\s*(?:2|dos)\b/.test(text)) {
    return { reply: INFONAVIT_CREDIT_PLAN2_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", commitment: "plan2_blocked" };
  }

  if ((START_RE.test(text) || confirmsStart(combinedText, memory)) && plan) {
    return {
      reply: `Perfecto. Confirmo que deseas iniciar el trámite con ${planLabel(plan)}${planPrice(plan) ? ` de ${planPrice(plan)}` : ""}. Voy a abrir tu expediente y comenzaremos con los datos y documentos necesarios.`,
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      commitment: "authorized",
    };
  }

  // "2) si escojo el plan 1 después puedo migrar al 2" (caso real 30-oct) es una pregunta, no una elección.
  const hypothetical = /[?¿]|\bsi\s+(?:escojo|elijo|tomo|contrato)\b|^\s*\d\)|\s\d\)\s/.test(String(combinedText || ""));
  if (SELECTION_RE.test(text) && plan && !hypothetical) {
    return {
      reply: `Perfecto, dejamos seleccionado el ${planLabel(plan)}${planPrice(plan) ? ` de ${planPrice(plan)}` : ""}. ¿Quieres que iniciemos tu trámite con el ${planLabel(plan)}?`,
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      commitment: "selected",
    };
  }

  // "Sí me interesa" con un plan ya en conversación: avanzar al cierre en vez de
  // volver a recomendar el mismo plan.
  if (genericInterest(combinedText) && plan) {
    return {
      reply: `¡Qué bien! Entonces seguimos con ${planLabel(plan)}${planPrice(plan) ? ` de ${planPrice(plan)}` : ""}. ¿Quieres que iniciemos tu trámite? Si antes tienes alguna duda, con gusto te la resuelvo.`,
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      commitment: "interested",
      selected_plan: plan,
    };
  }

  if (INTEREST_ONLY_RE.test(text)) {
    const explicit = text.match(/\bplan\s*(1|uno|2|dos)\b/)?.[1];
    const interestedPlan = explicit ? (/^(2|dos)$/.test(explicit) ? "plan_2" : "plan_1") : plan;
    if (!interestedPlan) return null;
    return {
      reply: `Perfecto. Veo que te interesa ${planLabel(interestedPlan)}${planPrice(interestedPlan) ? ` de ${planPrice(interestedPlan)}` : ""}. Si deseas continuar con la contratación, puedo guiarte con el siguiente paso. ¿Quieres que comencemos?`,
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      commitment: "interested",
      selected_plan: interestedPlan,
    };
  }
  return null;
}
