import test from "node:test";
import assert from "node:assert/strict";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { FollowUpService } from "../src/core/follow-up.js";
import { deriveCommercialNeed } from "../src/sales/need-before-recommendation.js";
import { confirmsStart } from "../src/sales/start-confirmation.js";
import { hasActiveInfonavitCredit } from "../src/sales/infonavit-credit.js";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { overviewChoiceText } from "../src/sales/need-menu.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { declinesOnboarding } from "../src/operations/onboarding-service.js";
import { acceptsCallOffer } from "../src/core/human-request.js";

// Export del 2 al 3-dic. Datos de clientes ficticios.
function harness({ memory = {}, texts = [""], attach = false } = {}) {
  const sent = []; const events = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: attach ? [{ id: 1, file_type: "image", data_url: "https://chat/x.jpg" }] : [], sender: { type: "contact" }, sender_type: "Contact" }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: ms }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "«LLM»" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type, data) { events.push({ type, data }); } },
  });
  return { run: async () => { await p.process(80, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }); return { sent, events, mem }; } };
}

test("#12685: el aviso de archivo no repite 'Para orientarte, Para orientarte'", async () => {
  const last = "Gracias, recibí tu archivo. Por ahora no puedo revisar archivos por aquí antes de iniciar tu trámite. Para orientarte, ¿Me cuentas por mensaje en qué te puedo ayudar?";
  const { sent } = await harness({ memory: { ultima_respuesta_agente: last }, attach: true }).run();
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0], /Para orientarte,\s*Para orientarte/);
});

test("#12732: 'La verdad todo' a '¿qué buscas?' es servicio médico, semanas y AFORE (Plan 2)", () => {
  for (const t of ["La verdad todo", "Todo", "pues todo lo anterior", "Las tres"]) {
    const n = deriveCommercialNeed(t);
    assert.ok(n.service_medical && n.weeks && n.afore_infonavit, t);
  }
  assert.equal(deriveCommercialNeed("Explícame todo sobre el trámite").afore_infonavit, false);
});

test("#12733: 'estoy enferma' es que busca servicio médico (no se le vuelve a preguntar qué busca)", () => {
  for (const t of ["Hola buen día no cuento con IMSS no estoy trabajando de momento estoy batallando estoy enferma", "Tengo diabetes y necesito atenderme", "me van a operar"]) {
    assert.equal(deriveCommercialNeed(t).service_medical, true, t);
  }
  assert.equal(deriveCommercialNeed("No estoy enfermo, solo quiero mis semanas").service_medical, false);
});

test("#12731: 'Con el plan uno' a '¿Confirmas que deseas iniciar con el Plan 1?' es que sí", () => {
  const memory = { ultima_respuesta_agente: "¿Confirmas que deseas iniciar tu trámite con el Plan 1 de $1,100 MXN mensuales?", sales_cycle: { recommended_plan: "plan_1" } };
  for (const t of ["Con el plan uno", "El plan 1", "si con el plan 1"]) assert.equal(confirmsStart(t, memory), true, t);
  assert.equal(confirmsStart("Con el plan 2", memory), false);
});

test("#12670 #12708: 'casa del Infonavit pagando' y 'debo en Infonavit' son crédito activo (no Plan 2)", () => {
  for (const t of ["Lo que quiero saber y si se tiene casa del Infonavit pagando también", "No tengo IMSS, pero debo en Infonavit, por eso debe ser sin Infonavit"]) {
    assert.equal(hasActiveInfonavitCredit(t), true, t);
  }
  assert.equal(hasActiveInfonavitCredit("Ya pagué mi casa del Infonavit"), false);
});

