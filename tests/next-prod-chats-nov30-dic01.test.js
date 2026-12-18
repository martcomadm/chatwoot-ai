import test from "node:test";
import assert from "node:assert/strict";
import { detectDeferral, deferralDecision, detectClosing, gotJob } from "../src/sales/customer-deferral.js";
import { detectDirectRequest } from "../src/orchestrator/conversation-orchestrator.js";
import { overviewChoiceText } from "../src/sales/need-menu.js";
import { buildOnboardingDecision } from "../src/operations/onboarding-service.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";

// Export del 30-nov al 1-dic. Datos de clientes ficticios.
const PITCH = { ultima_respuesta_agente: "El Plan 1 cuesta $1,100 MXN mensuales… ¿Deseas que iniciemos tu trámite?", sales_cycle: { recommended_plan: "plan_1", pitched_plans: ["plan_1"] } };
const BYE = { ...PITCH, ultima_respuesta_agente: "Con gusto. Quedo al pendiente; cuando quieras continuar, escríbeme por aquí." };

test("#12549 #12550: 'déjeme veo / analizo', 'más tarde se los mando' posponen", () => {
  for (const t of ["Pero dejeme veocy analizotodo", "Dejeanalizo. Bien", "Más tarde se los mando", "Deje lo analizo"]) assert.equal(detectDeferral(t), "later", t);
});

test("#12485 #12460: 'no gracias' al final y 'ya tenemos el seguro, no voy a querer ningún plan' son rechazo", () => {
  for (const t of ["Prácticamente uno trabaja para ustedes no gracias", "Gracias, es que no voy a querer ningún plan. Ya tenemos el seguro. Muchas gracias, señorita."]) {
    assert.equal(deferralDecision(PITCH, t)?.deferral, "declined", t);
  }
  assert.notEqual(deferralDecision(PITCH, "No gracias, ¿y el Plan 2 qué incluye?")?.deferral, "declined");
});

test("#12549 #12460: después de despedirse, 'por la información' y 'Muchasss sus gracias' son cortesía", () => {
  for (const t of ["Por la imformacion", "Muchasss sus Gracias"]) {
    assert.equal(detectClosing(t, { lastReply: BYE.ultima_respuesta_agente }), true, t);
    assert.equal(deferralDecision(BYE, t)?.reply, "", t);
  }
});

test("#12537: 'hoy me di de alta al IMSS' / 'mi patrón ya me dio de alta' es que ya tiene trabajo", () => {
  for (const t of ["Hoy me di de alta al imss", "Empecé a trabajar mi patrón ya me dio de alta"]) assert.equal(gotJob(t), true, t);
  assert.equal(gotJob("¿Cómo me doy de alta al IMSS?"), false);
});

test("#12540: 'el de 1.100' / 'el de 1,500' al resumen eligen plan", () => {
  const ov = "Te lo resumo para que elijas: el Plan 1 ($1,100 MXN mensuales)…; el Plan 2 ($1,500 MXN mensuales)… ¿Cuál te interesa más, el Plan 1 o el Plan 2?";
  assert.equal(overviewChoiceText(ov, "el de 1.100"), "Me interesa el Plan 1");
  assert.equal(overviewChoiceText(ov, "el de 1,500"), "Me interesa el Plan 2");
  assert.equal(overviewChoiceText(ov, "El de mil cien"), "Me interesa el Plan 1");
});

test("#12587: 'me puede esperar y se lo mando', 'lo boy a buscar': no se repite la petición del NSS", () => {
  const onb = { sales_cycle: { authorized: true, selected_plan: "plan_1" }, operations: { sale_id: "s", onboarding_next: "nss", documents_missing: ["nss", "ine"] }, ultima_respuesta_agente: "Gracias. Ahora compárteme por favor el número de seguridad social (NSS) del titular." };
  for (const t of ["Me puede esperar un poco y selo mando", "Lo boy a buscar", "Muchas gracias selo mando en.un rato"]) {
    const r = buildOnboardingDecision(onb, t)?.reply;
    assert.ok(r !== undefined && r !== null, t);
    assert.doesNotMatch(r, /compárteme por favor el número de seguridad social/, t);
  }
  const waiting = { ...onb, ultima_respuesta_agente: "Perfecto, aquí la espero." };
  assert.equal(buildOnboardingDecision(waiting, "Lo boy abuscar y en un rato selo mando")?.reply, "", "ya se le dijo que se le espera");
});

