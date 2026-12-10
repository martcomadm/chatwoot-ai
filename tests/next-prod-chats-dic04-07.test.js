import test from "node:test";
import assert from "node:assert/strict";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { detectDeferral, deferralDecision } from "../src/sales/customer-deferral.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";
import { needGuardDecision } from "../src/sales/need-before-recommendation.js";
import { confirmsStart } from "../src/sales/start-confirmation.js";
import { isChainSpam } from "../src/semantic/auto-reply.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { fixCommonTypos } from "../src/semantic/typos.js";

// Export del 4 al 7-dic. Datos de clientes ficticios.

const WEEKS_Q = "Con gusto revisamos tu caso. Para saber qué opciones tienes, ¿hace cuánto dejaste de cotizar y, más o menos, en qué año empezaste a cotizar?";
function harness({ memory = {}, texts = [""], prior = [] } = {}) {
  const sent = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact" }));
  const old = prior.map((t, i) => ({ id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { id: 53, type: "user" }, sender_type: "User", created_at: 1000 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...old, ...ms] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record() {} },
  });
  return { run: async () => { await p.process(80, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }); return { sent, mem }; } };
}

test("#12749: si ya se le preguntó hace cuánto dejó de cotizar, '¿cuántas semanas tengo?' recibe cómo consultarlas", async () => {
  const P1 = { recommended_plan: "plan_1", pitched_plans: ["plan_1"], explained_plans: ["plan_1"] };
  const { sent } = await harness({ memory: { ultima_respuesta_agente: "¿Te quedó alguna duda sobre el Plan 1?", sales_cycle: P1 }, texts: ["Cuantas semanas tengo"], prior: [WEEKS_Q, "Entiendo. Si tu prioridad es continuar cotizando semanas, el Plan 1…", "¿Te quedó alguna duda sobre el Plan 1?"] }).run();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /IMSS Digital/);
  assert.doesNotMatch(sent[0], /hace cuánto dejaste de cotizar/);
  // La primera vez sigue el diagnóstico (confirmado 2-nov).
  assert.equal(detectDirectRequest("Quiero saber cuántas semanas tengo cotizadas")?.answerKey, "weeks_review");
});

test("#12843 #12844: 'todavía cuento con IMSS' y 'cotizo actualmente' es que ya cotiza", () => {
  for (const t of ["Todavia cuento con imss", "1985 y cotizo actualmente", "Aún cuento con el IMSS"]) assert.equal(detectDirectRequest(fixCommonTypos(t))?.answerKey, "employed", t);
  assert.match(fixCommonTypos("Todabia cuento con imss"), /^todavia cuento con imss$/i);
});

test("#12843: 'tiene un costo muy carito' es objeción de precio (no se repiten los precios)", () => {
  const d = priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "La duda es que tiene un costo muy carito");
  assert.match(d?.reply || "", /no manejamos descuentos|primero compruebas/);
});

test("#12821: 'Si' otra vez cuando ya se le preguntó qué busca recibe los dos planes (no la misma pregunta)", () => {
  const d = needGuardDecision({ tiene_imss: true, need_discovery_asks: 1, ultima_respuesta_agente: "¿Sigues por aquí? Con gusto te ayudo a revisar qué plan se ajusta mejor a lo que buscas." }, "Si");
  assert.equal(d?.plans_overview, true);
});

test("#12829: '¿cómo sé si tengo AFORE?' se contesta", () => {
  for (const t of ["Quiero saber si tengo afore", "Necesito saber si tengo afore"]) assert.equal(detectDirectRequest(t)?.answerKey, "afore_lookup", t);
  assert.match(directAnswerText({ answerKey: "afore_lookup" }), /AforeWeb|AforeMóvil/);
});

test("#12735: 'busco mi antiguo NSS' es cómo localizar su número", () => {
  assert.equal(detectDirectRequest(fixCommonTypos("Buenos días. Estoy en busca de asesoría para buscar mi antiguo NNS."))?.answerKey, "nss_lookup");
});

test("#12848: 'Por el momento no cuento con IMSS' no es falta de dinero", () => {
  assert.equal(detectDeferral("Por el momento no cuento con IMSS"), null);
  assert.equal(detectDeferral("Por el momento no cuento con el dinero"), "no_money");
});

test("#12886: 'me están dando este dinero por mes' no es pregunta de si el pago es mensual", () => {
  assert.notEqual(detectDirectRequest("Mi servicio médico lo tengo para toda la vida porque tuve un accidente de trabajo y me están dando este dinero por mes 2500")?.answerKey, "payment_frequency");
  assert.equal(detectDirectRequest("¿El pago es cada mes?")?.answerKey, "payment_frequency");
});

