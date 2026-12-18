import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { aiIntentDeferral } from "../src/sales/customer-deferral.js";
import { guardAiReply } from "../src/core/ai-reply-guard.js";
import { ExperimentStore, SLOTS, variantFor } from "../src/knowledge/experiments.js";
import { GENERIC_OPENING_TEXT, OPENING_PRICE_B, progressiveOpeningDecision } from "../src/sales/progressive-disclosure.js";

// Plan de mejoras de diciembre (2-dic). Datos ficticios.
const PITCH = { ultima_respuesta_agente: "El Plan 1 cuesta $1,100 MXN mensuales… ¿Quieres que iniciemos tu trámite?", sales_cycle: { recommended_plan: "plan_1", pitched_plans: ["plan_1"] } };

// ── Mejora 1: la IA clasifica la intención cuando las reglas no reconocen la frase ──
test("mejora 1: con intención clara de la IA (rechaza / pospone / se despide), Mia contesta como con las reglas", () => {
  const declined = aiIntentDeferral(PITCH, "ya chole con esto, no gracias joven", { intencion: "rechaza", intencion_confianza: 0.92 });
  assert.equal(declined?.deferral, "declined");
  assert.match(declined.reply, /gracias por tu tiempo/);
  const later = aiIntentDeferral(PITCH, "orita ando en friega, al rato lo platico con mi viejo", { intencion: "pospone", intencion_confianza: 0.9 });
  assert.equal(later?.deferral, "later");
  assert.doesNotMatch(later.reply, /CURP/);
  const bye = aiIntentDeferral(PITCH, "ándale pues mija que esté bien", { intencion: "se_despide", intencion_confianza: 0.9 });
  assert.ok(bye && bye.reply !== undefined);
  assert.doesNotMatch(bye.reply, /iniciemos|Plan 1/);
});

test("mejora 1: la IA no manda si hay pregunta, poca confianza, trámite aceptado o intención de seguir", () => {
  assert.equal(aiIntentDeferral(PITCH, "no sé, ¿y si luego me arrepiento?", { intencion: "rechaza", intencion_confianza: 0.95 }), null, "hay pregunta");
  assert.equal(aiIntentDeferral(PITCH, "pues quién sabe", { intencion: "rechaza", intencion_confianza: 0.6 }), null, "poca confianza");
  assert.equal(aiIntentDeferral({ ...PITCH, sales_cycle: { authorized: true } }, "ya chole", { intencion: "rechaza", intencion_confianza: 0.95 }), null, "ya aceptó");
  assert.equal(aiIntentDeferral(PITCH, "sí, va", { intencion: "acepta", intencion_confianza: 0.95 }), null);
  assert.equal(aiIntentDeferral(PITCH, "a ver, explícame", { intencion: "pregunta", intencion_confianza: 0.95 }), null);
  assert.equal(aiIntentDeferral(PITCH, "ya chole", null), null, "sin dato de la IA");
});

// ── Mejora 2: filtro a lo que escribe la IA ──
test("mejora 2: la IA no afirma estados del trámite que el sistema no confirma", () => {
  const r = guardAiReply("Esta muy bien. Queda confirmada la autorización de tu hermano y prepararemos su expediente. ¿Tienes alguna duda sobre el Plan 1?", { memory: PITCH });
  assert.doesNotMatch(r.reply, /confirmada la autorizaci|prepararemos su expediente/);
  assert.match(r.reply, /¿Tienes alguna duda sobre el Plan 1\?/);
  assert.ok(r.removed.length);
  const iniciaremos = guardAiReply("Perfecto, iniciaremos tu trámite con el Plan 2. Revisaremos los datos enviados. ¿Quieres que iniciemos tu trámite?", { memory: PITCH });
  assert.doesNotMatch(iniciaremos.reply, /iniciaremos tu tr/);
  // Con el trámite ya aceptado sí puede decirlo.
  const ok = guardAiReply("Perfecto, iniciaremos tu trámite con el Plan 2.", { memory: { sales_cycle: { authorized: true } } });
  assert.equal(ok.reply, "Perfecto, iniciaremos tu trámite con el Plan 2.");
});

test("mejora 2: si el cliente dijo que no o se despidió, se quita la pregunta de cierre", () => {
  const r = guardAiReply("De acuerdo, no continuaremos con la afiliación. Si después necesitas orientación, puedes escribirnos. Si te parece bien, ¿iniciamos tu trámite con el Plan 1?", { memory: PITCH, customerClosed: true });
  assert.equal(r.reply, "De acuerdo, no continuaremos con la afiliación. Si después necesitas orientación, puedes escribirnos.");
  const only = guardAiReply("¿Tienes alguna duda sobre el Plan 1 o quieres que iniciemos tu trámite?", { memory: PITCH, customerClosed: true });
  assert.match(only.reply, /Cuando quieras continuar, escríbeme por aquí/);
  // Sin rechazo, la pregunta se queda.
  assert.match(guardAiReply("Claro. ¿Quieres que iniciemos tu trámite?", { memory: PITCH }).reply, /iniciemos/);
});

