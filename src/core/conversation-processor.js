import { extractFast, containsCurp, containsNss } from "../memory/fast-extractor.js";
import { parseSchedule, isOpen, nextOpeningDate, outOfScheduleMessage } from "./business-hours.js";
import { analyzeSales, planNext, answered } from "../sales/sales-engine.js";
import { checkReply, asksImssStatus } from "../ai/quality-checker.js";
import { mergeMemory } from "../ai/services.js";
import { fallbackDecision, contextualNextStep } from "./fallback.js";
import { contextualActivityPatch, enforcePreAuthorizationDecision } from "./next-commercial-guard.js";
import { progressiveOpeningDecision, compactPlanRecommendation, priceObjectionDecision, contextualPlanExplanation, disclosureViolations, effectivePlan, medicalNotNeededDecision, onlyMedicalDecision, coverageAndRequirementsDecision } from "../sales/progressive-disclosure.js";
import { needGuardDecision, suppressRecommendationWithoutNeed, isAdvisoryTurn, deriveCommercialNeed, hasCommercialNeed } from "../sales/need-before-recommendation.js";
import { commitmentDecision } from "../sales/commitment-flow.js";
import { negatesCommitment } from "../sales/commitment-negation.js";
import { affirmsWithDocuments, confirmsStart } from "../sales/start-confirmation.js";
import { aiIntentDeferral, deferralDecision, detectDeferral, detectClosing, isClosingReply, isCourtesy } from "../sales/customer-deferral.js";
import { SelfSenders } from "./self-senders.js";
import { plausibleName, givenName, addressName } from "../semantic/name-validator.js";
import { isAutoReply, isChainSpam } from "../semantic/auto-reply.js";
import { adOpeningDecision } from "../sales/ad-openings.js";
import { asksNoContact, reactivationReplyDecision, resumeDate } from "../sales/reactivation.js";
import { menuChoiceText, overviewChoiceText } from "../sales/need-menu.js";
import { caseDiagnosisDecision, parseCaseData } from "../sales/case-diagnosis.js";
import { analyzeNextSale } from "../sales/next-sales-engine.js";
import { hotLeadReason } from "../operations/hot-lead-alerts.js";
import { hardTurnReason } from "./hard-turn.js";
import { updateProfile, personalTouch } from "../memory/customer-profile.js";
import { isTeamOff, nextTeamDay, todayName, parseOffDays } from "./team-days.js";
import { CALL_OFFER_MARK } from "./human-request.js";

// Quita la pregunta final y ofrece la llamada (9-nov).
export function withCallOffer(reply = "") {
  // Sin la pregunta final; si quedó colgando la frase que la introducía ("Si prefieres que una persona te atienda,"),
  // también se quita (19-nov, #12033: "…resuelva tus dudas, Si te ayuda a decidir…").
  const base = String(reply).trim().replace(/\s*¿[^¿?]*\?\s*$/, "").trim().replace(/(^|[.!?])\s*[^.!?]*,$/, "$1").trim();
  return `${base} Si te ayuda a decidir, ¿${CALL_OFFER_MARK} unos minutos y lo resuelva contigo? Dime sí y a qué hora te queda bien, y te marcamos a este número.`.trim();
}
import { scheduledStartIntro, scheduledStartNote } from "../sales/scheduled-start.js";
import { TEMPLATE_TEXTS } from "../chatwoot/whatsapp-templates.js";
import { isMiaInbox, isWebInbox } from "../chatwoot/web-channel.js";
import { directAnswerDecision, protectDeterministicDecision, isDeterministicDecision, stripDecisionMetadata } from "./deterministic-decision-policy.js";
import { arrays, hasAttachments, isContact, isIncoming, messagesOf } from "../utils/conversation.js";
import { stopLabels } from "../chatwoot/labels.js";
import { classifyIntent } from "../intent/intent-engine.js";
import { analyzeReliability } from "../semantic/reliability.js";
import { resolveNegationScope } from "../semantic/negation-scope-resolver.js";
import { orchestrateConversation, startedBefore1997, directAnswerText, detectDirectRequest } from "../orchestrator/conversation-orchestrator.js";
import { extractConversationFacts } from "../orchestrator/fact-extractor.js";
import { analyzeJudgment } from "../orchestrator/conversational-judgment.js";
import { analyzePatience, sensitiveSlotSuppressed } from "../semantic/conversational-patience.js";
import { resolveAnswer } from "../semantic/answer-resolver.js";
import { ensureAuthorizedSale } from "../operations/sale-factory.js";
import { discussedPlan } from "../sales/progressive-disclosure.js";
import { featureRejectionDecision } from "../sales/feature-rejection.js";
import { hasInfonavitCredit, INFONAVIT_CREDIT_TEXT, INFONAVIT_CREDIT_PLAN2_TEXT, INFONAVIT_CREDIT_SHORT_TEXT } from "../sales/infonavit-credit.js";
import { isAudioAttachment } from "../ai/audio.js";
import { declinesOnboarding, buildOnboardingDecision, ONBOARDING_COMPLETE_TEXT, CALL_ACK_TEXT, ONBOARDING_DECLINED_TEXT } from "../operations/onboarding-service.js";
import { specializedAdviceHandoff } from "./specialized-advice-handoff.js";
import { clarifyNss } from "./nss-wording.js";
import { fixCommonTypos } from "../semantic/typos.js";
import { customerResumeAt } from "./follow-up.js";
import { explicitHumanRequest, acceptsAdvisorOffer, callRequest, CALL_HANDOFF_TEXT, callHandoffText, acceptsCallOffer, callOfferReply } from "./human-request.js";
import { trace, traceEnabled } from "../utils/debug-trace.js";
import { paymentProofAttachment } from "../operations/payment-proof.js";
import { extractContactPhone } from "../operations/sale-factory.js";
import { formatAmount } from "../operations/customer-messages.js";
import { memoryAfterCancellation, SALE_STOP_LABELS } from "../operations/cancelled-sale.js";
import { serviceSaleActive } from "../operations/customer-service/service-sale.js";
import { guardAiReply } from "./ai-reply-guard.js";
import { agentStartedConversation, personAnsweredLast, mentionsOwnAdvisor, existingClient, ownAdvisorReply, EXISTING_CLIENT_TEXT } from "./agent-ownership.js";

// Etiqueta de Chatwoot que pausa a Mia solo en esa conversación.
export const PAUSE_LABEL = "pausar_mia";

const allowedLabels = new Set(["asignado", "cerrado", "chat_basura", "cliente", "embarazo", "no_contesta", "no_quiere_el_servicio", "predictivo", "proveedor", "reasignado", "rechazado", "seguimiento", "sin_atender", "validacion", "venta", "ya_tiene_servicio"]);
const protectedLabels = new Set(["asignado", "predictivo", "reasignado", "cliente", "venta"]);

// true si una persona del equipo (no Mia) mandó un mensaje público después de `sinceIso`.
// Mientras está cerrado Mia solo manda el aviso de horario, así que ese texto no cuenta.
function humanRepliedSince(conversation, sinceIso, miaAgentId, ignoreTexts = [], selfSenders = null) {
  const ignored = new Set(ignoreTexts.map(t => String(t || "").replace(/\s+/g, " ").trim()));
  const since = Date.parse(sinceIso || "") / 1000 || 0;
  return messagesOf(conversation).some(m => {
    const outgoing = m?.message_type === 1 || m?.message_type === "outgoing";
    const senderType = String(m?.sender_type || m?.sender?.type || "").toLowerCase();
    const senderId = Number(m?.sender_id || m?.sender?.id || 0);
    const text = String(m?.content || "").replace(/\s+/g, " ").trim();
    if (selfSenders?.isOwn?.(m)) return false;
    // Con el registro de mensajes de Mia, alguien del equipo que usa la cuenta de Mia sí cuenta como persona.
    return outgoing && m?.private !== true && senderType === "user" && (selfSenders?.tracking || senderId !== Number(miaAgentId)) && !ignored.has(text) && Number(m?.created_at || 0) >= since;
  });
}

// Mensajes del cliente que este turno debe procesar: los ids del buffer, con los
// adjuntos del webhook cuando la API de Chatwoot aún no los trae, y sin los ya procesados.
export function scrubOpeners(reply = "") {
  return String(reply || "")
    .replace(/(^|[.!?]\s+|[¡¿])veo que\s+/gi, (_m, pre) => `${pre}\u0000`)
    .replace(/,\s*veo que\s+/gi, ", ")
    .replace(/\u0000([a-záéíóúñ])/g, (_m, ch) => ch.toUpperCase())
    .replace(/\u0000/g, "");
}

// Lo que la IA lee de una imagen solo cuenta si es una identificación (INE, CURP, NSS). El nombre
// nunca reemplaza uno que ya teníamos (caso real 21-oct: el beneficiario del comprobante de pago).
export function identityOnly(found = {}, memory = {}) {
  const doc = String(found?.document_type || "").toLowerCase();
  const isId = ["ine", "curp", "nss"].includes(doc) || found?.ine_recibida === true;
  if (!isId) return {};
  const out = { ...found };
  if (memory?.nombre || !["ine", "curp"].includes(doc) || !plausibleName(out.nombre || "")) delete out.nombre;
  delete out.primer_nombre;
  return out;
}

function dropTrailingQuestion(reply = "") {
  const parts = String(reply).trim().split(/(?<=[.!?])\s+/);
  if (parts.length > 1 && /\?$/.test(parts.at(-1))) parts.pop();
  else if (parts.length === 1 && /\?$/.test(parts[0])) return "";
  return parts.join(" ").trim();
}

function batchFrom(conversation, snapshot, memories, conversationId) {
  const all = messagesOf(conversation);
  const wanted = new Set(snapshot.ids || []);
  const webhook = [...(snapshot.webhookMessages?.values?.() || [])];
  const webhookById = new Map(webhook.filter(m => m?.id).map(m => [String(m.id), m]));
  let batch = all
    .filter(m => m?.id && wanted.has(String(m.id)) && isIncoming(m) && m.private !== true && isContact(m))
    .map(m => {
      const hook = webhookById.get(String(m.id));
      if (!hook) return m;
      const fetchedAttachments = Array.isArray(m.attachments) ? m.attachments : [];
      const webhookAttachments = Array.isArray(hook.attachments) ? hook.attachments : [];
      return { ...hook, ...m, attachments: webhookAttachments.length ? webhookAttachments : fetchedAttachments };
    });
  if (!batch.length) batch = webhook.filter(m => isIncoming(m) && m.private !== true && isContact(m));
  const forced = new Set((snapshot.forceIds || []).map(String));
  return batch.filter(m => forced.has(String(m.id)) || !memories.hasProcessed(conversationId, m.id));
}

// Si la memoria perdió el plan, lo recupera de los últimos 12 mensajes de la conversación.
function recoverCommercialContext(conversation, memory = {}) {
  if (memory?.sales_cycle?.selected_plan || memory?.sales_cycle?.recommended_plan) return memory;
  const recent = messagesOf(conversation).slice(-12).map(m => String(m?.content || "")).join(" ").toLowerCase();
  const plan = /\bplan\s*(2|dos)\b/.test(recent) ? "plan_2" : /\bplan\s*(1|uno)\b/.test(recent) ? "plan_1" : null;
  if (!plan) return memory;
  return { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), stage: memory.sales_cycle?.stage || "plan_recommended", recommended_plan: plan } };
}

// Una respuesta de la IA un poco larga se recorta en la última oración completa (antes se tiraba toda y
// salía "¿Tienes alguna duda…?", caso real 22-oct al explicar el Plan 2).
export function fitLength(reply = "", max = 850) {
  const text = String(reply || "").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf(".\n"), cut.lastIndexOf("\n"));
  return end > max * 0.5 ? cut.slice(0, end + 1).trim() : text;
}

// Algunos clientes escriben con puntos en vez de espacios; sin esto ninguna regla los entiende.
export function undotted(text = "") {
  let value = String(text || "");
  // 10-dic (#13009): "Lo.  Q.  Pasa.  Q.   Ya.  Estoy.  Pensionado": un punto después de casi cada palabra.
  const words = value.split(/\s+/).filter(Boolean);
  const wordDots = words.filter(w => /^[\p{L}\d]+\.$/u.test(w)).length;
  if (words.length >= 4 && wordDots >= 3 && wordDots / words.length >= 0.7) value = value.replace(/([\p{L}\d])\.(?=\s)/gu, "$1").replace(/\s{2,}/g, " ");
  const dotted = (value.match(/[\p{L}\d]\.[\p{L}\d]/gu) || []).length;
  const spaces = (value.match(/ /g) || []).length;
  if (dotted < 3 || spaces >= dotted) return value;
  // 4-dic (#12737): ".cuado.niegatiba…", "pesion...en.ese", " .que": también el punto al inicio de palabra.
  return value.replace(/([\p{L}\d])\.(?=[\p{L}\d])/gu, "$1 ").replace(/(\.{2,})(?=\p{L})/gu, "$1 ").replace(/(^|\s)\.(?=\p{L})/gu, "$1");
}