test("#12698: quien cuenta que retiró por desempleo recibe que eso descuenta semanas", () => {
  const t = "Hola buenas tardes tengo o tenia 515 semanas cotizada pero en agosto pasado retiré 17.000 pesos bueno eso me dieron por desempleo";
  const r = detectDirectRequest(t);
  assert.equal(r?.answerKey, "unemployment_withdrawal");
  const answer = directAnswerText(r);
  assert.match(answer, /descuentan semanas/);
  assert.doesNotMatch(answer, /^Sí afecta/);
  assert.match(directAnswerText(detectDirectRequest("¿El retiro por desempleo me quita semanas?")), /^Sí afecta/);
});

test("#12655: después del resumen de planes, 'Plan 2' al final del mensaje es su elección", () => {
  const over = "Te lo resumo para que elijas: el Plan 1 ($1,100 MXN mensuales)…; el Plan 2 ($1,500 MXN mensuales)… ¿Cuál te interesa más, el Plan 1 o el Plan 2?";
  assert.equal(overviewChoiceText(over, "Seguir cotizando para mi pencion\nPlan 2"), "Me interesa el Plan 2");
});

test("#12683: 'deje me llegar a casa para le envíe mi curp' pospone (no se le vuelve a ofrecer iniciar)", () => {
  for (const t of ["Ok solo deje me llegar a casa para le envíe mi curp", "Déjame llegar a mi casa y te los mando"]) assert.equal(detectDeferral(t), "later", t);
});

test("#12674: 'no tengo el número del seguro social… no sé cómo sacarlo' es cómo obtener su NSS", () => {
  assert.equal(detectDirectRequest("Esque no tengo el número del seguro social es el que nesesito pa dar toda la informasion y no sé cómo sacarlo")?.answerKey, "nss_lookup");
});

test("#12655: '¿con quién tengo el gusto?' se contesta con el nombre de Mia", () => {
  assert.equal(detectDirectRequest("Claro que sí con quién tengo el gusto")?.answerKey, "identity");
});

test("#12689: 'creí que era para pensiones' → sí ayuda a su pensión (no se despide)", () => {
  const r = detectDirectRequest("Disculpas creí que era para pensiones");
  assert.equal(r?.answerKey, "pension_purpose");
  assert.match(directAnswerText(r), /semanas/);
});

test("#12651: con el expediente completo, 'me aceptaron en un trabajo… ya no la necesito' cancela el trámite", () => {
  for (const t of ["Hola buenas tardes. Me confirmaron que me aceptaron en un trabajo el día de hoy\nAgradezco su información, pero ya no la necesito\nDisculpa las molestias", "Ya no lo necesito, gracias"]) {
    assert.equal(declinesOnboarding(t), true, t);
  }
  assert.equal(declinesOnboarding("¿Ya no necesito mandar la INE?"), false);
});

test("#12623: 'Si en 10 minutos' a la oferta de llamada ya trae el horario", () => {
  const CALL = "¿Prefieres que un asesor te llame unos minutos y te explique las opciones con calma? Dime sí y a qué hora te queda bien, y te marcamos a este número.";
  for (const t of ["Si en 10 minutos", "Sí, en media hora", "En una hora"]) assert.ok(acceptsCallOffer(t, CALL)?.time, t);
});

test("#12648: si una persona escribió desde Operaciones después de Mia, el seguimiento no sale", () => {
  const miaAt = "2026-12-02T19:53:00Z";
  const memory = { team_messages: [{ text: "Le recuerdo los datos faltantes, la contacto 3:30pm", by: "Asesora", at: "2026-12-02T21:09:00Z" }] };
  const svc = new FollowUpService({ store: { list: () => [], remove() {} }, chatwoot: {}, labels: {}, memories: { get: () => memory }, config: { chatwoot: { inboxId: 7, agentId: 53 } } });
  const conversation = { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [{ id: 1, message_type: 1, content: "Hola de nuevo", created_at: Date.parse(miaAt) / 1000, sender_type: "User", sender: { id: 53, type: "user" } }] };
  assert.equal(svc.ineligible(conversation, { conversationId: 80, mia_at: miaAt }), "human_replied");
  assert.equal(svc.ineligible(conversation, { conversationId: 80, mia_at: "2026-12-02T22:00:00Z" }), null);
});