// ── Mejora 3: prueba A/B de la apertura con precio y beneficio ──
test("mejora 3: la apertura general se puede probar y la versión B lleva precio, beneficio y la misma pregunta", () => {
  assert.ok(SLOTS.progressive_opening);
  assert.equal(SLOTS.progressive_opening.defaultText, GENERIC_OPENING_TEXT);
  assert.match(OPENING_PRICE_B, /\$1,100/);
  assert.match(OPENING_PRICE_B, /no pagas nada/);
  assert.match(OPENING_PRICE_B, /cuentas con IMSS\?$/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exp-"));
  const store = new ExperimentStore(path.join(dir, "exp.json"));
  const exp = store.seed({ slot: "progressive_opening", name: "Apertura con precio", bText: OPENING_PRICE_B });
  assert.ok(exp);
  const opening = progressiveOpeningDecision({}, "¡Hola! Quiero más información").reply;
  const afterHours = opening.replace("¡Hola! Soy Mia de MARTCOM. ", "¡Hola! Soy Mia de MARTCOM. Gracias por tu paciencia. ");
  let a = 0, b = 0;
  for (let id = 1; id <= 20; id++) {
    const hit = store.apply("progressive_opening", id, afterHours);
    assert.ok(hit, "aplica también con 'Gracias por tu paciencia'");
    assert.match(hit.text, /^¡Hola! Soy Mia de MARTCOM\. Gracias por tu paciencia\. /);
    if (variantFor(exp.id, id) === "B") { b++; assert.match(hit.text, /\$1,100/); } else { a++; assert.equal(hit.text, afterHours); }
  }
  assert.ok(a && b);
});

async function turn(text, { extract = {}, llm = "«LLM»", memory: mem = PITCH } = {}) {
  const { ConversationProcessor } = await import("../src/core/conversation-processor.js");
  const now = Math.floor(Date.now() / 1000);
  const messages = [
    { id: 1, message_type: 1, content: mem.ultima_respuesta_agente, created_at: now - 60, sender: { id: 53, type: "user" } },
    { id: 2, message_type: 0, content: text, created_at: now, sender: { type: "contact" }, sender_type: "Contact" },
  ];
  let memory = { id: 90, ...structuredClone(mem) };
  const sent = [], events = [];
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 90, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [structuredClone(messages[1])] }; }, async getMessages() { return { payload: structuredClone(messages) }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(memory), async set(_i, n) { memory = n; }, async merge(_i, patch) { memory = { ...memory, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null, followUps: { afterReply() {}, customerWrote() {} },
    ai: { extractAmbiguous: async () => extract, generateDecision: async () => ({ reply: llm }), repairDecision: async () => ({ reply: llm }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type) { events.push(type); } },
  });
  await p.process(90, { ids: ["2"], webhookMessages: new Map([["2", messages[1]]]) });
  return { sent, events };
}

test("mejora 1 de punta a punta: frase nueva + IA segura de que rechaza → despedida, no la IA ni otra oferta", async () => {
  const r = await turn("ya chole con esto joven", { extract: { intencion: "rechaza", intencion_confianza: 0.93 } });
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0], /gracias por tu tiempo/);
  assert.ok(r.events.includes("ai_intent_used"));
  // Sin la intención, sigue como antes (contesta la IA).
  const plain = await turn("ya chole con esto joven", { extract: {} });
  assert.ok(!plain.events.includes("ai_intent_used"));
});

test("mejora 2 de punta a punta: la IA no manda 'queda confirmada la autorización' sin trámite aceptado", async () => {
  const mem = { ...PITCH, tiene_imss: false, commercial_need: { weeks: true, service_medical: true, unknown: false }, sales_cycle: { ...PITCH.sales_cycle, explained_plans: ["plan_1"] } };
  const r = await turn("Esta muy bien esta de acuerdo para el, es soltero y tiene 59 años", { memory: mem, llm: "Gracias por los datos. Queda confirmada la autorización de tu hermano y prepararemos su expediente. ¿Tienes alguna duda sobre el Plan 1?" });
  assert.equal(r.sent.length, 1, JSON.stringify(r));
  assert.doesNotMatch(r.sent[0], /confirmada la autorizaci|prepararemos/);
  assert.ok(r.events.includes("ai_reply_guarded"), JSON.stringify(r));
});