// ¿La respuesta explica a fondo un plan? Devuelve "plan_1" | "plan_2" | null.
export function explainedPlanInReply(reply = "") {
  const text = String(reply || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const detail = [/\$?480\b|salario diario/, /incluye|seguro medico|servicio medico/, /48 horas|beneficiari|pareja|hijos/].filter(re => re.test(text)).length;
  if (detail < 2) return null;
  if (/plan 2\b/.test(text) && /1,?500/.test(text) && !/plan 1\b/.test(text)) return "plan_2";
  if (/plan 1\b/.test(text) && /1,?100/.test(text) && !/plan 2\b/.test(text)) return "plan_1";
  return null;
}

export const CAPTURE_REVIEW_TEXT = "Con gusto. Para revisar cuántas semanas tienes cotizadas te comunico con nuestro equipo de Captura: ellos sacan tu constancia de semanas con tu CURP o tu NSS. Si los tienes a la mano, compártelos por aquí y en un momento te atienden.";

// 14-dic (#13165): recordatorio para quien dijo que tiene su pensión en trámite (regla confirmada 7-dic).
const PENSION_PENDING_REMINDER = "Entiendo. Mientras tu pensión está en trámite no te conviene afiliarte: para tu solicitud necesitas seguir dado de baja, y si te damos de alta se reactiva tu registro y podrías afectar tu trámite. Cuando tengas tu resolución, si la necesitas, aquí estoy para ayudarte.";

export class ConversationProcessor {
  constructor({ config, chatwoot, labels, memories, agentRotation, ai, inspectorEvents, handoffRouter, humanHandoffRouter = null, workflow, turnLock = null, isMiaPaused = () => false, afterHours = null, followUps = null, selfSenders = null, requeue = null, templates = null, teamAnswers = null, experiments = null }) {
    this.templates = templates;
    this.teamAnswers = teamAnswers;
    this.experiments = experiments;
    // Sin config.team (pruebas) no hay días sin equipo; en producción viene de TEAM_OFF_DAYS.
    this.teamOffDays = config?.team ? parseOffDays(config.team.offDays) : new Set();
    this.config = config;
    this.chatwoot = chatwoot;
    this.labels = labels;
    this.memories = memories;
    this.agentRotation = agentRotation;
    this.ai = ai;
    this.inspectorEvents = inspectorEvents;
    this.handoffRouter = handoffRouter;
    this.humanHandoffRouter = humanHandoffRouter;
    this.captureReview = null;
    this.workflow = workflow;
    this.turnLock = turnLock;
    this.isMiaPaused = isMiaPaused;
    this.afterHours = afterHours;
    this.followUps = followUps;
    this.selfSenders = selfSenders || new SelfSenders();
    this.requeue = requeue;
  }

  async record(id, type, data = {}) {
    try { await this.inspectorEvents?.record(id, type, data); } catch {}
  }

  // Llama a la IA sin que un error (caída, límite de uso, tiempo agotado) detenga el turno:
  // registra el error y devuelve el valor de respaldo.
  async safeAi(conversationId, step, call, fallbackValue) {
    try {
      return await call();
    } catch (error) {
      console.error(`NEXT: falló la IA (${step}) en conversación ${conversationId}:`, error?.message || error);
      await this.record(conversationId, "ai_error", { step, error: String(error?.message || error).slice(0, 300) });
      return fallbackValue;
    }
  }

  // Handoff a un asesor humano: nota privada con resumen, aviso al cliente y asignación por rotación.
  // call=true: el cliente pidió que le llamen → rotación de asesores. Si no, atención humana → su rotación
  // (Jaqueline, Erika y Brenda; Ricardo salió el 29-oct), si está configurada.
  async transfer(conversationId, conversation, reason, memory, { customerText = null, call = false } = {}) {
    await this.labels.mergeSafe(conversationId, [this.config.ai.validationLabel], [], conversation);
    const summary = await this.safeAi(conversationId, "handoff_summary", () => this.ai.handoffSummary(conversation, reason, memory), `RESUMEN NO DISPONIBLE (falló la IA)\nMotivo de transferencia: ${reason}\nRevisa el historial de la conversación.`);
    // 8-dic: quien pide hablar con una persona o una llamada pasa por turnos a Captura (personas activas del área en
    // Operations), ya no a las listas fijas de asesores/atención humana (#12918 cayó con alguien que ya es de Validación).
    const toCapture = Boolean(this.captureReview);
    await this.chatwoot.sendMessage(conversationId, toCapture ? `MÍA → CAPTURA (${call ? "pidió llamada" : "pidió hablar con una persona"})\nMotivo: ${reason}\n\n${summary}` : summary, true);
    await this.chatwoot.sendMessage(conversationId, customerText || "Claro, le pido a un asesor de nuestro equipo que continúe contigo por aquí. Ya le paso lo que platicamos para que no tengas que repetirlo; en un momento te escribe.");
    if (toCapture) {
      const routed = await this.captureReview.route({ conversationId, reason, customer: { nombre: memory?.nombre || null }, title: call ? "Cliente pidió una llamada" : "Cliente pidió hablar con una persona", preferAgentId: memory?.advisor_affinity?.agent_id || null });
      await this.record(conversationId, "handoff", { reason, routed: { agent: routed?.agent || null, assigned: Boolean(routed?.assigned) }, rotation: "captura" });
      return routed;
    }
    let routed = null;
    const human = !call && this.humanHandoffRouter ? this.humanHandoffRouter : null;
    const router = human || this.handoffRouter;
    if (typeof router?.handoff === "function") routed = await router.handoff(conversationId, { reason, memory });
    else if (typeof router?.route === "function") routed = await router.route({ conversationId, reason, reservedAdvisor: human ? null : memory?.advisor_affinity || null });
    await this.record(conversationId, "handoff", { reason, routed, rotation: human ? "atencion_humana" : "asesores" });
    // Atención humana también es un caso de Atención a Clientes en Operations (6-nov), con quien ya la tiene.
    if (human) {
      try { await this.onCustomerServiceCase?.({ conversation_id: conversationId, kind: "human_request", reason, customer: { nombre: memory?.nombre || null, plan: memory?.sales_cycle?.selected_plan || memory?.sales_cycle?.recommended_plan || null }, assignTo: routed?.status === "completed" && routed?.agent?.id ? { id: routed.agent.id, name: routed.agent.name } : null }); }
      catch (error) { console.error("NEXT caso de Atención (atención humana):", error?.message || error); }
    }
    return routed;
  }

  // Revisión de semanas con un capturista (2-nov).
  async transferToCapture(conversationId, conversation, customerText, memory) {
    const reason = `Quiere revisar sus semanas cotizadas: "${String(customerText || "").replace(/\s+/g, " ").slice(0, 160)}"`;
    await this.labels.mergeSafe(conversationId, [this.config.ai.validationLabel], [], conversation);
    const summary = await this.safeAi(conversationId, "handoff_summary", () => this.ai.handoffSummary(conversation, reason, memory), `RESUMEN NO DISPONIBLE (falló la IA)\nMotivo: ${reason}`);
    await this.chatwoot.sendMessage(conversationId, `MÍA → CAPTURA (revisión de semanas)\n${reason}\n\n${summary}`, true);
    await this.chatwoot.sendMessage(conversationId, CAPTURE_REVIEW_TEXT);
    const routed = await this.captureReview.route({ conversationId, reason, customer: { nombre: memory?.nombre || null } });
    await this.record(conversationId, "capture_review_handoff", { reason, agent: routed?.agent?.name || null, assigned: Boolean(routed?.assigned) });
    const current = this.memories.get(conversationId) || memory;
    await this.memories.set(conversationId, { ...current, ultima_respuesta_agente: CAPTURE_REVIEW_TEXT, ultima_pregunta: null, handoff: { status: "completed", reason, agent_name: routed?.agent?.name || "Captura" } });
    return routed;
  }

  // Handoff especializado. 8-dic: ya no va a Atención a Clientes (ahí solo llegan los casos que se mandan con el
  // botón); se asigna por turnos a Captura con el mismo mensaje al cliente y la misma nota interna.
  async transferToCustomerService(conversationId, conversation, reason, memory, specialized = {}, customerText = null) {
    await this.labels.mergeSafe(conversationId, [this.config.ai.validationLabel], [], conversation);
    const summary = await this.safeAi(conversationId, "handoff_summary", () => this.ai.handoffSummary(conversation, reason, memory), `RESUMEN NO DISPONIBLE (falló la IA)\nMotivo de transferencia: ${reason}\nRevisa el historial de la conversación.`);
    const toCapture = Boolean(this.captureReview);
    await this.chatwoot.sendMessage(conversationId, `${toCapture ? "MÍA → CAPTURA (caso especializado)" : "MÍA → ATENCIÓN A CLIENTES"}\nMotivo: ${reason}\n\n${summary}`, true);
    await this.chatwoot.sendMessage(conversationId, customerText || "Para revisar correctamente esa parte de tu caso necesito apoyo de nuestro equipo. Voy a canalizar tu conversación y les dejaré el contexto de lo que ya revisamos para que no tengas que repetir la información.");
    if (toCapture) {
      const routed = await this.captureReview.route({ conversationId, reason, customer: { nombre: memory?.nombre || null }, title: "Caso especializado que Mia pasó a Captura" });
      await this.record(conversationId, "specialized_advice_handoff", { reason, kind: specialized?.kind || "specialized_advice", area: "captura", agent: routed?.agent?.name || null, assigned: Boolean(routed?.assigned) });
      return routed;
    }
    const teamId = Number(this.config.operations.customerServiceTeamId);
    const routed = await this.chatwoot.assignTeam(conversationId, teamId);
    await this.record(conversationId, "specialized_advice_handoff", { reason, kind: specialized?.kind || "specialized_advice", team_id: teamId, routed });
    // Caso para Atención a Clientes con responsable por rotación.
    try { await this.onCustomerServiceCase?.({ conversation_id: conversationId, kind: "specialized", reason, customer: { nombre: memory?.nombre || null, plan: memory?.sales_cycle?.selected_plan || memory?.sales_cycle?.recommended_plan || null } }); } catch (error) { console.error("NEXT Atención a Clientes (canalizado):", error?.message || error); }
    return routed;
  }

  // Cliente dado de baja por falta de pago que vuelve a escribir (26-oct): la primera vez se le explica que
  // para reactivar su afiliación debe cubrir el adeudo y se avisa a Cobranza; si manda un archivo se toma como
  // comprobante; después solo se le recuerda si pregunta algo. Mia no le vuelve a vender.
  async handleDebtCustomer(conversationId, sale, batch, combinedText, messageIds) {
    const memory = this.memories.get(conversationId) || {};
    const debt = sale.debt || {};
    const key = `${sale.sale_id}:${debt.dropped_at || ""}`;
    const proof = batch.some(hasAttachments);
    const proofName = batch.flatMap(m => m.attachments || []).map(a => a?.file_name || a?.filename || a?.name).find(Boolean) || null;
    try { this.workflow?.debtCustomerContacted?.(sale.sale_id, { conversation_id: conversationId, proof, proof_name: proofName }); } catch (error) { console.error("NEXT baja por falta de pago:", error?.message || error); }
    const amount = formatAmount(debt.amount ?? null);
    const plan = debt.plan === "plan_2" ? "Plan 2" : debt.plan === "plan_1" ? "Plan 1" : "plan";
    const first = sale.customer?.nombre ? givenName(sale.customer.nombre) : addressName(memory);
    const name = first && plausibleName(first) ? `, ${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()}` : "";
    const months = Number(debt.months || 1);
    const pending = months > 1 ? `de ${months} mensualidades del ${plan} (${amount} en total)` : `de tu mensualidad del ${plan} (${amount})`;
    const last = String(memory.ultima_respuesta_agente || "").trim();
    let reply = "";
    let note = "";
    let kind = "silent";
    if (proof && memory.debt_proof_ack !== key) {
      reply = "Gracias, recibí tu comprobante. Nuestra área de Cobranza lo valida y te confirmo por aquí la reactivación de tu afiliación.";
      note = `MÍA → COBRANZA\nEl cliente dado de baja por falta de pago envió un comprobante (${proofName || "archivo"}). Adeudo: ${amount}. Si es correcto, Supervisión lo reactiva en Operaciones (${sale.sale_id} → Reactivar).`;
      kind = "proof";
    } else if (memory.debt_notified !== key) {
      reply = `Hola${name}. Tu afiliación con MARTCOM fue dada de baja por falta de pago ${pending}. Para reactivarla es necesario cubrir ese pago pendiente. Nuestra área de Cobranza te comparte por aquí los datos para pagar; cuando lo realices, envíame tu comprobante, por favor.`;
      note = `MÍA → COBRANZA\nEl cliente ${sale.customer?.nombre || ""} (${sale.sale_id}) está dado de baja por falta de pago y volvió a escribir: «${String(combinedText || "(archivo)").slice(0, 200)}». Adeudo: ${amount} (${months} ${months === 1 ? "mes" : "meses"}, ${plan}). Compártanle los datos de pago; cuando pague, Supervisión lo reactiva en Operaciones.`;
      kind = "notice";
    } else if (/[?¿]/.test(combinedText) || /\b(?:cuenta|cuentas|datos para (?:pagar|el pago|depositar)|monto|cuanto|cuánto|como (?:le )?(?:pago|deposito)|donde (?:le )?(?:pago|deposito)|cuanto debo|reactivar\w*)\b/i.test(combinedText)) {
      // Antes bastaba con que mencionara "pago" ("me pagan por honorarios…", caso real 27-oct) y se le repetía.
      const reminder = `Para reactivar tu afiliación falta cubrir tu pago pendiente ${pending}. Nuestra área de Cobranza te comparte por aquí los datos para pagar; cuando lo realices, envíame tu comprobante, por favor.`;
      if (reminder !== last) { reply = reminder; kind = "reminder"; }
    }
    if (note) { try { await this.chatwoot.sendMessage(conversationId, note, true); } catch {} }
    if (reply) await this.chatwoot.sendMessage(conversationId, clarifyNss(reply));
    await this.memories.set(conversationId, {
      ...memory,
      ...(reply ? { ultima_respuesta_agente: reply, presentacion_realizada: true } : {}),
      ...(kind === "notice" ? { debt_notified: key } : {}),
      ...(kind === "proof" ? { debt_proof_ack: key, debt_notified: key } : {}),
    });
    await this.memories.markProcessedMany(conversationId, messageIds);
    this.followUps?.cancel?.(conversationId);
    await this.record(conversationId, "debt_customer_reply", { sale_id: sale.sale_id, kind, amount: debt.amount ?? null, reply: reply || null });
  }

  // Registra un comprobante de pago si el expediente lo espera. Devuelve true si lo registró.
  async registerPaymentProof(conversationId, batch, snapshot, combinedText) {
    const sale = this.workflow?.store?.findByConversationId?.(conversationId);
    if (sale?.status !== "payment_requested") return false;
    const proof = paymentProofAttachment(batch) || paymentProofAttachment([...(snapshot?.webhookMessages?.values?.() || [])]);
    if (!proof) return false;
    try {
      this.workflow.receivePayment(sale.sale_id, { ...proof, by: "Mia · comprobante recibido por Chatwoot", notes: combinedText || "Comprobante enviado por el cliente" });
      await this.record(conversationId, "payment_proof_auto_detected", { sale_id: sale.sale_id, proof_name: proof.proof_name, attachment_id: proof.attachment_id, file_type: proof.file_type });
      return true;
    } catch (error) {
      await this.record(conversationId, "payment_proof_auto_detection_failed", { sale_id: sale.sale_id, error: error.message });
      console.error("NEXT no pudo registrar comprobante automáticamente:", error);
      return false;
    }
  }

  // Horario de atención por día (AI_SCHEDULE). Sin horario configurado, siempre abierto.
  scheduleWeek() {
    const text = this.config.ai?.schedule;
    if (!text) return null;
    if (this._scheduleText !== text) { this._scheduleWeek = parseSchedule(text); this._scheduleText = text; }
    return this._scheduleWeek;
  }

  inSchedule(now = new Date()) {
    const week = this.scheduleWeek();
    return !week || isOpen(week, now, this.config.ai.timezone);
  }

  async notifyOutOfSchedule(conversationId, messageIds, now = new Date()) {
    const week = this.scheduleWeek();
    // Un aviso por conversación y por periodo cerrado: la clave es la fecha de la siguiente apertura.
    const period = week ? nextOpeningDate(week, now, this.config.ai.timezone) : "sin-horario";
    // Chat omitido (11-nov): tampoco recibe el aviso de horario.
    if (this.memories.get(conversationId)?.mia_omitted?.active) return this.record(conversationId, "ignored_out_of_schedule", { message_ids: messageIds.map(String), notice_sent: false, reason: "omitted" });
    const firstNotice = !this.turnLock || this.turnLock.claim(conversationId, [`fuera-horario-${period}`]);
    await this.record(conversationId, "ignored_out_of_schedule", { message_ids: messageIds.map(String), notice_sent: firstNotice, reopens: period });
    if (firstNotice && week) await this.chatwoot.sendMessage(conversationId, outOfScheduleMessage(week));
  }

  async markAssigned(conversationId, currentLabels, conversation) {
    const { assignedLabel, unattendedLabel } = this.config.ai || {};
    if (!assignedLabel) return currentLabels;
    const names = currentLabels.map(label => (typeof label === "string" ? label : label?.title));
    if (names.includes(assignedLabel) && !names.includes(unattendedLabel)) return currentLabels;
    const updated = await this.labels.mergeSafe(conversationId, [assignedLabel], unattendedLabel ? [unattendedLabel] : [], conversation);
    await this.record(conversationId, "assigned_label_applied", { label: assignedLabel, removed: names.includes(unattendedLabel) ? unattendedLabel : null });
    return updated;
  }

  async process(conversationId, snapshot) {
    // ── 1. Cargar la conversación y mezclar adjuntos que solo trae el webhook ──
    const conversation = await this.chatwoot.getConversation(conversationId);
    const webhookMessages = [...(snapshot?.webhookMessages?.values?.() || [])];
    if (webhookMessages.length) {
      const byId = new Map(messagesOf(conversation).filter(m => m?.id).map(m => [String(m.id), m]));
      for (const wm of webhookMessages) {
        if (!wm?.id) continue;
        const existing = byId.get(String(wm.id));
        const wa = Array.isArray(wm.attachments) ? wm.attachments : [];
        if (existing && wa.length) existing.attachments = wa;
        else if (!existing) conversation.messages = [...(conversation.messages || []), wm];
      }
    }

    // ── 1b. Retomar mensajes que llegaron fuera de horario ──
    // Al abrir, los mensajes de la noche se atienden junto con lo que el cliente escriba ahora,
    // en un solo turno. Si una persona del equipo ya le contestó, Mia no se mete.
    let resumedAfterHours = false;
    const queued = this.afterHours?.has?.(conversationId) && this.inSchedule() ? this.afterHours.take(conversationId) : null;
    if (queued) {
      const closed = ["resolved", "closed"].includes(String(conversation?.status || "").toLowerCase());
      if (closed || humanRepliedSince(conversation, queued.first_at, this.config.chatwoot.agentId, [this.scheduleWeek() && outOfScheduleMessage(this.scheduleWeek())], this.selfSenders)) {
        await this.record(conversationId, "after_hours_skipped", { reason: closed ? "conversation_closed" : "human_replied", message_ids: queued.ids });
        await this.memories.markProcessedMany(conversationId, queued.ids);
      } else {
        snapshot = { ...(snapshot || {}), ids: [...new Set([...(snapshot?.ids || []).map(String), ...queued.ids])], forceIds: queued.force ? queued.ids : [] };
        resumedAfterHours = true;
        await this.record(conversationId, "after_hours_resumed", { message_ids: queued.ids, since: queued.first_at });
      }
    }

    // ── 1c. Mensajes que no vienen en la conversación ──
    // GET /conversations/:id de Chatwoot solo trae los mensajes más recientes. Al retomar un
    // chat de la noche (o rescatarlo) no hay webhook, y si el último mensaje es el aviso de
    // horario el mensaje del cliente no aparecía: Mia no contestaba nada. Se completan con
    // la lista de mensajes.
    const knownIds = new Set(messagesOf(conversation).map(m => String(m?.id)));
    const missingIds = (snapshot?.ids || []).map(String).filter(id => !knownIds.has(id));
    if (missingIds.length && typeof this.chatwoot.getMessages === "function") {
      try {
        const raw = await this.chatwoot.getMessages(conversationId);
        const list = Array.isArray(raw?.payload) ? raw.payload : Array.isArray(raw) ? raw : messagesOf(raw);
        const extra = list.filter(m => m?.id && !knownIds.has(String(m.id)));
        if (extra.length) conversation.messages = [...messagesOf(conversation), ...extra].sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
      } catch (error) {
        await this.record(conversationId, "chatwoot_messages_fetch_failed", { error: String(error?.message || error).slice(0, 300) });
      }
    }

    // ── 2. Guardas de aislamiento: inbox, asignación y etiquetas de alto ──
    const inboxOf = Number(conversation?.inbox_id || conversation?.inbox?.id);
    if (!isMiaInbox(this.config, inboxOf)) return;
    // 21-dic: conversación del sitio web; el envío adapta textos y plantillas (web-channel.js).
    if (isWebInbox(this.config, inboxOf) && this.memories.get(conversationId)?.channel !== "web") await this.memories.merge(conversationId, { channel: "web" });
    const assigneeId = Number(conversation?.meta?.assignee?.id || conversation?.assignee?.id || 0);
    // Una conversación reasignada a otra persona solo se procesa para registrar el
    // comprobante de un expediente que espera pago (excepción acordada con server.js).
    // En ese caso Mia NUNCA responde: solo registra el comprobante y termina.
    const reassigned = Boolean(assigneeId && assigneeId !== Number(this.config.chatwoot.agentId));
    const pendingSale = this.workflow?.store?.findByConversationId?.(conversationId);
    // También se procesa (sin que Mia responda) la respuesta a la plantilla de vigencia.
    const awaitingValidity = Boolean(pendingSale?.validity?.awaiting_customer_reply);
    // Cliente dado de baja por falta de pago (aunque escriba desde otra conversación): Mia le pide cubrir su adeudo.
    const debtSale = pendingSale?.status === "dropped_nonpayment" ? pendingSale
      : (!pendingSale ? this.workflow?.store?.findDroppedByContact?.({ contactId: conversation?.meta?.sender?.id || conversation?.contact_id || conversation?.contact?.id || null, phone: extractContactPhone(conversation) }) || null : null);
    // Aviso a Operations: el cliente de un expediente en proceso escribió (aunque lo atienda una persona).
    {
      const incoming = [...(snapshot?.webhookMessages?.values?.() || [])].filter(m => isIncoming(m) && m?.private !== true);
      const text = incoming.map(m => m.content || ((m.attachments || []).length ? "📎 Envió un archivo" : "")).filter(Boolean).join(" · ");
      if (incoming.length && (pendingSale || debtSale) && this.onOperationsCustomerMessage) { try { await this.onOperationsCustomerMessage(pendingSale || debtSale, text); } catch {} }
      // Atención a Clientes: aviso a quien tiene el caso, o caso nuevo si el cliente ya completó su trámite.
      if (incoming.length && this.onCustomerServiceMessage) { try { await this.onCustomerServiceMessage(conversationId, text, pendingSale); } catch {} }
    }
    // Venta cerrada por Atención a Clientes (28-oct): el cliente es de Atención; Mia no sigue la venta ni contesta.
    if (serviceSaleActive(this.memories.get(conversationId))) {
      await this.record(conversationId, "service_sale_skip", { message_ids: (snapshot?.ids || []).map(String) });
      return;
    }
    // Se registra para que el Inspector y el .txt digan por qué Mia no contestó (antes era silencio sin rastro).
    if (reassigned && pendingSale?.status !== "payment_requested" && !awaitingValidity && !debtSale) {
      await this.record(conversationId, "reassigned_skip", { assignee_id: assigneeId, assignee_name: conversation?.meta?.assignee?.name || null, message_ids: (snapshot?.ids || []).map(String) });
      return;
    }
    let currentLabels = conversation?.labels || [];
    // Expediente cancelado: las etiquetas del trámite (venta, validación, completado) ya no callan a Mia.
    const cancelledSale = pendingSale?.status === "cancelled";
    const stopped = currentLabels.some(label => { const name = typeof label === "string" ? label : label?.title; return stopLabels.has(name) && !(cancelledSale && SALE_STOP_LABELS.has(name)); });
    if (stopped && !awaitingValidity && !debtSale) {
      await this.record(conversationId, "stop_label_skip", { labels: currentLabels.map(l => typeof l === "string" ? l : l?.title).filter(Boolean), message_ids: (snapshot?.ids || []).map(String) });
      return;
    }
    // Pausa: global desde Operations o por conversación con la etiqueta "pausar_mia".
    // Mia no responde ni registra nada; los mensajes quedan para que los atienda una persona.
    const pausedByLabel = currentLabels.some(label => (typeof label === "string" ? label : label?.title) === PAUSE_LABEL);
    // Chat omitido desde Operations → Chats de Mia (11-nov): igual que la pausa, pero sin etiqueta en Chatwoot.
    const omitted = Boolean(this.memories.get(conversationId)?.mia_omitted?.active);
    if (pausedByLabel || omitted || this.isMiaPaused()) {
      await this.record(conversationId, "mia_paused_skip", { reason: pausedByLabel ? "label" : omitted ? "omitted" : "global", message_ids: (snapshot?.ids || []).map(String) });
      // Se marcan como atendidos para que, al reanudar, Mia no conteste mensajes viejos.
      if (snapshot?.ids?.length) await this.memories.markProcessedMany(conversationId, snapshot.ids);
      return;
    }

    // ── 3. Armar el lote de mensajes nuevos del cliente ──
    const batch = batchFrom(conversation, snapshot, this.memories, conversationId);
    trace("processor", ({
      conversation: conversationId,
      snapshot_ids: (snapshot?.ids || []).map(String),
      webhook_messages: webhookMessages.map(m => ({ id: String(m?.id || ""), attachments: Array.isArray(m?.attachments) ? m.attachments.length : 0 })),
      batch: batch.map(m => ({ id: String(m?.id || ""), attachments: Array.isArray(m?.attachments) ? m.attachments.length : 0 })),
      authorized: Boolean(this.memories.get(conversationId)?.sales_cycle?.authorized),
      expected: this.memories.get(conversationId)?.operations?.onboarding_next || this.memories.get(conversationId)?.operations?.onboarding_last_requested || null,
    }));
    if (!batch.length) {
      // Antes era silencio sin rastro (caso 20-oct: "No es lo que busco / Gracias" quedó sin respuesta).
      // Solo cuando el turno venía de una respuesta reemplazada: al retomar los chats de la noche es normal
      // (ya se contestó en el primer turno) y en el .txt salía como "no respondió".
      if ((snapshot?.ids || []).length && (snapshot?.sources || []).includes("superseded")) await this.record(conversationId, "empty_batch_skipped", { message_ids: (snapshot.ids || []).map(String), sources: snapshot.sources || [] });
      return;
    }
    if (traceEnabled()) await this.record(conversationId, "attachment_pipeline_debug", {
      snapshot_ids: (snapshot.ids || []).map(String),
      webhook: [...(snapshot.webhookMessages?.values?.() || [])].map(m => ({
        id: String(m?.id || ""),
        attachments: Array.isArray(m?.attachments) ? m.attachments.length : 0,
        keys: (m?.attachments || []).map(x => Object.keys(x || {})),
        type: (m?.attachments || []).map(x => String(x?.file_type || x?.content_type || "")),
        has_url: (m?.attachments || []).map(x => Boolean(x?.data_url || x?.download_url || x?.file_url || x?.url)),
      })),
      batch: batch.map(m => ({
        id: String(m?.id || ""),
        attachments: Array.isArray(m?.attachments) ? m.attachments.length : 0,
        keys: (m?.attachments || []).map(x => Object.keys(x || {})),
        type: (m?.attachments || []).map(x => String(x?.file_type || x?.content_type || "")),
        has_url: (m?.attachments || []).map(x => Boolean(x?.data_url || x?.download_url || x?.file_url || x?.url)),
      })),
    });
    const messageIds = batch.map(m => m.id);
    // El chat lo abrió un asesor desde el número de MARTCOM y Mia no ha participado: es suyo (casos reales
    // 23 al 26-oct, Isela Galicia: "Muchas gracias por recibir mi llamada…" y Mia le vendía a su cliente).
    if (!pendingSale && !debtSale && agentStartedConversation(conversation, this.config.chatwoot.agentId, this.selfSenders)) {
      await this.record(conversationId, "agent_owned_skip", { message_ids: messageIds.map(String) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // El cliente escribió: se cancelan los seguimientos pendientes.
    this.followUps?.customerWrote(conversationId);
    // Una persona del equipo contestó al último (en las últimas 24 h): el cliente le está contestando a ella.
    // Con el trámite ya aceptado Mia no responde (los datos y documentos sí se guardan); antes de aceptar sigue
    // vendiendo, porque el equipo a veces cierra con una pregunta y Mia abre el expediente (caso Enedino, 20-oct).
    // 24-nov (#11895): GET /conversations/:id de Chatwoot trae solo el último mensaje, así que la regla nunca veía a
    // la persona que escribió antes. Con el trámite aceptado se piden los mensajes recientes para revisarlo.
    let ownershipView = conversation;
    const quotedIds = batch.map(m => m?.content_attributes?.in_reply_to).filter(id => id !== undefined && id !== null && id !== "");
    // 1-dic (#11211): también con prospectos — si una persona del equipo les acaba de escribir, Mia no se mete.
    if (!awaitingValidity && typeof this.chatwoot.getMessages === "function") {
      try {
        const raw = await this.chatwoot.getMessages(conversationId);
        const list = Array.isArray(raw?.payload) ? raw.payload : Array.isArray(raw) ? raw : messagesOf(raw);
        const byId = new Map([...list, ...messagesOf(conversation)].filter(m => m?.id).map(m => [String(m.id), m]));
        ownershipView = { messages: [...byId.values()].sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0)) };
      } catch (error) {
        await this.record(conversationId, "chatwoot_messages_fetch_failed", { error: String(error?.message || error).slice(0, 300) });
      }
    }
    const personLast = awaitingValidity ? null : personAnsweredLast(ownershipView, messageIds, { miaAgentId: this.config.chatwoot.agentId, selfSenders: this.selfSenders, sinceIso: this.memories.get(conversationId)?.capture_intervention?.released_at || null });
    // El cliente contestó a la plantilla de vigencia: se le entrega su documento y listo.
    if (awaitingValidity && typeof this.onValidityReply === "function") {
      let delivered = false;
      try { delivered = await this.onValidityReply(conversationId); }
      catch (error) { await this.record(conversationId, "validity_reply_delivery_failed", { error: String(error?.message || error).slice(0, 300) }); }
      // Con el chat en manos de Operaciones (etiqueta de alto o reasignado) Mia no conversa.
      if (delivered || stopped || reassigned) {
        await this.memories.markProcessedMany(conversationId, messageIds);
        return;
      }
    }
    // Fuera del horario de atención Mia no conversa: avisa una sola vez por periodo
    // cerrado y deja los mensajes sin marcar para que el equipo los vea al abrir.
    if (!this.inSchedule()) {
      this.afterHours?.add(conversationId, messageIds);
      await this.notifyOutOfSchedule(conversationId, messageIds);
      return;
    }
    // Un mismo mensaje del cliente se atiende una sola vez, aunque llegue duplicado.
    if (this.turnLock && !this.turnLock.claim(conversationId, messageIds)) {
      await this.record(conversationId, "duplicate_turn_skipped", { message_ids: messageIds.map(String) });
      return;
    }
    // ── 3b. Notas de voz → texto (máx. 10 min). Mia contesta como si lo hubiera escrito y el equipo
    // ve la transcripción en una nota privada de Chatwoot. ──
    let audioTooLong = false;
    for (const m of batch) {
      const audios = (m.attachments || []).filter(isAudioAttachment);
      if (!audios.length || String(m.content || "").trim() || !this.ai?.transcribeAudio) continue;
      const texts = [];
      for (const audio of audios.slice(0, 3)) {
        let result;
        try { result = await this.ai.transcribeAudio(audio); } catch (error) { result = { ok: false, reason: "error", error: String(error?.message || error) }; }
        await this.record(conversationId, result.ok ? "audio_transcribed" : "audio_transcription_failed", { message_id: String(m.id), seconds: result.seconds ? Math.round(result.seconds) : null, reason: result.reason || null, text: result.ok ? result.text.slice(0, 2000) : null, error: result.error || null });
        if (result.ok) texts.push(result.text);
        else if (result.reason === "too_long") audioTooLong = true;
      }
      if (texts.length) {
        m.content = texts.join(" ");
        m.__transcribed = true;
        try { await this.chatwoot.sendMessage(conversationId, `🎤 Transcripción de la nota de voz del cliente:\n«${texts.join(" ")}»`, true); } catch {}
      }
    }
    // "Si.laberdad.tengo.apenas.55.años." (caso real 19-oct): puntos en lugar de espacios.
    let combinedText = fixCommonTypos(undotted(batch.map(m => m.content || "").filter(Boolean).join("\n").trim()));
    if (!combinedText && !batch.some(hasAttachments)) {
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // Solo signos ("." o "...", caso real 27-oct: recibió otra vez la recomendación del Plan 2): no se contesta.
    if (/^[\s.,;:…·_-]+$/.test(combinedText) && !batch.some(hasAttachments)) {
      await this.record(conversationId, "punctuation_only_skipped", { customer_text: combinedText.slice(0, 40) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // 9-dic (#12870): solo emojis ("😘🌾", "💌🌹💋") después de que Mia ya se presentó: no se contesta; antes recibía
    // una y otra vez "¿qué buscas principalmente…?".
    if (!/[\p{L}\p{N}]/u.test(combinedText) && /\p{Extended_Pictographic}/u.test(combinedText) && !batch.some(hasAttachments) && this.memories.get(conversationId)?.presentacion_realizada) {
      await this.record(conversationId, "emoji_only_skipped", { customer_text: combinedText.slice(0, 40) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // Respuesta automática de otro negocio: no se contesta (no es el cliente escribiendo).
    if ((isAutoReply(combinedText) || isChainSpam(combinedText)) && !batch.some(hasAttachments)) {
      await this.record(conversationId, "auto_reply_ignored", { customer_text: combinedText.slice(0, 300) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    if (debtSale) {
      await this.handleDebtCustomer(conversationId, debtSale, batch, combinedText, messageIds);
      return;
    }
    if (reassigned) {
      await this.registerPaymentProof(conversationId, batch, snapshot, combinedText);
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // Al recibir el chat Mia pone la etiqueta "asignado" y quita "sin_atender" (igual que producción).
    currentLabels = await this.markAssigned(conversationId, currentLabels, conversation);

    // ── 4. Análisis determinista del turno ──
    let base = recoverCommercialContext(conversation, this.memories.get(conversationId));
    // Pruebas A/B: el cliente contestó después de recibir una versión.
    const pendingExperiments = Object.entries(base.experiments || {}).filter(([, e]) => e && !e.replied_at);
    if (pendingExperiments.length) base = { ...base, experiments: { ...base.experiments, ...Object.fromEntries(pendingExperiments.map(([id, e]) => [id, { ...e, replied_at: new Date().toISOString() }])) } };
    // Si la memoria aún dice "en trámite" con un expediente cancelado, se atiende como prospecto.
    if (cancelledSale && (base.sales_cycle?.authorized || base.operations?.sale_id)) {
      base = memoryAfterCancellation(base);
      await this.memories.set(conversationId, base);
      await this.record(conversationId, "cancelled_sale_memory_reset", { sale_id: pendingSale.sale_id });
    }
    // Nombres mal capturados en versiones anteriores ("Deje Trabajar", "Claro Que Si") se descartan.
    if (base.nombre && !plausibleName(base.nombre)) base = { ...base, nombre: null, primer_nombre: null };
    // Si lo último que vio el cliente fue una pregunta de una persona del equipo ("¿Te gustaría
    // comenzar con tu trámite?"), su "Si por favor" responde a eso (caso real 20-oct, Enedino).
    {
      const batchIdSet = new Set(messageIds.map(String));
      const firstBatchAt = Math.min(...messagesOf(conversation).filter(m => batchIdSet.has(String(m.id))).map(m => Number(m.created_at || 0)).filter(n => n > 0), Infinity);
      const lastOutgoing = messagesOf(conversation)
        .filter(m => (m?.message_type === 1 || m?.message_type === "outgoing") && m?.private !== true && String(m?.content || "").trim() && Number(m.created_at || 0) <= firstBatchAt)
        .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0)).at(-1);
      const byHuman = lastOutgoing && !this.selfSenders?.isOwn?.(lastOutgoing)
        && String(lastOutgoing?.sender_type || lastOutgoing?.sender?.type || "").toLowerCase() === "user"
        && Number(lastOutgoing?.sender_id || lastOutgoing?.sender?.id || 0) !== Number(this.config.chatwoot.agentId);
      if (byHuman && String(lastOutgoing.content).trim() !== String(base.ultima_respuesta_agente || "").trim()) {
        base = { ...base, ultima_respuesta_agente: String(lastOutgoing.content).trim() };
      }
    }
    // 24-nov (#12146): el cliente contestó "Sí, por favor" citando "¿Quieres que te explique cómo funciona?", pero lo
    // último que había mandado Mia era "¿Te gustaría que iniciemos tu trámite?" y se le abrió el expediente. Si el
    // cliente cita un mensaje de Mia (o del equipo), su respuesta es a ese mensaje.
    if (quotedIds.length) {
      const quoted = messagesOf(ownershipView).find(m => String(m.id) === String(quotedIds.at(-1)));
      const quotedText = String(quoted?.content || "").trim();
      if (quoted && (quoted.message_type === 1 || quoted.message_type === "outgoing") && quoted.private !== true && quotedText && quotedText !== String(base.ultima_respuesta_agente || "").trim()) {
        await this.record(conversationId, "quoted_reply_context", { quoted_id: String(quoted.id), quoted_text: quotedText.slice(0, 160) });
        base = { ...base, ultima_respuesta_agente: quotedText };
      }
    }
    // Respuesta al menú numerado del seguimiento ("2", "la 3"): se traduce a la necesidad para seguir la venta.
    const menuChoice = menuChoiceText(base.ultima_respuesta_agente, combinedText) || overviewChoiceText(base.ultima_respuesta_agente, combinedText);
    if (menuChoice) {
      await this.record(conversationId, "need_menu_choice", { customer_text: combinedText.slice(0, 40), as: menuChoice });
      combinedText = menuChoice;
    }
    const intent = classifyIntent(combinedText, base);
    const salesCyclePatch = analyzeNextSale(combinedText, base).patch;
    const fastPatch = extractFast(combinedText, base);
    const answerResolution = resolveAnswer(combinedText, base);
    const answerPatch = { ...(answerResolution.patch || {}), resolved_questions: [...(answerResolution.resolved || [])] };
    const activityPatch = contextualActivityPatch(combinedText, base);
    if (containsCurp(combinedText)) fastPatch.curp_recibida = true;
    // "Trabajé del 86 al 90": cotizó antes de 1997 (Ley 73); sirve para orientar sobre pensión.
    // Respuesta a "¿en qué año empezaste a cotizar?" (apertura del anuncio de pensión): basta el año.
    const askedStartYear = /en que ano empezaste a cotizar/.test(String(base.ultima_respuesta_agente || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ñ/g, "n"));
    const yearAnswer = askedStartYear && /\b(?:19[5-8]\d|199[0-6])\b|\b(?:el|del|en el|desde el|desde|en)\s+(?:[5-8]\d|9[0-6])\b(?!\s*a(?:n|ñ)os)/i.test(combinedText);
    if (startedBefore1997(combinedText) || yearAnswer || parseCaseData(combinedText, { askedStartYear }).ley === 73) fastPatch.pension_data = { ...(fastPatch.pension_data || {}), cotizo_antes_1997: true };
    if (containsNss(combinedText)) fastPatch.nss_recibido = true;
    // Si Mia está esperando el NSS y el cliente manda solo un número de 11 dígitos (con guiones o
    // espacios), se toma aunque el dígito verificador no cuadre: Captura lo valida en el expediente.
    else if ((base.operations?.onboarding_next === "nss" || /compárteme por favor el NSS/.test(String(base.ultima_respuesta_agente || ""))) && /^[\s\d.\-]+$/.test(combinedText) && combinedText.replace(/\D/g, "").length === 11) {
      fastPatch.nss_recibido = true;
      fastPatch.nss_valor = combinedText.replace(/\D/g, "");
    }
    const facts = extractConversationFacts(combinedText, base);
    const reliability = analyzeReliability(combinedText, base, {
      ...fastPatch,
      ...activityPatch,
      ...facts.patch,
      intereses: { ...(fastPatch.intereses || {}), ...(facts.patch.intereses || {}) },
      slots: { ...(fastPatch.slots || {}), ...(facts.patch.slots || {}) },
    });
    const orchestration = orchestrateConversation(combinedText, base);
    const judgment = analyzeJudgment(combinedText, base);
    const patience = analyzePatience(combinedText, base);
    const negation = resolveNegationScope(combinedText);
    if (negation.status === "ambiguous") {
      judgment.shouldHandoff = false;
      judgment.directAnswer = negation.clarification;
      judgment.question = { type: "clarify_interest", answerKey: null };
    }

    // ── 5. Extracción con IA (texto ambiguo y, tras autorización, documentos) ──
    const llmPatch = (await this.safeAi(conversationId, "extract", () => this.ai.extractAmbiguous(base, combinedText, conversation), {})) || {};
    llmPatch.contradicciones = [];
    // La necesidad comercial se calcula sin IA: si la extracción falla o tarda, no se pierde
    // ("quiero seguir sumando para pensionarme" y luego Mia volvía a preguntar qué buscaba).
    if (!llmPatch.commercial_need) llmPatch.commercial_need = deriveCommercialNeed(combinedText, base.commercial_need);
    // "Todo" a "¿qué es lo más importante para ti…?" = servicio médico, semanas y AFORE/INFONAVIT (caso real 15-oct).
    const askedNeed = base.ultima_pregunta === "necesidad_principal" || /lo mas importante para ti|que te interesa principalmente|que buscas principalmente|lo buscas principalmente|tambien te interesa aportar|necesidad principal|que necesitas principalmente/.test(String(base.ultima_respuesta_agente || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    if (askedNeed && /^(?:(?:en si|pues|si|bueno)\s+)?(?:en\s+)?(?:todo|todos|todas|las tres|los tres|las 3|los 3|las tres cosas|las 3 cosas|ambos|ambas|ambos cosas|ambas cosas|todo eso|todo lo anterior|todo lo mencionado|de todo|me interesa todo|cobertura completa|la cobertura completa|completo|el completo|lo mas completo|el mas completo|el plan completo|todo completo|quiero todo|todo completo)\b|\b(?:requiero|necesito|quiero) todo\b|\btodos los (?:servicios|beneficios)\b|\bel (?:servicio|plan) completo\b/.test(combinedText.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim())) {
      // "Todo menos Infonavit" (caso real 19-oct): todo salvo lo excluido.
      const excludes = /\b(?:menos|excepto|salvo|sin|pero no)\s+(?:el |la |lo de )?(?:infonavit|afore)\b/.test(combinedText.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      llmPatch.commercial_need = { ...(llmPatch.commercial_need || {}), service_medical: true, weeks: true, afore_infonavit: !excludes, unknown: false };
    }
    // 17-nov (#11819): "Las 2 primeras" a la pregunta de qué busca (servicio médico, semanas, AFORE/INFONAVIT).
    const ordinal = combinedText.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    if (askedNeed && /^(?:(?:si|pues|bueno|me interesan?)\s+)?(?:las|los|la|el|lo)?\s*(?:2|dos)\s+primer[ao]s?\b|^(?:(?:si|pues|bueno)\s+)?(?:la|el|lo)?\s*primer[oa]?\s+y\s+(?:la|el|lo)?\s*segund[oa]\b/.test(ordinal)) {
      llmPatch.commercial_need = { ...(llmPatch.commercial_need || {}), service_medical: true, weeks: true, unknown: false };
    }
    // La IA a veces toma frases como nombre ("Deje", "Claro que sí"): se descartan.
    if (llmPatch.nombre && !plausibleName(llmPatch.nombre)) { delete llmPatch.nombre; delete llmPatch.primer_nombre; }
    let documentPatch = {};
    const documentAttachments = batch.flatMap(m => m.attachments || []);
    trace("vision_gate", ({ conversation: conversationId, authorized: Boolean(base?.sales_cycle?.authorized), attachments: documentAttachments.length, expected: base?.operations?.onboarding_next || base?.operations?.onboarding_last_requested || null }));
    // Solo mientras falten datos del expediente y nunca en Cobranza: una foto ahí es el comprobante de
    // pago y su "Nombre del beneficiario" (la cuenta de MARTCOM) terminaba como nombre del cliente (21-oct).
    const paymentStage = ["payment_requested", "payment_issue", "payment_received", "payment_validated", "completed"].includes(String(base?.operations?.status || "")) || ["payment", "completed"].includes(String(base?.operations?.queue || ""));
    if (base?.sales_cycle?.authorized && batch.some(hasAttachments) && !paymentStage && !base?.operations?.documents_complete) {
      try {
        trace("vision_start", ({ conversation: conversationId, attachments: documentAttachments.length }));
        documentPatch = identityOnly(await this.ai.extractDocumentData(documentAttachments), base);
        trace("vision_result", ({ conversation: conversationId, keys: Object.keys(documentPatch || {}), ine_recibida: Boolean(documentPatch?.ine_recibida), curp_recibida: Boolean(documentPatch?.curp_recibida), nss_recibido: Boolean(documentPatch?.nss_recibido) }));
      } catch (error) { console.error("NEXT no pudo analizar documento:", error); }
    }

    // ── 6. Consolidar memoria ──
    let memory = mergeMemory(
      base, fastPatch, answerPatch, facts.patch, llmPatch, documentPatch, activityPatch,
      reliability.patch, judgment.patch, patience.patch, salesCyclePatch,
      { orchestration: { direct_request: judgment.question || orchestration.directRequest, direct_answer: judgment.directAnswer || orchestration.directAnswer } },
    );
    memory.intent = intent;
    memory.contradicciones = reliability.contradictions;
    // Ficha del cliente (9-nov): semanas, ley, edad, para quién, objeción, prisa y señales de compra.
    memory.profile = updateProfile(memory.profile, combinedText, {
      attachments: batch.filter(hasAttachments).length,
      curp: Boolean(memory.curp_valor && !base.curp_valor) || /\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/i.test(combinedText),
    });
    for (const message of batch) if (hasAttachments(message)) memory.documentos_recibidos = arrays(memory.documentos_recibidos, message.attachments.map(a => a?.file_type || a?.extension || "archivo"));
    await this.memories.set(conversationId, memory);

    // ── 7. Salidas tempranas: comprobante de pago, pausa por paciencia, handoff ──
    if (await this.registerPaymentProof(conversationId, batch, snapshot, combinedText)) {
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // 13-nov: "Deme un momento y le marco" y "si me permites, que sea personal, mejor con un contacto" (#11708,
    // #11719) recibían "Claro, aquí te espero": quieren hablar con alguien.
    const wantsToTalk = callRequest(combinedText, base.ultima_respuesta_agente) || /\b(?:le|les|te)\s+(?:marco|llamo)\b/.test(String(combinedText).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    // "Estoy buscando con recibo timbrados, gracias de cualquier manera" (21-nov, #12004) no es "estoy buscando mi CURP".
    if (patience.shouldPause && !wantsToTalk && !declinesOnboarding(combinedText)) {
      await this.record(conversationId, "conversation_patience_pause", { sensitive_state: patience.state || null, reply: patience.reply });
      await this.chatwoot.sendMessage(conversationId, clarifyNss(patience.reply));
      await this.memories.markProcessedMany(conversationId, messageIds);
      // Si después ya no regresa, el seguimiento normal lo retoma.
      this.followUps?.afterReply?.(conversationId, { customerAt: new Date(), reply: patience.reply });
      return;
    }
    const b2b = orchestration.shouldHandoffB2B || memory.intent?.id === "PROVEEDOR";
    const frustrated = Number(memory.experiencia?.frustration_score || 0) >= 2 || judgment.shouldHandoff;
    const specialized = specializedAdviceHandoff(combinedText, memory);
    const callOffer = acceptsCallOffer(combinedText, base.ultima_respuesta_agente);
    const wantsCall = Boolean(callOffer) || callRequest(combinedText, base.ultima_respuesta_agente);
    const wantsHuman = wantsCall || explicitHumanRequest(combinedText) || acceptsAdvisorOffer(combinedText, base.ultima_respuesta_agente);
    // "Ya tengo asesora, es Isela Galicia" / "Ya estoy pagando el plan 2" (casos reales 23 al 25-oct): no es venta.
    if (!wantsCall && !b2b && !memory.sales_cycle?.authorized) {
      const ownAdvisor = mentionsOwnAdvisor(combinedText);
      if (ownAdvisor) {
        await this.transfer(conversationId, conversation, `El cliente indica que ya lo atiende ${typeof ownAdvisor === "string" ? ownAdvisor : "un asesor de MARTCOM"}: pasarle la conversación.`, memory, { customerText: ownAdvisorReply(ownAdvisor) });
        await this.memories.markProcessedMany(conversationId, messageIds);
        return;
      }
      if (existingClient(combinedText)) {
        const reason = "El cliente indica que ya tiene el servicio con MARTCOM.";
        if (Number(this.config.operations?.customerServiceTeamId) > 0) await this.transferToCustomerService(conversationId, conversation, reason, memory, { kind: "existing_client" }, EXISTING_CLIENT_TEXT);
        else await this.transfer(conversationId, conversation, reason, memory, { customerText: EXISTING_CLIENT_TEXT });
        await this.memories.markProcessedMany(conversationId, messageIds);
        return;
      }
    }
    // Solo quiere revisar sus semanas (2-nov): pasa con Captura, que saca su constancia con la CURP o el NSS.
    // 17-nov (pedido de Dirección): "Quiero revisar mis semanas" ya no se pasa al equipo; Mia sigue la conversación.
    if (false && !wantsHuman && !b2b && !specialized && !memory.sales_cycle?.authorized && this.captureReview && orchestration.directRequest?.answerKey === "weeks_review"
      // Nunca en el primer mensaje: Mia ya debió platicar con el cliente (diagnóstico) antes de pasarlo.
      && Boolean(base.ultima_respuesta_agente)) {
      await this.transferToCapture(conversationId, conversation, combinedText, memory);
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    if (wantsHuman || b2b || frustrated || specialized) {
      if (b2b) await this.labels.mergeSafe(conversationId, ["proveedor", this.config.ai.validationLabel], [], conversation);
      const reason = callOffer ? `El cliente aceptó que un asesor le llame (último seguimiento${memory.sales_cycle?.authorized ? ": ayudarle a completar su expediente" : ""})${callOffer.time ? `. Horario: "${callOffer.time}"` : ""}: llamarle a su número de WhatsApp.`
        : wantsCall ? "El cliente pide que lo llamen por teléfono (este número no recibe llamadas): regresarle la llamada."
        : wantsHuman ? "El cliente solicitó atención humana."
        : b2b ? "Solicitud comercial de proveedor/asesor."
        : specialized?.reason || judgment.handoffReason || "El caso requiere intervención humana.";
      if (specialized && Number(this.config.operations?.customerServiceTeamId) > 0) {
        await this.transferToCustomerService(conversationId, conversation, reason, memory, specialized);
        await this.memories.markProcessedMany(conversationId, messageIds);
        return;
      }
      await this.transfer(conversationId, conversation, reason, memory, { customerText: callOffer ? callOfferReply(callOffer) : wantsCall ? callHandoffText(combinedText) : null, call: wantsCall });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }

    // ── 8. Venta autorizada: abrir/actualizar el expediente con los documentos recibidos ──
    if (memory.sales_cycle?.authorized && this.workflow) {
      // Documentos que mandó ANTES de aceptar (o "ya se la mandé"): se revisan ahora con la IA para
      // no volver a pedirlos (caso real 20-oct: Enedino mandó fotos y luego le pidieron la CURP).
      const justAuthorized = !base.sales_cycle?.authorized;
      const claimsSent = /\b(?:ya\s+)?(?:se\s+|te\s+|le\s+)?(?:l[oa]s?\s+)?(?:mande|mandé|envie|envié|pase|pasé|comparti|compartí|adjunte|adjunté)\b|\bya (?:esta|están?|estan) (?:arriba|enviad[oa]s?|mandad[oa]s?)\b|\b(?:tu|usted|ya)\s+(?:tienes|tiene)\s+(?:las\s+|mis\s+|los\s+)?(?:fotos|documentos|papeles|datos)\b/i.test(combinedText);
      if ((justAuthorized || claimsSent) && !memory.operations?.documents_complete) {
        const done = new Set((memory.analyzed_attachments || []).map(String));
        const batchIdsSet = new Set(messageIds.map(String));
        const earlier = messagesOf(conversation)
          .filter(m => isIncoming(m) && m?.private !== true && !batchIdsSet.has(String(m.id)) && (m.attachments || []).length)
          .flatMap(m => (m.attachments || []).map(a => ({ ...a, __message_id: m.id })))
          .filter(a => !done.has(String(a.id || a.data_url || "")))
          .slice(-3);
        if (earlier.length && this.ai?.extractDocumentData) {
          let found = {};
          try { found = identityOnly(await this.ai.extractDocumentData(earlier) || {}, memory); } catch (error) { console.error("NEXT no pudo analizar documentos previos:", error?.message || error); }
          const patch = { analyzed_attachments: arrays(memory.analyzed_attachments, earlier.map(a => String(a.id || a.data_url || ""))) };
          if (found.curp_valor && /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/i.test(String(found.curp_valor).replace(/\s+/g, ""))) Object.assign(patch, { curp_valor: String(found.curp_valor).replace(/\s+/g, "").toUpperCase(), curp_recibida: true });
          if (found.nss_valor && String(found.nss_valor).replace(/\D/g, "").length === 11) Object.assign(patch, { nss_valor: String(found.nss_valor).replace(/\D/g, ""), nss_recibido: true });
          if (found.ine_recibida === true) {
            patch.ine_recibida = true;
            const ine = earlier.map(({ __message_id, ...a }) => ({ ...a, file_name: `ine_${a.file_name || a.filename || a.name || "documento"}`, file_type: a.file_type || a.content_type || "image" }));
            conversation.messages = [...(conversation.messages || []), { id: `earlier-${Date.now()}`, created_at: Date.now() / 1000, attachments: ine }];
          }
          memory = { ...memory, ...patch };
          await this.memories.set(conversationId, memory);
          await this.record(conversationId, "earlier_documents_analyzed", { count: earlier.length, curp: Boolean(patch.curp_valor), nss: Boolean(patch.nss_valor), ine: Boolean(patch.ine_recibida), reason: justAuthorized ? "authorized" : "customer_says_sent" });
        }
      }
      const expectedDocument = memory.operations?.onboarding_next || memory.operations?.onboarding_last_requested || null;
      const incoming = batch.flatMap(m => (m.attachments || []).map(a => ({ ...a })));
      if (incoming.length && documentPatch?.ine_recibida === true) {
        for (const a of incoming) {
          a.file_name = `ine_${a.file_name||a.filename||a.name||"documento"}`;
          a.file_type = a.file_type || a.content_type || "image";
        }
        conversation.messages = [...(conversation.messages || []), { id: `incoming-${Date.now()}`, created_at: Date.now() / 1000, attachments: incoming }];
        await this.record(conversationId, "document_attachment_injected", { expected: expectedDocument, count: incoming.length, vision_ine: true });
      }
      const result = await ensureAuthorizedSale({ workflow: this.workflow, memories: this.memories, inspectorEvents: this.inspectorEvents, conversationId, conversation, memory });
      memory = this.memories.get(conversationId);
      await this.record(conversationId, "authorized_sale_workflow", { sale_id: result.sale?.sale_id, status: result.sale?.status, documents_complete: result.sale?.documents?.complete, missing: result.sale?.documents?.missing || [] });
      if (traceEnabled()) await this.record(conversationId, "document_sale_debug", {
        expected: expectedDocument,
        incoming_count: incoming.length,
        files: (result.sale?.documents?.files || []).map(x => ({ type: x?.type || null, message_id: x?.message_id || null, attachment_id: x?.attachment_id || null })),
        missing: result.sale?.documents?.missing || [],
      });
    }

    // ── 9. Planner: siguiente paso comercial u operativo ──
    const sales = analyzeSales(memory);
    let planner = planNext({ ...memory, ventas: sales });
    const directRequest = judgment.question || orchestration.directRequest;
    if (directRequest) planner = { ...planner, direct_answer_first: true, direct_request: directRequest.type, customer_question_priority: true };
    if (directRequest && ["curp", "nss"].includes(planner?.question_key)) planner = { ...planner, question_key: null, customer_question_priority: true };
    if (!memory.sales_cycle?.authorized && ["curp", "nss"].includes(planner?.question_key)) planner = { ...planner, action: "continuar_venta", question_key: null, specialized: true };
    if (["curp", "nss"].includes(planner?.question_key) && sensitiveSlotSuppressed(memory, planner.question_key)) planner = { action: "esperar_o_continuar_sin_dato_sensible", question_key: null, specialized: true };
    // 02-nov (export 29-oct al 2-nov): pedir nombre, edad y actividad uno por uno antes de recomendar costaba
    // 3-4 mensajes y muchos clientes se iban ("No" → "¿Cuál es tu nombre?" → silencio). Antes de que acepte, Mia
    // pregunta qué busca, recomienda y cierra; los datos salen de la CURP al iniciar el trámite.
    if (!memory.sales_cycle?.authorized && ["nombre", "edad", "actividad"].includes(planner?.question_key) && !planner?.interruptible) {
      planner = hasCommercialNeed(memory)
        ? { action: "recomendar_plan_y_proponer_iniciar", question_key: null, customer_question_priority: Boolean(planner.customer_question_priority), direct_answer_first: planner.direct_answer_first, direct_request: planner.direct_request }
        : { action: "preguntar_necesidad", question_key: "necesidad_principal", customer_question_priority: Boolean(planner.customer_question_priority), direct_answer_first: planner.direct_answer_first, direct_request: planner.direct_request };
    }
    if (memory.sales_cycle?.authorized) planner = { action: "expediente_onboarding", question_key: memory.operations?.onboarding_next || null, specialized: true, operations: memory.operations };
    memory.ventas = sales;
    // Celular del contacto para Chats de Mia (solo lo ven Supervisión y Admin; pedido 4-nov).
    const contactPhone = extractContactPhone(conversation);
    if (contactPhone && memory.contact_phone !== contactPhone) memory.contact_phone = contactPhone;
    memory.flujo = { fase: memory.sales_cycle?.authorized ? "operaciones" : "venta", siguiente_paso: planner.question_key };
    await this.memories.set(conversationId, memory);

    // ── 10. Elegir la respuesta: reglas deterministas en orden de prioridad, luego IA ──
    let decision;
    const replacedReasons = [];
    const onboardingDecision = buildOnboardingDecision(memory, combinedText);
    const openingDecision = progressiveOpeningDecision(memory, combinedText);
    const needDecision = needGuardDecision(memory, combinedText);
    const contextualExplanation = contextualPlanExplanation(base, combinedText);
    const compactRecommendation = compactPlanRecommendation(memory, combinedText);
    const priceObjection = priceObjectionDecision(memory, combinedText);
    // Con el trámite iniciado, una CURP es un documento del expediente, no una "revisión de caso".
    const directDecisionRaw = directAnswerDecision({ judgment, orchestration });
    // Con el trámite iniciado, "no tengo NSS" lo resuelve el expediente (onboarding), no la respuesta de venta.
    // 14-dic (#13165): con su pensión en trámite no se le ofrece afiliarse en los mensajes siguientes (le recomendaron el
    // Plan 1 justo después de decirle que no se afiliara). Se recuerda en memoria.
    if (directDecisionRaw?.__source === "direct:pension_in_process" && !memory.pension_in_process) memory = { ...memory, pension_in_process: { at: new Date().toISOString() } };
    const directDecision = memory.sales_cycle?.authorized && /^direct:(?:case_review|missing_docs|requirements|fees|nss_lookup|payment_method)/.test(directDecisionRaw?.__source || "") ? null : directDecisionRaw;
    const commitment = commitmentDecision(memory, combinedText);
    // El cliente pospone ("ahorita no tengo dinero", "yo le aviso") o solo agradece: despedirse y no insistir.
    // "No me interesa Infonavit" descarta una parte, no es despedida (caso real 19-oct).
    // Dijo que tiene crédito INFONAVIT activo: se le explica que el Plan 2 no aplica y se ofrece el Plan 1.
    const creditJustDetected = !memory.sales_cycle?.authorized && hasInfonavitCredit(memory) && !hasInfonavitCredit(base);
    // Ya con trámite iniciado en Plan 2: se avisa a Operaciones para que lo cambien (Supervisión → Cambiar plan).
    if (memory.sales_cycle?.authorized && hasInfonavitCredit(memory) && !hasInfonavitCredit(base)) {
      const salePlan = this.workflow?.store?.findByConversationId?.(conversationId)?.sale?.plan || base.sales_cycle?.selected_plan;
      if (salePlan === "plan_2") {
        try { await this.chatwoot.sendMessage(conversationId, "MÍA → OPERACIONES\nEl cliente dice que tiene un crédito INFONAVIT activo y su trámite va con el Plan 2, que no aplica en su caso. Revisen y cambien a Plan 1 si corresponde (Supervisión → Cambiar plan).", true); } catch {}
        await this.record(conversationId, "infonavit_credit_on_plan2", {});
      }
    }
    const creditDecision = creditJustDetected ? { reply: INFONAVIT_CREDIT_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" } : null;
    const featureRejection = featureRejectionDecision(memory, combinedText);
    let hardTurn = null;
    const teamOff = isTeamOff(new Date(), this.teamOffDays) ? { today: todayName(new Date()), next: nextTeamDay(new Date(), this.teamOffDays) } : null;
    let deferral = featureRejection ? null : deferralDecision(memory, combinedText, { resumedAfterHours, teamOff });
    // Mejora 1 (plan de diciembre, 2-dic): si las reglas no reconocen la frase, se usa la intención que clasificó la IA
    // ("ya chole", "orita ando en friega, al rato lo platico") cuando está segura. Ver aiIntentDeferral.
    const aiIntent = llmPatch?.intencion ? { intencion: llmPatch.intencion, intencion_confianza: llmPatch.intencion_confianza } : null;
    if (!deferral && !featureRejection) {
      deferral = aiIntentDeferral(memory, combinedText, aiIntent, { resumedAfterHours, teamOff });
      if (deferral) await this.record(conversationId, "ai_intent_used", { intent: deferral.ai_intent, confidence: aiIntent?.intencion_confianza ?? null, text: combinedText.slice(0, 200) });
    }
    // Notas de voz o archivos sin texto antes de iniciar el trámite: Mia no puede escucharlos
    // ni revisarlos, así que lo dice en vez de contestar algo sin relación.
    const mediaOnly = !combinedText && !memory.sales_cycle?.authorized && batch.some(hasAttachments)
      ? (batch.some(m => (m.attachments || []).some(a => /audio|voice|ogg|opus/i.test(String(a?.file_type || a?.content_type || a?.extension || "")))) ? "audio" : "file")
      : null;
    const mediaDecision = mediaOnly ? {
      reply: mediaOnly === "audio"
        ? (audioTooLong
          ? "Recibí tu nota de voz, pero es muy larga (más de 10 minutos) y no la pude escuchar completa. ¿Me puedes escribir o mandar un audio más corto con lo principal?"
          : "No pude escuchar bien tu nota de voz. ¿Me lo puedes escribir por mensaje o mandar otro audio?")
        // Con un plan ya platicado, mandar documentos es señal de compra: se guardan y se ofrece
        // iniciar; al aceptar se revisan (caso real 20-oct, Enedino).
        // Si acaba de posponer o de decir que no, no se le vuelve a ofrecer iniciar (casos reales 24 y 25-oct).
        : (["declined", "later", "no_money", "not_fit", "mistake"].includes(String(base.sales_cycle?.deferral || "")) && /escr[ií]beme|aqu[ií] estar[eé]|cuando quieras/i.test(String(base.ultima_respuesta_agente || ""))
          ? "Gracias, recibí tu archivo. Cuando quieras continuar con tu trámite, escríbeme por aquí y lo revisamos."
          // 1-dic (#12578): solo se ofrece iniciar si ya conoce el plan (se le explicó o lo eligió); si no, se retoma la
          // pregunta que tenía pendiente (p. ej. "¿hace cuánto dejaste de cotizar…?").
          : discussedPlan(memory) && ((memory.sales_cycle?.pitched_plans || []).length || memory.sales_cycle?.selected_plan || memory.sales_cycle?.last_plan)
          ? `Gracias, recibí tu archivo. Lo usaremos para tu expediente en cuanto iniciemos tu trámite. ¿Quieres que iniciemos tu trámite con el ${discussedPlan(memory) === "plan_2" ? "Plan 2" : "Plan 1"}?`
          : (() => {
            const pending = (String(base.ultima_respuesta_agente || "").match(/[^.!?¿]*¿[^?]+\?\s*$/) || [])[0]?.trim();
            return `Gracias, recibí tu archivo. Por ahora no puedo revisar archivos por aquí antes de iniciar tu trámite. ${pending ? `Para orientarte, ${pending.replace(/^(?:Para (?:saber qué opciones tienes|orientarte(?: mejor)?),\s*)+/i, "")}` : "¿Me cuentas por mensaje en qué te puedo ayudar?"}`;
          })()),
      question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
    } : null;
    const medicalNotNeeded = medicalNotNeededDecision(memory, combinedText);
    const onlyMedical = medicalNotNeeded ? null : onlyMedicalDecision(memory, combinedText);
    const coverageFollowUp = coverageAndRequirementsDecision(base, combinedText);
    const advisoryTurn = isAdvisoryTurn(combinedText);
    if (advisoryTurn) {
      planner = { ...planner, action: "asesoria_conversacional", question_key: null, specialized: true, advisory: true, customer_question_priority: true };
      await this.record(conversationId, "advisory_turn", { text: combinedText, commercial_need: memory.commercial_need || null });
    }
    const adOpening = adOpeningDecision(base, combinedText);
    // 04-nov: respuesta a "¿hace cuánto dejaste de cotizar y en qué año empezaste?" con su caso (Ley 73/97), plan y cierre.
    // Si además menciona un tema que tiene su propia respuesta (ISSSTE, revisar semanas, Modalidad 40…), manda esa.
    const caseCompatible = !directRequest || ["price", "pension_general", "pension_orientation", "pension_min_term", "rights_recovery", "min_weeks", "missing_weeks", "few_weeks_left", "lost_rights"].includes(directRequest.answerKey);
    const caseDiagnosis = mediaDecision || adOpening || !caseCompatible ? null : caseDiagnosisDecision(base, combinedText);
    // Respuestas del equipo con frases del cliente (Operations → Respuestas de Mia, 4-nov): texto exacto.
    // 11-nov (export 10 al 11-nov): la respuesta del equipo con la frase "pensión" salió 15 veces en un día, dos
    // veces seguidas a "¿cuánto queda la pensión?" y a un cliente que reclamaba su baja. Una frase corta (1 o 2
    // palabras) es solo una palabra clave: cede ante lo que ya entiende mejor el mensaje (pregunta directa, caso del
    // cliente, "no me interesa…", cliente que ya aceptó) y ninguna respuesta del equipo se manda dos veces al mismo chat.
    const teamRaw = mediaDecision || adOpening || containsCurp(combinedText) || containsNss(combinedText) ? null : this.teamAnswers?.match?.(combinedText);
    const teamWeak = teamRaw && String(teamRaw.matched_phrase || "").trim().split(/\s+/).length <= 2;
    // 13-nov: con frase corta solo responde a preguntas. "Servicio médico y pensión afore" (contestaba qué busca) y
    // "soy jubilado… mi pensión salió muy baja, justicia" (#11717) recibieron la respuesta de "pensión".
    const teamText = String(combinedText || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const asksQuestion = /[?¿]/.test(teamText) || /^(?:y\s+)?(?:como|cuanto|cuanta|que|cual|cuales|puedo|se puede|donde|cuando|me puede|me pueden|podria|podrian|quisiera saber|quiero saber|tienen|hay|es posible|necesito saber)\b/.test(teamText);
    const teamRepeated = teamRaw && (base.team_answers_sent || []).includes(teamRaw.id);
    // 12-nov: también cede cuando el cliente pospone, acepta con documentos después o acepta/pide una llamada
    // (la respuesta del equipo con la palabra "mañana" contestó "puedo mandarte la documentación mañana", #11649).
    const teamYields = teamWeak && Boolean(directRequest || featureRejection || deferral || caseDiagnosis || creditDecision || base.sales_cycle?.authorized
      || detectDeferral(combinedText) || affirmsWithDocuments(combinedText) || acceptsCallOffer(combinedText, base.ultima_respuesta_agente) || callRequest(combinedText, base.ultima_respuesta_agente)
      || !asksQuestion);
    const teamMatch = teamRaw && !teamRepeated && !teamYields ? teamRaw : null;
    if (teamRaw && !teamMatch) await this.record(conversationId, "team_answer_skipped", { id: teamRaw.id, phrase: teamRaw.matched_phrase, reason: teamRepeated ? "ya_enviada" : "hay_respuesta_mas_especifica" });
    const teamDecision = teamMatch ? { reply: teamMatch.answer, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", team_answer: teamMatch.id } : null;
    // Reactivación (5-nov): "sí" a una plantilla → recordatorio del plan con cierre, o el menú si no hay plan.
    // 29-dic (#13580): "Ok. ¿Cuál es el costo?" a la plantilla de reactivación recibió el menú; una pregunta directa se contesta.
    const reactivationReply = mediaDecision || adOpening || detectDirectRequest(combinedText) ? null : reactivationReplyDecision(base, combinedText);
    const noContactDecision = asksNoContact(combinedText) && !base.sales_cycle?.authorized ? { reply: "Entendido, ya no te enviaremos mensajes. Si más adelante quieres información sobre tu afiliación al IMSS, escríbenos por aquí y con gusto te ayudamos.", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" } : null;
    // 19-nov (#11839): alguien del equipo escribió desde Operaciones ("…gracias por recibir mi llamada, soy Adriana") y
    // a "👍👍" / "Gracias" Mia le pidió la CURP dos veces. Un agradecimiento a ese mensaje no necesita respuesta de Mia.
    const lastTeam = (base.team_messages || []).at(-1);
    // 19-nov (#12012): el equipo preguntó desde Operaciones "¿Si gustas te podemos realizar una llamada…?" y a "Sí,
    // ahorita que llegue a casa" Mia le pidió la CURP. Si el equipo hizo una pregunta o propuso una llamada, la
    // respuesta del cliente (sin pregunta nueva ni datos) es para el equipo.
    const teamLast = !mediaDecision && lastTeam && String(lastTeam.text || "").trim() === String(base.ultima_respuesta_agente || "").trim();
    // 28-dic (#13732, #13762): a "¿Sabe cuántas semanas tiene?" o "¿Te gustaría que avancemos hoy?" (mandados desde
    // Operaciones para que Mia siga) el cliente contestaba y Mia se quedaba callada. Solo si el equipo propuso una
    // llamada, la respuesta es para el equipo.
    const teamAsked = teamLast && /\b(?:llamada|llamar|llamarle|marcar|marcarle|marcamos|comunicamos|comunicara|horario)\b/i.test(String(lastTeam.text || ""));
    // 21-dic (#13521): "Buen día, sí, yo le aviso, gracias" o "lo voy a pensar" al mensaje del equipo no es solo
    // cortesía: Mia lo contesta como cliente que pospone (y queda programada la reactivación).
    // 29-dic (#13821): "sí" a "¿usted está cotizando por parte de su trabajo?" (pregunta del equipo) no es solo cortesía.
    const teamQuestion = teamLast && /[?¿]/.test(String(lastTeam.text || ""));
    const teamAck = teamLast && ((isCourtesy(combinedText) && !detectDeferral(combinedText) && !teamQuestion) || (teamAsked && !/[?¿]/.test(combinedText) && !/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b|\b\d{11}\b/i.test(combinedText)));
    // 1-dic (#11211): con prospectos también (la persona le llamó o le escribió en las últimas 24 h). Si el cliente le
    // dice que sí a iniciar o manda sus datos, Mia sí abre el expediente (caso Enedino, 20-oct).
    const prospectMoves = !base.sales_cycle?.authorized && (confirmsStart(combinedText, base) || affirmsWithDocuments(combinedText) || /\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b|\b\d{11}\b/i.test(combinedText)
      // 29-dic (#13779): un comprobante después del recordatorio de pago de una persona no es un prospecto avanzando;
      // un archivo solo cuenta si Mia ya venía platicando con el cliente.
      || (Boolean(mediaOnly) && Boolean(base.presentacion_realizada || base.sales_cycle?.recommended_plan)));
    if (personLast && (base.sales_cycle?.authorized || !prospectMoves)) {
      decision = protectDeterministicDecision({ reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" }, "person_answering");
      await this.record(conversationId, "person_answering_skip", { by: personLast.by, person_at: personLast.at, message_ids: messageIds.map(String) });
    }
    else if (teamAck) decision = protectDeterministicDecision({ reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" }, "team_message_ack");
    else if (mediaDecision) decision = protectDeterministicDecision(mediaDecision, `media_${mediaOnly}`);
    else if (noContactDecision) decision = protectDeterministicDecision(noContactDecision, "no_contact");
    else if (adOpening) decision = protectDeterministicDecision(adOpening, `ad_opening:${adOpening.ad_opening}`);
    else if (reactivationReply) decision = protectDeterministicDecision(reactivationReply, "reactivation_reply");
    else if (teamDecision) {
      decision = protectDeterministicDecision(teamDecision, `team_answer:${teamMatch.id}`);
      memory = { ...memory, team_answers_sent: [...new Set([...(memory.team_answers_sent || []), teamMatch.id])].slice(-20) };
    }
    else if (creditDecision) decision = protectDeterministicDecision(creditDecision, "infonavit_credit");
    else if (featureRejection) {
      decision = protectDeterministicDecision(featureRejection, "feature_rejection");
      // El plan que quedó tras descartar INFONAVIT/AFORE manda en los siguientes mensajes (5-nov: el respaldo
      // volvió a ofrecer el Plan 2 a quien acababa de decir "no me interesa infonavit").
      if (featureRejection.plan) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), last_plan: featureRejection.plan, recommended_plan: featureRejection.plan }, commercial_need: { ...(memory.commercial_need || {}), afore_infonavit: featureRejection.plan === "plan_2" } };
    }
    else if (deferral) decision = protectDeterministicDecision(deferral, `customer_${deferral.deferral === "closing" ? "closing" : "deferral"}`);
    else if (caseDiagnosis) decision = protectDeterministicDecision(caseDiagnosis, `case_diagnosis:${caseDiagnosis.case_diagnosis}`);
    else if (priceObjection) decision = protectDeterministicDecision(priceObjection, "price_objection");
    else if (medicalNotNeeded) decision = protectDeterministicDecision(medicalNotNeeded, "medical_not_needed");
    else if (onlyMedical) {
      decision = protectDeterministicDecision(onlyMedical, "only_medical");
      const cycle = memory.sales_cycle || {};
      memory = { ...memory, commercial_need: { ...(memory.commercial_need || {}), service_medical: true, afore_infonavit: false }, sales_cycle: { ...cycle, recommended_plan: "plan_1", last_plan: "plan_1", selected_plan: cycle.selected_plan === "plan_2" ? null : cycle.selected_plan || null } };
    }
    else if (memory.sales_cycle?.authorized && onboardingDecision?.priority) decision = protectDeterministicDecision(onboardingDecision, "onboarding");
    else if (directDecision) decision = directDecision;
    else if (contextualExplanation) decision = protectDeterministicDecision(contextualExplanation, "contextual_plan_explanation");
    else if (coverageFollowUp) decision = protectDeterministicDecision(coverageFollowUp, "coverage_and_requirements");
    else if (commitment) decision = protectDeterministicDecision(commitment, `commitment:${commitment.commitment}`);
    else if (memory.sales_cycle?.authorized && onboardingDecision) decision = protectDeterministicDecision(onboardingDecision, "onboarding");
    else if (openingDecision && !advisoryTurn) decision = protectDeterministicDecision(openingDecision, "progressive_opening");
    else if (memory.pension_in_process && !memory.sales_cycle?.authorized && ((needDecision && !advisoryTurn) || (compactRecommendation && !advisoryTurn) || openingDecision)) {
      decision = protectDeterministicDecision({ reply: PENSION_PENDING_REMINDER, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" }, "pension_in_process_reminder");
    }
    else if (needDecision && !advisoryTurn) {
      decision = protectDeterministicDecision(needDecision, needDecision.plans_overview ? "need_plans_overview" : "need_discovery");
      if (!needDecision.plans_overview) memory = { ...memory, need_discovery_asks: (memory.need_discovery_asks || 0) + 1 };
      else memory = { ...memory, plans_overview_sent: true };
    }
    else if (compactRecommendation && !advisoryTurn) decision = protectDeterministicDecision(compactRecommendation, "compact_plan_recommendation");
    else {
      // Modelo avanzado (9-nov) solo para los mensajes difíciles; sin OPENAI_MODEL_STRONG todo va con el normal.
      hardTurn = this.ai?.strongModel?.() ? hardTurnReason({ text: combinedText, memory: base, frustrated: Boolean(patience?.state) }) : null;
      const generated = await this.safeAi(conversationId, "decision", () => this.ai.generateDecision(conversation, currentLabels, memory, planner, combinedText, { strong: Boolean(hardTurn) }), null);
      decision = generated ? { ...generated, __source: "llm" } : { ...fallbackDecision(memory, planner, combinedText), __source: "fallback_ai_error" };
      if (!generated) replacedReasons.push("fallo_ia");
    }
    // Para el Inspector: qué escribió la IA y por qué se cambió (antes solo se veía el respaldo).
    const aiDraft = decision?.__source === "llm" ? String(decision.reply || "") : null;
    // "Veo que…" está prohibido, pero tirar toda la respuesta por eso dejaba al cliente con
    // "¿Me compartes tu nombre completo?" (12 chats del 19-20 oct). Se quita la frase y se conserva lo demás.
    if (["llm"].includes(decision?.__source)) decision = { ...decision, reply: fitLength(scrubOpeners(decision.reply), this.config.ai.maxReplyChars || 850) };

    // ── 11. Guardas sobre respuestas de IA (las deterministas no se tocan) ──
    // Firmas reales: answered(memory, key), checkReply(reply, {memory, questionKey, maxChars}),
    // disclosureViolations(reply, {memory, combinedText}), enforcePreAuthorizationDecision(decision,
    // {memory, planner, combinedText, fallbackDecision}). Llamarlas con otros argumentos hacía que
    // toda respuesta de la IA se reemplazara por la pregunta de respaldo.
    const fallback = () => ({ ...fallbackDecision(memory, planner, combinedText), __source: "fallback" });
    const quality = reply => checkReply(reply, { memory, questionKey: decision?.question_key, maxChars: this.config.ai.maxReplyChars, customerText: combinedText });

    const applyCommercialGuards = () => {
      if (isDeterministicDecision(decision)) return;
      const before = decision?.reply;
      decision = enforcePreAuthorizationDecision(decision, { memory, planner, combinedText, fallbackDecision });
      if (decision?.reply !== before) replacedReasons.push("pidio_curp_nss_antes_de_autorizar");
      const beforeNeed = decision?.reply;
      decision = suppressRecommendationWithoutNeed(decision, memory, combinedText);
      if (decision?.reply !== beforeNeed) replacedReasons.push("recomendo_plan_sin_necesidad");
    };
    const applyDisclosureGuard = () => {
      if (isDeterministicDecision(decision)) return [];
      const reasons = disclosureViolations(decision?.reply, { memory, combinedText });
      if (reasons.length && openingDecision && !directDecision && !commitment) { decision = protectDeterministicDecision(openingDecision, "progressive_opening"); replacedReasons.push(...reasons); }
      return reasons;
    };
    if (memory.sales_cycle?.authorized && decision) {
      decision.handoff = false;
      if (onboardingDecision && !directRequest && !commitment) decision.question_key = onboardingDecision.question_key;
    }
    if (directRequest && ["curp", "nss"].includes(decision?.question_key)) decision.question_key = null;
    // Si la IA pregunta algo que el cliente ya respondió, usar la siguiente pregunta pendiente.
    if (!isDeterministicDecision(decision) && decision?.question_key && answered(memory, decision.question_key) && !memory.sales_cycle?.authorized) {
      // La IA respondió pero terminó repitiendo una pregunta ya contestada: se conserva la
      // respuesta y se quita solo esa pregunta final, en lugar de tirar todo al respaldo.
      const trimmed = dropTrailingQuestion(decision.reply);
      if (trimmed.length < 25) replacedReasons.push(`pregunta_ya_contestada:${decision.question_key}`);
      decision = trimmed.length >= 25 ? { ...decision, reply: trimmed, question_key: null } : fallback();
    }
    applyCommercialGuards();
    let disclosureReasons = applyDisclosureGuard();
    let qualityCheck = quality(decision?.reply);
    if (!qualityCheck.ok && !isDeterministicDecision(decision)) {
      replacedReasons.push(...qualityCheck.reasons);
      try { decision = { ...(await this.ai.repairDecision(conversation, memory, planner, combinedText, decision, qualityCheck.reasons) || {}), __source: "llm_repair" }; decision.reply = scrubOpeners(decision.reply); }
      catch { decision = fallback(); }
      qualityCheck = quality(decision?.reply);
    }
    if (!qualityCheck.ok && !isDeterministicDecision(decision) && memory.sales_cycle?.authorized && onboardingDecision) decision = protectDeterministicDecision(onboardingDecision, "onboarding");
    else if (!qualityCheck.ok && !isDeterministicDecision(decision)) { replacedReasons.push("reparacion_fallida"); decision = fallback(); }
    applyCommercialGuards();
    disclosureReasons = applyDisclosureGuard();
    // Con crédito INFONAVIT activo, cualquier respuesta que ofrezca el Plan 2 (IA o regla) se cambia por la explicación.
    if (hasInfonavitCredit(memory) && !memory.sales_cycle?.authorized && /\bplan\s*2\b/i.test(String(decision?.reply || "")) && !/no aplica/i.test(String(decision?.reply || ""))) {
      if (decision?.__source === "llm" || decision?.__source === "llm_repair") replacedReasons.push("ofrecia_plan2_con_credito_infonavit");
      // 12-nov (#11630): el mismo párrafo salió tres veces seguidas; la segunda vez se cierra con el Plan 1.
      const said = String(base.ultima_respuesta_agente || "").trim() === INFONAVIT_CREDIT_PLAN2_TEXT;
      decision = protectDeterministicDecision({ reply: said ? INFONAVIT_CREDIT_SHORT_TEXT : INFONAVIT_CREDIT_PLAN2_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "" }, "infonavit_credit");
    }
    const decisionSource = decision?.__source || "unknown";
    // Cliente listo para comprar (9-nov): aviso inmediato a Captura, sin esperar las 2 h del aviso de "se enfría".
    const hotReason = hotLeadReason({ memory, text: combinedText, answerKey: directRequest?.answerKey || null });
    if (hotReason && this.onHotLead) {
      try { await this.onHotLead({ conversation_id: conversationId, memory, text: combinedText, reason: hotReason }); memory = { ...memory, hot_lead_alert: { at: new Date().toISOString(), reason: hotReason } }; }
      catch (error) { console.error("NEXT aviso de cliente listo:", error?.message || error); }
    }
    // Dos objeciones seguidas (precio, confianza, "lo pienso"…): se ofrece la llamada en ese momento, una vez
    // (9-nov, punto 4; antes solo en el seguimiento de 20 h).
    const objection = /^(?:price_objection|direct:(?:trust|legitimacy|other_price|drop_guarantee|not_free)|customer_deferral)$/.test(decisionSource) && !deferral?.schedule_offer && !deferral?.weekend_offer && deferral?.deferral !== "start_later";
    const objectionStreak = objection ? (Number(memory.objection_streak) || 0) + 1 : 0;
    memory = { ...memory, objection_streak: objectionStreak };
    if (objection && objectionStreak >= 2 && !memory.early_call_offer_at && !memory.sales_cycle?.authorized && String(decision?.reply || "").trim()) {
      decision = { ...decision, reply: withCallOffer(decision.reply) };
      memory = { ...memory, early_call_offer_at: new Date().toISOString() };
      await this.record(conversationId, "early_call_offer", { decision_source: decisionSource });
    }
    // Ficha del cliente (9-nov): al explicar el plan, una frase con lo que nos contó, antes de la pregunta de cierre.
    const touch = decisionSource === "contextual_plan_explanation" ? personalTouch(memory.profile) : null;
    if (touch && /¿[^¿]*\?\s*$/.test(String(decision?.reply || "")) && !String(decision.reply).includes(touch)) {
      decision = { ...decision, reply: String(decision.reply).replace(/\s*(¿[^¿]*\?)\s*$/, ` ${touch} $1`) };
    }
    // Pruebas A/B (4-nov): versión A/B del mensaje o texto ganador.
    // 9-nov: también objeciones, dudas frecuentes y "lo pospone" (por tipo: customer_deferral:later, :no_money).
    const expPlan = memory.sales_cycle?.selected_plan || memory.sales_cycle?.last_plan || memory.sales_cycle?.recommended_plan || null;
    const experimentVars = { nombre: memory.primer_nombre || memory.nombre || "", plan: expPlan === "plan_2" ? "Plan 2" : expPlan === "plan_1" ? "Plan 1" : null };
    let experimentSlot = decisionSource;
    let experimentHit = this.experiments?.apply?.(decisionSource, conversationId, decision?.reply, experimentVars);
    if (!experimentHit && deferral?.deferral) { experimentSlot = `${decisionSource}:${deferral.deferral}`; experimentHit = this.experiments?.apply?.(experimentSlot, conversationId, decision?.reply, experimentVars); }
    if (experimentHit) {
      decision = { ...decision, reply: experimentHit.text };
      if (experimentHit.experiment) memory = { ...memory, experiments: { ...(memory.experiments || {}), [experimentHit.experiment]: memory.experiments?.[experimentHit.experiment] || { variant: experimentHit.variant, at: new Date().toISOString(), slot: experimentSlot } } };
    }
    const decisionState = { payment_extension_request: Boolean(decision?.payment_extension_request), onboarding_declined: Boolean(decision?.onboarding_declined), plan_change_request: decision?.plan_change_request || null, nss_resolution: decision?.nss_resolution || null, onboarding_requirement: decision?.onboarding_requirement || onboardingDecision?.onboarding_requirement || null };
    const modelTier = decision?.__tier || null;
    decision = stripDecisionMetadata(decision || {});
    decision.reply = String(decision.reply || "").trim().slice(0, this.config.ai.maxReplyChars || 850);
    // Mia no pone etiquetas que la callan (no_quiere_el_servicio, rechazado…): caso real 21-oct, la IA
    // la puso y el cliente siguió preguntando sin recibir respuesta. Esas las pone el equipo.
    decision.add_labels = Array.isArray(decision.add_labels) ? decision.add_labels.filter(label => allowedLabels.has(label) && !["cliente", "venta", "cerrado", "no_contesta"].includes(label) && !stopLabels.has(label)) : [];
    decision.remove_labels = Array.isArray(decision.remove_labels) ? decision.remove_labels.filter(label => allowedLabels.has(label) && !protectedLabels.has(label)) : [];
    if (decision.add_labels.length || decision.remove_labels.length) currentLabels = await this.labels.mergeSafe(conversationId, decision.add_labels, decision.remove_labels, conversation);

    if (decision.handoff && !memory.sales_cycle?.authorized) {
      await this.transfer(conversationId, conversation, decision.handoff_reason || "El caso requiere intervención humana.", memory);
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // Una respuesta vacía significa "no repetir la misma pregunta": no se envía nada.
    if (!decision.reply) {
      await this.record(conversationId, "empty_reply_skipped", { customer_text: combinedText.slice(0, 600), question_key: decision.question_key || null, decision_source: decisionSource });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }

    // La IA a veces contesta sin siguiente paso ("Anotado que eres transportista/chofer."): el cliente
    // no sabe qué sigue y la plática se muere (casos 17-oct). Se agrega el siguiente paso.
    // Nunca después de una despedida: "…cuando decidas, escríbeme y retomamos el trámite. ¿Tienes
    // alguna duda sobre el Plan 1…?" (casos reales 19 y 20-oct).
    const closingLike = /escr[ií]beme|escr[ií]bame|quedo pendiente|cuando quiera retomar|que tenga (?:un )?(?:buen|excelente|bonito|lindo) d[ií]a|quedo al pendiente|aqu[ií] te espero|aqu[ií] estar[eé]|aqu[ií] quedo|cuando (?:lo tengas|puedas|regreses|est[eé]s list|quieras|decidas|gustes|tengas)|te aviso por aqu[ií]|que tengas (?:un )?(?:buen|excelente|bonito|lindo) d[ií]a|que est[eé]s bien|retom(?:amos|arlo|emos)|t[oó]mate (?:el|tu) tiempo|gracias por (?:tu tiempo|su tiempo|avisar|contarme)|que tenga (?:un )?excelente d[ií]a/i;
    const customerClosing = Boolean(detectDeferral(combinedText)) || detectClosing(combinedText, { lastReply: memory.ultima_respuesta_agente || "" })
      || Boolean(["declined", "later", "closing"].includes(deferral?.deferral))
      || (["rechaza", "pospone", "se_despide"].includes(String(aiIntent?.intencion || "")) && Number(aiIntent?.intencion_confianza) >= 0.7 && !/[?¿]/.test(combinedText));
    // Mejora 2 (plan de diciembre, 2-dic): filtro a lo que escribe la IA (estados del trámite que no son ciertos, y la
    // pregunta de cierre cuando el cliente ya dijo que no o se despidió).
    if (["llm", "llm_repair"].includes(decisionSource) && decision?.reply) {
      const guarded = guardAiReply(decision.reply, { memory, customerClosed: customerClosing });
      if (guarded.removed.length) {
        await this.record(conversationId, "ai_reply_guarded", { removed: guarded.removed, before: decision.reply });
        decision = { ...decision, reply: guarded.reply || String(contextualNextStep(memory) || "").replace(/^Gracias\.\s*/, "") || decision.reply };
      }
    }
    const openEnded = ["llm", "llm_repair"].includes(decisionSource) || /^direct:(services|price|location|registered_salary|requirements|process_time|payment_frequency|not_free|identity|website|are_you_imss)$/.test(decisionSource);
    if (openEnded && !customerClosing && !memory.sales_cycle?.authorized && !/[?¿]/.test(decision.reply) && !closingLike.test(decision.reply)) {
      const next = String(contextualNextStep(memory) || "").replace(/^Gracias\.\s*/, "");
      if (next && !decision.reply.includes(next) && (decision.reply.length + next.length + 1) <= (this.config.ai.maxReplyChars || 850)) {
        decision.reply = `${decision.reply} ${next}`;
        await this.record(conversationId, "next_step_appended", { next });
      }
    }
    // Nunca la misma respuesta fija dos veces seguidas (Modalidad 40 repetida a Martín, 17-19 oct):
    // la segunda vez se ofrece un asesor.
    const CONSULTATIVE = /^direct:(modality_40|modality|pension_general|pension_orientation|pension_min_term|salary_pension|legitimacy|trust|operational_model|already_pensioned|disability)$/;
    // 7-dic (#12749, #12864, #12875): la misma respuesta fija salía 3 y 4 veces con otros mensajes en medio
    // ("¿cuántas semanas tengo?" → "¿hace cuánto dejaste de cotizar?"). Cuenta como repetida si ya salió en los
    // últimos mensajes de Mia, no solo en el último.
    const replyTrim = decision.reply.trim();
    // 8-dic (#12946): la respuesta fija de pensión salió dos veces porque la segunda terminaba con otra pregunta de
    // cierre (se cambia más abajo): se compara también el inicio de la respuesta, no solo el texto completo.
    const stem = value => String(value || "").trim().slice(0, 160);
    const sentRecently = String(decisionSource || "").startsWith("direct:") && replyTrim.length > 40 && messagesOf(conversation)
      .filter(m => (m?.message_type === 1 || m?.message_type === "outgoing") && m?.private !== true && String(m?.content || "").trim())
      .slice(-8).some(m => String(m.content).trim().endsWith(replyTrim) || (replyTrim.length >= 160 && String(m.content).trim().includes(stem(replyTrim))));
    if (decisionSource === "direct:weeks_review" && (sentRecently || replyTrim === String(memory.ultima_respuesta_agente || "").trim())) {
      // Ya se le preguntó hace cuánto dejó de cotizar y vuelve a pedir sus semanas: se le dice cómo consultarlas.
      decision.reply = directAnswerText({ answerKey: "check_weeks" });
      await this.record(conversationId, "repeated_answer_replaced", { source: decisionSource, to: "direct:check_weeks" });
    }
    const repeatsLast = decision.reply.trim() === String(memory.ultima_respuesta_agente || "").trim() || (sentRecently && decision.reply.trim() === replyTrim);
    if (CONSULTATIVE.test(decisionSource) && repeatsLast) {
      decision.reply = "Para revisar bien tu caso y resolver lo que me comentas, lo mejor es que lo vea un asesor. ¿Quieres que te comunique con uno?";
      await this.record(conversationId, "repeated_answer_replaced", { source: decisionSource });
    } else if (repeatsLast && /^(?:direct:|need_discovery$|progressive_opening$|compact_plan_recommendation$|contextual_plan_explanation$|coverage_and_requirements$)/.test(decisionSource)) {
      // Cualquier otra respuesta fija idéntica a la anterior (cirugía 3 veces a Julio, pregunta de necesidad
      // repetida a Silvia; casos reales 23 y 25-oct): la redacta la IA con el contexto del cliente.
      const regenerated = await this.safeAi(conversationId, "decision_repeat", () => this.ai.generateDecision(conversation, currentLabels, memory, { ...planner, avoid_repeating: decision.reply }, combinedText, { strong: true }), null);
      const candidate = regenerated?.reply ? fitLength(scrubOpeners(regenerated.reply), this.config.ai.maxReplyChars || 850) : "";
      if (candidate && candidate.trim() !== decision.reply.trim() && quality(candidate).ok && !(hasInfonavitCredit(memory) && /\bplan\s*2\b/i.test(candidate))) {
        decision.reply = candidate;
        decision.question_key = regenerated.question_key || null;
        await this.record(conversationId, "repeated_answer_regenerated", { source: decisionSource });
      } else if (/\b(?:gracias|agradezco|buena tarde|buen dia|buenas noches|saludos)\b/i.test(combinedText.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) {
        // "Gracias, pero si no hay oficina… les agradezco, buena tarde" (caso real 26-oct): se despide.
        decision.reply = "Con gusto. Quedo al pendiente; cuando quieras continuar, escríbeme por aquí.";
        decision.question_key = null;
        await this.record(conversationId, "repeated_answer_closing", { source: decisionSource });
      }
    }
    // La misma duda de la empresa o de la modalidad por segunda vez (caso real 27-oct: Leonardo recibió 4 veces la
    // respuesta de la empresa): ya no se repite la respuesta fija; se ofrece un asesor que lo explique a fondo.
    {
      const key = { "direct:same_company": "same_company", "direct:modality": "modality", "direct:payment_method": "payment_method" }[decisionSource];
      if (key && Number(memory.direct_answer_counts?.[key] || 0) >= 1 && !/te comunique con (?:uno|un asesor)/.test(String(memory.ultima_respuesta_agente || ""))) {
        decision.reply = key === "same_company"
          ? "Entiendo que para ti es muy importante la estabilidad con la misma empresa. Para darte el detalle de la empresa con la que quedarías registrado y resolver esa duda a fondo, lo mejor es que te lo explique un asesor. ¿Quieres que te comunique con un asesor?"
          : key === "payment_method"
          // "Datos de la cuenta, nombre del responsable" repetido (caso real 28-oct, 2 horas sin avanzar).
          ? "Entiendo que quieres dejarlo listo de una vez. Para que alguien de nuestro equipo te atienda directamente, te dé sus datos y te explique el pago, ¿quieres que te comunique con un asesor?"
          : "Para explicarte a detalle cómo queda tu alta frente a las modalidades del IMSS, lo mejor es que lo revise contigo un asesor. ¿Quieres que te comunique con un asesor?";
        decision.question_key = null;
        await this.record(conversationId, "repeated_topic_to_advisor", { topic: key });
      }
    }

    // ── 12. Presentarse, deduplicar y enviar ──
    // Mia se presenta en su primera respuesta de la conversación, venga de la IA o de una regla.
    const publicName = this.config.ai.publicName || "Mia de MARTCOM";
    const firstReply = !memory.presentacion_realizada && !memory.ultima_respuesta_agente;
    if (firstReply && !decision.reply.toLowerCase().includes(publicName.toLowerCase())) decision.reply = `¡Hola! Soy ${publicName}. ${decision.reply}`;
    // La IA a veces abre con "Mia de MARTCOM. …" o "Soy Mia de MARTCOM. …" sin saludo: completar la presentación.
    if (firstReply && decision.reply.toLowerCase().startsWith(publicName.toLowerCase())) decision.reply = `¡Hola! Soy ${decision.reply}`;
    if (firstReply) decision.reply = decision.reply.replace(/^(?:hola[,!.]?\s*)?soy\s+mia de martcom[.,:;]?\s*/i, `¡Hola! Soy ${publicName}. `)
      // "Soy Mia de MARTCOM: buenos días." → no repetir el saludo en minúscula tras la presentación.
      .replace(/^(¡Hola! Soy [^.]+\.\s*)(?:buen(?:os|as)?\s+(?:d[ií]as|tardes|noches)[.!,]?\s*)/i, "$1")
      .replace(/^(¡Hola! Soy [^.]+\.\s*)([a-záéíóúñ])/, (_m, intro, ch) => intro + ch.toUpperCase());
    // Chat retomado al abrir: agradecer la espera justo después de la presentación (si la hay).
    if (resumedAfterHours) {
      const intro = decision.reply.match(/^(¡Hola!\s*Soy [^.]+\.\s*)/);
      decision.reply = intro ? `${intro[1]}Gracias por tu paciencia. ${decision.reply.slice(intro[1].length)}` : `Gracias por tu paciencia. ${decision.reply}`;
    }

    // Final dedupe barrier: Chatwoot can deliver the same customer turn through
    // message_created and conversation_updated (or even to overlapping app instances).
    // Before sending, consult the authoritative Chatwoot history and suppress an
    // identical recent outgoing reply. This is intentionally at the last possible
    // point so every decision path is protected, not only the opening greeting.
    let duplicateReply = false;
    let humanAnswered = false;
    let alreadyAnswered = false;
    let supersededBy = [];
    let staleBatch = false;
    try {
      const fresh = await this.chatwoot.getMessages(conversationId);
      const recent = Array.isArray(fresh?.payload) ? fresh.payload : Array.isArray(fresh) ? fresh : messagesOf(fresh);
      // Si el cliente escribió de nuevo mientras Mia preparaba esta respuesta, no se envía:
      // se vuelve a atender todo junto (antes salían dos respuestas seguidas, una ya vieja).
      const batchIds = new Set(messageIds.map(String));
      const newestBatchId = Math.max(0, ...messageIds.map(Number).filter(Number.isFinite));
      supersededBy = this.requeue ? recent.filter(message => isIncoming(message) && message?.private !== true && isContact(message)
        && !batchIds.has(String(message.id)) && Number(message.id) > newestBatchId && !this.memories.hasProcessed(conversationId, message.id)).map(m => String(m.id)) : [];
      // Una persona del equipo contestó después del mensaje del cliente: Mia no se mete
      // (caso real 19-oct: José Lara escribió y en el mismo minuto salió "¡Hola! Soy Mia…").
      const batchAt = Math.max(0, ...recent.filter(m => batchIds.has(String(m.id))).map(m => Number(m.created_at || 0)));
      const sinceIso = batchAt ? new Date(batchAt * 1000).toISOString() : null;
      // 30-nov (#12426): "Márqueme porfis" (27-nov, se lo decía a una persona) se contestó el 30-nov al retomar la cola.
      // Un mensaje de hace más de 23 h ya está fuera de la ventana de WhatsApp y de la plática: no se contesta.
      // (Fechas de hace más de 60 días no son de un chat real en curso: son datos de prueba o importados.)
      const batchAge = Date.now() / 1000 - batchAt;
      staleBatch = Boolean(batchAt) && !(snapshot?.forceIds || []).length && batchAge > 23 * 3600 && batchAge < 60 * 24 * 3600;
      humanAnswered = Boolean(sinceIso) && humanRepliedSince({ messages: recent }, sinceIso, this.config.chatwoot.agentId, [], this.selfSenders);
      // Otro turno de Mia ya contestó estos mensajes (caso real 21-oct: dos respuestas seguidas al mismo
      // mensaje, la segunda a algo de hacía una hora). Se compara con la última respuesta guardada.
      const fresh2 = this.memories.get(conversationId) || {};
      const lastSaved = String(fresh2.ultima_respuesta_agente || "").replace(/\s+/g, " ").trim();
      const followSent = new Set((fresh2.followups_sent || []).map(t => String(t).replace(/\s+/g, " ").trim()));
      const forcedTurn = (snapshot?.forceIds || []).length > 0;
      alreadyAnswered = !forcedTurn && Boolean(batchAt) && Boolean(lastSaved) && !followSent.has(lastSaved) && recent.some(m => (m?.message_type === "outgoing" || m?.message_type === 1) && m?.private !== true
        && Number(m?.created_at || 0) > batchAt && String(m?.content || "").replace(/\s+/g, " ").trim() === lastSaved);
      const normalizedReply = String(decision.reply || "").replace(/\s+/g, " ").trim();
      duplicateReply = recent.slice(-12).some(message => {
        const outgoing = message?.message_type === "outgoing" || message?.message_type === 1;
        const same = String(message?.content || "").replace(/\s+/g, " ").trim() === normalizedReply;
        const created = Number(message?.created_at || 0);
        const recentEnough = !created || Math.abs(Date.now() / 1000 - created) <= 90;
        return outgoing && message?.private !== true && same && recentEnough;
      });
    } catch (error) {
      console.error(`NEXT no pudo verificar deduplicación de respuesta en conversación ${conversationId}:`, error?.message || error);
    }
    this.supersedes ||= new Map();
    if (supersededBy.length && !duplicateReply && (this.supersedes.get(conversationId) || 0) < 3) {
      this.supersedes.set(conversationId, (this.supersedes.get(conversationId) || 0) + 1);
      await this.record(conversationId, "reply_superseded", { reply: decision.reply, message_ids: messageIds.map(String), newer_ids: supersededBy });
      this.turnLock?.release?.(conversationId, messageIds.map(String));
      this.requeue(conversationId, messageIds.map(String));
      return;
    }
    if (staleBatch) {
      await this.record(conversationId, "stale_batch_skipped", { reply: decision.reply, message_ids: messageIds.map(String) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    if (alreadyAnswered && !humanAnswered) {
      await this.record(conversationId, "already_answered_skip", { reply: decision.reply, message_ids: messageIds.map(String) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    if (humanAnswered) {
      await this.record(conversationId, "human_replied_skip", { reply: decision.reply, message_ids: messageIds.map(String) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    if (duplicateReply) {
      await this.record(conversationId, "duplicate_reply_suppressed", { reply: decision.reply, message_ids: messageIds.map(String) });
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    this.supersedes?.delete(conversationId);
    // Fuera de la ventana de 24 h de WhatsApp el texto libre no llega ("Error al enviar"): pasaba al
    // retomar el lunes chats del sábado en la noche. Se manda la plantilla de seguimiento, una vez.
    if (conversation?.can_reply === false) {
      const already = Date.now() - Date.parse(memory.reengage_template_at || 0) < 24 * 60 * 60 * 1000;
      let result = { sent: false, reason: already ? "already_sent" : "no_templates" };
      if (!already && this.templates?.enabled?.("followUp24h")) result = await this.templates.send(conversationId, "followUp24h");
      await this.record(conversationId, "reply_outside_window", { reply: decision.reply, template: result });
      this.followUps?.cancel?.(conversationId);
      if (result.sent) memory = { ...memory, reengage_template_at: new Date().toISOString(), ultima_respuesta_agente: TEMPLATE_TEXTS.followUp24h };
      await this.memories.set(conversationId, memory);
      await this.memories.markProcessedMany(conversationId, messageIds);
      return;
    }
    // Aceptó con fecha ("en unos 10 días", "la segunda quincena"; 5-nov): se le confirma que el alta se
    // programa y que hoy no paga, y Captura recibe la fecha en una nota privada.
    const scheduledNow = memory.sales_cycle?.authorized && memory.sales_cycle?.scheduled_start && !base.sales_cycle?.scheduled_start ? memory.sales_cycle.scheduled_start : null;
    if (scheduledNow && decision.reply) decision.reply = `${scheduledStartIntro(scheduledNow)} ${String(decision.reply).replace(/^(?:¡?perfecto[.!,]*\s*)/i, "")}`.trim();
    // Aceptó en un día sin equipo (9-nov, punto 5): que sepa cuándo arranca y mande hoy sus documentos.
    else if (memory.sales_cycle?.authorized && !base.sales_cycle?.authorized && decision.reply && isTeamOff(new Date(), this.teamOffDays)) {
      decision.reply = `${String(decision.reply).trim()} Hoy es ${todayName(new Date())} y el equipo arranca ${nextTeamDay(new Date(), this.teamOffDays)} a primera hora: si me mandas hoy tus documentos, tu trámite queda listo para ser de los primeros.`;
    }
    await this.chatwoot.sendMessage(conversationId, clarifyNss(decision.reply));
    if (scheduledNow) {
      try { await this.chatwoot.sendMessage(conversationId, scheduledStartNote(scheduledNow), true); } catch {}
      await this.record(conversationId, "scheduled_start", { when: scheduledNow.when, text: scheduledNow.text });
    }
    if (decisionState.plan_change_request) {
      const label = decisionState.plan_change_request === "plan_2" ? "Plan 2 ($1,500)" : "Plan 1 ($1,100)";
      try { await this.chatwoot.sendMessage(conversationId, `MÍA → OPERACIONES\nEl cliente pide cambiar su trámite al ${label}. Un supervisor puede cambiarlo desde el expediente (Cambiar plan).`, true); } catch {}
      await this.record(conversationId, "plan_change_requested", { plan: decisionState.plan_change_request });
    }
    if (decisionState.payment_extension_request) {
      try { await this.chatwoot.sendMessage(conversationId, `MÍA → COBRANZA\nEl cliente pide más tiempo para su pago: «${combinedText.slice(0, 300)}». Confírmenle por este chat si es posible.`, true); } catch {}
      await this.record(conversationId, "payment_extension_requested", { text: combinedText.slice(0, 300) });
    }
    if (decisionState.onboarding_declined) {
      try { await this.chatwoot.sendMessage(conversationId, "MÍA → OPERACIONES\nEl cliente indica que ya no quiere continuar con su trámite. Revisen el expediente y cancélenlo si corresponde.", true); } catch {}
      this.followUps?.cancel?.(conversationId);
      await this.record(conversationId, "onboarding_declined", {});
    }
    memory = {
      ...memory,
      ...(decision.reply === ONBOARDING_COMPLETE_TEXT ? { onboarding_complete_notified: true } : {}),
      ...(decision.reply === CALL_ACK_TEXT ? { call_ack_at: new Date().toISOString() } : {}),
      ultima_respuesta_agente: decision.reply,
      ultima_pregunta: decision.question_key || null,
      ...(/^direct:(?:same_company|modality|payment_method)$/.test(decisionSource) ? { direct_answer_counts: { ...(memory.direct_answer_counts || {}), [decisionSource.slice(7)]: Number(memory.direct_answer_counts?.[decisionSource.slice(7)] || 0) + 1 } } : {}),
      asked_counts: (() => { const k = decision.question_key || (asksImssStatus(decision.reply) ? "tiene_imss" : null); return k ? { ...(memory.asked_counts || {}), [k]: Number(memory.asked_counts?.[k] || 0) + 1 } : memory.asked_counts; })(),
      preguntas_realizadas: decision.question_key ? arrays(memory.preguntas_realizadas, [decision.question_key]) : memory.preguntas_realizadas,
      presentacion_realizada: true,
      asesor_presentacion: memory.asesor_presentacion || publicName,
      operations: { ...(memory.operations || {}), onboarding_last_requested: decisionState.onboarding_requirement || memory.operations?.onboarding_last_requested || null },
    };
    // El cliente pospuso o cerró la plática: se guarda el motivo para el embudo del inspector.
    if (deferral) {
      // Reactivación (5-nov): si dijo cuándo retoma ("en la quincena"), ese día se le escribe.
      const nowIso = new Date().toISOString();
      memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), deferral: deferral.deferral, deferral_at: nowIso, deferral_text: combinedText.slice(0, 200), deferral_resume_date: resumeDate(combinedText, nowIso), ...(deferral.schedule_offer ? { schedule_offered: true } : {}), ...(deferral.weekend_offer ? { weekend_offer: nowIso } : {}) } };
    }
    // Pidió que no le escribamos: sin seguimientos ni reactivación.
    if (asksNoContact(combinedText)) memory = { ...memory, no_contact: { at: new Date().toISOString(), text: combinedText.slice(0, 200) } };
    // Contestó a una plantilla de reactivación.
    if (memory.reactivation?.awaiting_reply) memory = { ...memory, reactivation: { ...memory.reactivation, awaiting_reply: false, replied_at: new Date().toISOString() } };
    // Descartó AFORE/INFONAVIT o el Plan 2: desde ahora se habla del Plan 1 (también en los seguimientos).
    if (decisionSource === "feature_rejection") {
      const cycle = memory.sales_cycle || {};
      memory = { ...memory, commercial_need: { ...(memory.commercial_need || {}), afore_infonavit: false }, sales_cycle: { ...cycle, recommended_plan: "plan_1", selected_plan: cycle.selected_plan === "plan_2" ? null : cycle.selected_plan || null, pitched_plans: arrays(cycle.pitched_plans, ["plan_1"]) } };
    }
    // Diagnóstico del caso: el plan queda recomendado y explicado, así un "sí" abre el trámite.
    if (/^case_diagnosis:(?!reprompt)/.test(decisionSource) && decision.plan) {
      const cycle = memory.sales_cycle || {};
      memory = { ...memory, sales_cycle: { ...cycle, recommended_plan: cycle.selected_plan || decision.plan, pitched_plans: arrays(cycle.pitched_plans, [decision.plan]), explained_plans: arrays(cycle.explained_plans, [decision.plan]) } };
      if (decision.case_data?.ley === 73) memory = { ...memory, pension_data: { ...(memory.pension_data || {}), cotizo_antes_1997: true } };
      else if (decision.case_data?.ley === 97 && memory.pension_data?.cotizo_antes_1997 !== true) memory = { ...memory, pension_data: { ...(memory.pension_data || {}), cotizo_antes_1997: false } };
    }
    // Recordar qué plan ya se recomendó o explicó para no repetir el mismo mensaje después.
    if (decisionSource === "contextual_plan_explanation" || /^case_diagnosis:(?!reprompt)/.test(decisionSource)) {
      const fullPlan = decision.plan || effectivePlan(memory);
      if (fullPlan) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), fully_explained_plans: arrays(memory.sales_cycle?.fully_explained_plans, [fullPlan]) } };
    }
    const pitchKey = { compact_plan_recommendation: "pitched_plans", contextual_plan_explanation: "explained_plans" }[decisionSource];
    const pitchedPlan = pitchKey ? effectivePlan(memory) : null;
    if (pitchedPlan) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), [pitchKey]: arrays(memory.sales_cycle?.[pitchKey], [pitchedPlan]) } };
    // Desde 04-nov se distingue "recomendado" de "explicado completo" (ver contextualPlanExplanation).
    if (memory.sales_cycle && !Array.isArray(memory.sales_cycle.fully_explained_plans)) memory = { ...memory, sales_cycle: { ...memory.sales_cycle, fully_explained_plans: [] } };
    // Si la IA explicó un plan con su detalle (precio + salario registrado o lo que incluye), cuenta
    // como explicado: antes el respaldo volvía a ofrecer "¿Quieres que te explique cómo funciona?".
    // Ya se le respondió una duda de legitimidad: si vuelve a dudar, se le ofrece un asesor.
    if (/^direct:(legitimacy|trust)$/.test(decisionSource) || /^direct:multi$/.test(decisionSource) && /Tu alta queda registrada ante el IMSS con una empresa/.test(decision.reply)) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), trust_answered: true } };
    // Plan del que se habló al último (si la respuesta menciona solo uno).
    const plansInReply = [...new Set([...String(decision.reply || "").matchAll(/\bPlan\s*(1|2)\b/gi)].map(m => `plan_${m[1]}`))];
    if (plansInReply.length === 1) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), last_plan: plansInReply[0] } };
    const explainedByText = explainedPlanInReply(decision.reply);
    if (explainedByText) memory = { ...memory, sales_cycle: { ...(memory.sales_cycle || {}), pitched_plans: arrays(memory.sales_cycle?.pitched_plans, [explainedByText]), explained_plans: arrays(memory.sales_cycle?.explained_plans, [explainedByText]) } };
    if (decisionState.nss_resolution) {
      memory = { ...memory, nss_resolution: decisionState.nss_resolution, operations: { ...(memory.operations || {}), nss_resolution: decisionState.nss_resolution } };
    }
    await this.memories.set(conversationId, memory);
    await this.memories.markProcessedMany(conversationId, messageIds);
    // Programar seguimientos si el cliente deja de contestar (no si acaba de rechazar).
    // Quien quiere iniciar después ("el lunes", "mañana te mando los papeles") sí recibe recordatorio.
    if (this.followUps && !decisionState.onboarding_declined && decision.reply !== ONBOARDING_DECLINED_TEXT && !negatesCommitment(combinedText) && (!deferral || deferral.deferral === "start_later" || deferral.schedule_offer)
      // La IA ya se despidió ("Cuando quieras retomar…, que tengas buen día"): no se le insiste (casos reales 27-oct).
      && !(isClosingReply(decision.reply) && !memory.sales_cycle?.authorized)) {
      const lastCustomerAt = Math.max(0, ...batch.map(m => Number(m.created_at || 0))) * 1000 || Date.now();
      const notBefore = customerResumeAt(combinedText);
      this.followUps.afterReply(conversationId, { customerAt: new Date(lastCustomerAt), reply: decision.reply, notBefore });
    }
    await this.record(conversationId, "ai_reply_sent", { customer_text: combinedText.slice(0, 600), customer_at: (() => { const t = Math.max(0, ...batch.map(m => Number(m.created_at || 0))); return t ? new Date(t * 1000).toISOString() : null; })(), stage: memory.sales_cycle?.stage || null, reply: decision.reply, question_key: decision.question_key || null, decision_source: decisionSource, model_tier: modelTier, hard_turn: hardTurn, planner_action: planner?.action || null, quality: qualityCheck, progressive_disclosure: disclosureReasons, commitment: commitment?.commitment || null,
      ...(aiDraft && aiDraft.trim() !== String(decision.reply || "").trim() ? { ai_draft: aiDraft.slice(0, 900), replaced_reasons: [...new Set(replacedReasons)] } : {}) });
  }
}