test("#12887: cadenas de 'regalo navideño, haz clic en el enlace' no se contestan", () => {
  assert.equal(isChainSpam("Presidenta: Regalo Navideño de $2,000 para Todos los Mexicanos. Haz clic en el enlace de abajo para consultar tu regalo. ¡Yo ya recibí el mío! https://ejemplo.buzz/abc"), true);
  assert.equal(isChainSpam("https://www.facebook.com/share/r/1A3pwixm84/"), false);
  assert.equal(isChainSpam("Quiero el regalo de afiliarme al IMSS https://martcom.mx"), false);
});

test("#12878: 'Siii le mando los datos de mi hermano' a '¿iniciamos?' es que sí", () => {
  const memory = { ultima_respuesta_agente: "Hola de nuevo. ¿Te gustaría que iniciemos tu trámite con el Plan 2? Si tienes alguna duda, con gusto te la resuelvo.", sales_cycle: { recommended_plan: "plan_2" } };
  for (const t of ["Siii le mando los datos de mi hermano", "Si, te mando mis datos"]) assert.equal(confirmsStart(t, memory), true, t);
});

test("#12863: 'ya tiene 4 meses que no me dan mi pensión' se orienta al IMSS (no 'depende de tu caso')", () => {
  const r = detectDirectRequest("Dónde puedo hablar para mí pensión porq ya tiene 4 meses que no me la dan");
  assert.equal(r?.answerKey, "pension_not_paid");
  assert.match(directAnswerText(r), /IMSS/);
});

test("#12857: 'tengo dos seguros sociales' / 'no me sale mi CURP en el seguro' lo revisa una persona", () => {
  for (const t of ["actualice mi acta de nacimiento y ora no me sale mi curp en el seguro social y me di cuenta que tengo dos seguros social"]) {
    assert.ok(specializedAdviceHandoff(t), t);
  }
});

test("#12883: 'pensé que así podía arreglar mi pensión' → sí ayuda a su pensión", () => {
  assert.equal(detectDirectRequest("No gracias pensé k así podía arreglar mi pensión con las semanas k tengo")?.answerKey, "pension_purpose");
  assert.equal(deferralDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "No gracias pensé k así podía arreglar mi pensión con las semanas k tengo"), null);
});

test("export: los eventos de la IA de intención, del filtro y de mensajes viejos salen en el export", async () => {
  const { exportEventTypes } = await import("../src/inspector/mia-console.js");
  for (const t of ["ai_intent_used", "ai_reply_guarded", "stale_batch_skipped"]) assert.ok(exportEventTypes().has(t), t);
});

test("#12882: los seguimientos automáticos no salen antes de las 9:00 (hora del centro)", async () => {
  const { FollowUpService } = await import("../src/core/follow-up.js");
  const svc = new FollowUpService({ store: { list: () => [], remove() {} }, chatwoot: {}, labels: {}, memories: { get: () => ({}) }, config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { timezone: "America/Mexico_City" } }, isOpen: () => true });
  assert.equal(svc.canSendNow(new Date("2026-12-06T13:00:00Z")), false, "7:00 a.m. domingo");
  assert.equal(svc.canSendNow(new Date("2026-12-06T14:59:00Z")), false, "8:59 a.m.");
  assert.equal(svc.canSendNow(new Date("2026-12-06T15:00:00Z")), true, "9:00 a.m.");
});

test("#12875: con la pensión en trámite no se afilia (debe seguir dado de baja), regla confirmada 7-dic", () => {
  for (const t of [
    "Yo ya estaba asegurado por parte de mi trabajo pero como estoy solitando mi pensión me quitaron el seguro asta que me llegue mi pensión mi pregunta es que si puedo pagar el seguro mientras para seguir recibiendo atención médica en el seguro",
    "Por ahora no estoy trabajando por qué me dijeron que no debo de estar trabajando para poder solicitar mi pensión digame puedo pagar el seguro por mi cuenta para poder recibir atención médica",
    "Mi pensión está en trámite, ¿me puedo afiliar mientras?",
  ]) {
    const r = detectDirectRequest(fixCommonTypos(t));
    assert.equal(r?.answerKey, "pension_in_process", t);
  }
  const answer = directAnswerText({ answerKey: "pension_in_process" });
  assert.match(answer, /dado de baja/);
  assert.match(answer, /perder/);
  assert.doesNotMatch(answer, /\$1,100|Plan 1|iniciemos/);
  // Quien quiere sumar semanas PARA pensionarse después sigue con la venta normal.
  assert.notEqual(detectDirectRequest("Quiero seguir cotizando para mi pensión")?.answerKey, "pension_in_process");
});