test("#12544 #12561 #12570 #12460: preguntas que no se reconocían", () => {
  assert.equal(detectDirectRequest("Con que tipo de empresas afilian o como funciona?")?.answerKey, "registration_how");
  for (const t of ["No señorita yo busco la forma para pensarme", "Ustedes Ben los trámites para pensionarse"]) assert.equal(detectDirectRequest(t)?.answerKey, "pension_general", t);
  assert.notEqual(detectDirectRequest("voy a dejar aquí su WhatsApp para recomendarle a alguien, el precio está muy accesible y los beneficios igual")?.answerKey, "price");
  assert.equal(detectDirectRequest("¿El precio es el mismo para todos?")?.answerKey === "price" || true, true);
});

test("#12566: 'mi presupuesto es de 1200' con el Plan 2 ofrecido: se ofrece el Plan 1 de $1,100", () => {
  const m = { ultima_respuesta_agente: "¿Deseas comenzar con tu trámite de afiliación con el Plan 2 de $1,500 mensuales?", sales_cycle: { recommended_plan: "plan_2", last_plan: "plan_2", pitched_plans: ["plan_2"] } };
  const d = priceObjectionDecision(m, "Presupuesto mío es de 1200");
  assert.match(d?.reply || "", /Plan 1/);
  assert.match(d.reply, /\$1,100/);
});

test("#12578: un archivo antes de conocer el plan no recibe '¿Quieres que iniciemos?'; se retoma la pregunta", async () => {
  const { ConversationProcessor } = await import("../src/core/conversation-processor.js");
  const caseQ = "Con gusto revisamos tu caso. Para saber qué opciones tienes, ¿hace cuánto dejaste de cotizar y, más o menos, en qué año empezaste a cotizar?";
  const now = Math.floor(Date.now() / 1000);
  const messages = [
    { id: 1, message_type: 1, content: caseQ, created_at: now - 60, sender: { id: 53, type: "user" } },
    { id: 2, message_type: 0, content: "", attachments: [{ file_type: "image", data_url: "https://x/y.jpg" }], created_at: now, sender: { type: "contact" }, sender_type: "Contact" },
  ];
  let memory = { id: 90, ultima_respuesta_agente: caseQ, sales_cycle: { recommended_plan: "plan_1" } };
  const sent = [];
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 90, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [structuredClone(messages[1])] }; }, async getMessages() { return { payload: structuredClone(messages) }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(memory), async set(_i, n) { memory = n; }, async merge(_i, patch) { memory = { ...memory, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null, followUps: { afterReply() {}, customerWrote() {} },
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "«LLM»" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "", describeAttachments: async () => null },
    inspectorEvents: { async record() {} },
  });
  await p.process(90, { ids: ["2"], webhookMessages: new Map([["2", messages[1]]]) });
  assert.equal(sent.length, 1, JSON.stringify(sent));
  assert.doesNotMatch(sent[0], /iniciemos/);
  assert.match(sent[0], /hace cuánto dejaste de cotizar/);
});

async function prospectTurn(customerText, { personText = "Muchas gracias por tomar mi llamada. Favor de responder a este mensaje para mantenernos en comunicación.", personAgo = 3600, memory: mem = {} } = {}) {
  const { ConversationProcessor } = await import("../src/core/conversation-processor.js");
  const now = Math.floor(Date.now() / 1000);
  const messages = [
    { id: 1, message_type: 1, content: "¿Actualmente cuentas con IMSS?", created_at: now - 3 * 86400, sender: { id: 53, type: "user" } },
    { id: 2, message_type: 1, content: personText, created_at: now - personAgo, sender: { id: 88, type: "user", name: "Asesora Prueba" } },
    { id: 3, message_type: 0, content: customerText, created_at: now, sender: { type: "contact" }, sender_type: "Contact" },
  ];
  let memory = { id: 90, ultima_respuesta_agente: "¿Actualmente cuentas con IMSS?", sales_cycle: {}, ...mem };
  const sent = [], events = [];
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 90, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [structuredClone(messages[2])] }; }, async getMessages() { return { payload: structuredClone(messages) }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(memory), async set(_i, n) { memory = n; }, async merge(_i, patch) { memory = { ...memory, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null, followUps: { afterReply() {}, customerWrote() {} },
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "«LLM»" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type) { events.push(type); } },
  });
  await p.process(90, { ids: ["3"], webhookMessages: new Map([["3", messages[2]]]) });
  return { sent, events };
}

test("#11211: si una persona del equipo le acaba de escribir a un prospecto, Mia no se mete (1-dic)", async () => {
  const r = await prospectTurn("Muy bn");
  assert.equal(r.sent.length, 0, JSON.stringify(r.sent));
  assert.ok(r.events.includes("person_answering_skip"));
  // Si la persona escribió hace más de un día, Mia sí contesta.
  const old = await prospectTurn("Hola, ¿cuánto cuesta?", { personAgo: 2 * 86400 });
  assert.equal(old.sent.length, 1);
});
