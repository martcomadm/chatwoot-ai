import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { detectQuestion } from "../src/orchestrator/conversational-judgment.js";
import { fixCommonTypos } from "../src/semantic/typos.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { explicitHumanRequest } from "../src/core/human-request.js";
import { isChainSpam } from "../src/semantic/auto-reply.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";
import { FACT_LOCKED_TYPES } from "../src/core/deterministic-decision-policy.js";

// Export del 8 al 9-dic. Frases reales de clientes (sin datos personales).
const key = text => detectDirectRequest(fixCommonTypos(text), {})?.answerKey;

test("'tengo que cotizar por lo menos un año para pensionarme' no es la respuesta de 'comprobar relación laboral' (#12981)", () => {
  assert.notEqual(key("Bien me puedes apoyar que plan es más conveniente tengo que cotizar por lo menos un año para poder presionarme soy ley 73 tengo 890 semanas 60 años"), "employment_proof");
  // Lo de siempre sigue igual.
  assert.equal(key("¿Me garantizan estar por lo menos un año con la misma empresa?"), "employment_proof");
});

test("'fui a las oficinas (del IMSS)' y 'esta es mi dirección actual' no preguntan dónde está MARTCOM (#12987, #12990)", () => {
  for (const t of [
    "Pues como te comento ayer fui alas oficinas y me hicieron firmar las semanas cotizadas tenía seguro o tengo todavia",
    "Me acabo de cambiar  de casa..y esta es mi dirección  actual",
  ]) assert.notEqual(detectQuestion(t)?.type, "trust", t);
  for (const t of ["¿Dónde están ubicados?", "¿Tienen oficinas?", "¿Cuál es su dirección?", "¿Es confiable?"]) assert.equal(detectQuestion(t)?.type, "trust", t);
});

test("'pedí apoyo por desempleo y bajaron mis semanas, ¿cómo las recupero?' → retiro por desempleo (#13012)", () => {
  const t = "una pregunta..yo tenia mas semanas .pero pedí apoyo por desempleo y bajaron ...como puedo hacer para recuperar las?\nahoro solo tengo 150";
  const d = detectDirectRequest(fixCommonTypos(t), {});
  assert.equal(d?.answerKey, "unemployment_withdrawal");
  // 10-dic: pregunta cómo recuperarlas → regla del equipo (devolver lo recibido, trámite en el IMSS).
  assert.match(directAnswerText(d), /devuelves la cantidad completa/);
});

test("¿en cuánto tiempo se agrega un beneficiario? ya no recibe el tiempo del alta (#13014)", () => {
  for (const t of ["Y en cuanto tiempo se puede poner a un beneficiario", "Una última pregunta en cuanto tiempo se puede agregar aun beneficiario"]) assert.equal(key(t), "beneficiary_timing", t);
  assert.ok(FACT_LOCKED_TYPES.has("beneficiary_timing"));
  assert.match(directAnswerText({ answerKey: "beneficiary_timing" }), /en cuanto tu alta aparezca vigente.*clínica del IMSS/);
  assert.equal(key("¿Cuánto tarda el trámite?"), "process_time");
});

test("los nombres de archivo no cuentan como pregunta (#13024: recibió 'no necesitas la CSF')", () => {
  const t = "Para buscar una pensión o jubilación que puede hacer.\nYa que no tengo empleo.\nTrabajo por mi cuenta\nCSF LIC DE LA VEGA 2026.pdf\nreporteSemanasCotizadas - 2026-12-03T124429.007.pdf";
  assert.notEqual(key(t), "tax_certificate");
  assert.equal(key("No tengo la constancia de situación fiscal, soy ama de casa"), "tax_certificate");
});

test("'que me investigue las cotizaciones de 1972 a 1978' → lo revisa una persona (#12943)", () => {
  assert.equal(specializedAdviceHandoff("Gracias yo lo que necesito es que me investigue las cotizaciones de 1972 a 1978")?.kind, "specialized_verification");
});

test("'pensión denegada' → lo revisa una persona (#12968)", () => {
  assert.equal(specializedAdviceHandoff("Deseó saber cómo ago para mí pensión denegada")?.kind, "specialized_pension");
});

test("pagar el crédito INFONAVIT 'bajo descuento' no es objeción de precio; lo explica una persona (#13021)", () => {
  const t = "Y cuál sería el motivo de no darme recibos de nomina ya que a mí me servirían por el tema de hacienda y como te dije mi interés seguir pagando mi credito que yo cubriría pero me gustaría fuera bajo descuento";
  assert.equal(priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, t), null);
  assert.equal(specializedAdviceHandoff(t)?.kind, "specialized_infonavit");
  assert.ok(priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "¿No me haces un descuento?"));
});

test("'no me contestas lo que te pregunto' / 'no me resuelves mis dudas' → pasa a una persona (#13021)", () => {
  for (const t of ["Pero no me contestas lo que te pregunto", "Es que no me resuelves mis dudas", "Ese no es el punto"]) assert.equal(explicitHumanRequest(t), true, t);
  assert.equal(explicitHumanRequest("Ese plan no es para mí"), false);
});

test("solo emojis después de que Mia ya se presentó: no se contesta (#12870)", async () => {
  const { ConversationProcessor } = await import("../src/core/conversation-processor.js");
  const events = [];
  const run = async (memory, text) => {
    const sent = [];
    const ms = [{ id: 991, message_type: 0, content: text, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 }];
    const p = new ConversationProcessor({
      config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
      chatwoot: { async getConversation() { return { id: 81, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: ms }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: ms }; } },
      labels: { async mergeSafe() { return []; } },
      memories: { get: () => structuredClone(memory), async set() {}, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
      agentRotation: {}, handoffRouter: {}, workflow: null,
      ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "¿Qué buscas principalmente?" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
      inspectorEvents: { async record(_id, type) { events.push(type); } },
    });
    await p.process(81, { ids: ["991"], webhookMessages: new Map([["991", ms[0]]]) });
    return sent;
  };
  assert.deepEqual(await run({ presentacion_realizada: true, ultima_respuesta_agente: "¿Qué buscas principalmente?" }, "💌🌹💋"), []);
  assert.ok(events.includes("emoji_only_skipped"));
});
