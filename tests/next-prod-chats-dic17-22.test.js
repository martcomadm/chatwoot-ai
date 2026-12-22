import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { existingClient } from "../src/core/agent-ownership.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { NEED_MENU_TEXT } from "../src/sales/need-menu.js";

const type = t => detectDirectRequest(t)?.type ?? null;

test("cómo saber cuántas semanas tengo: cómo consultarlas, no el plan (export 17 al 22-dic)", () => {
  for (const t of ["Cómo le ago para saber mia semanas cotisadas", "No sé cuántas semanas cotizadas tengo. ¿Cómo puedo saber?", "Yo ya tengo afiliación en EL IMSS solo quería saber el número de semanas cotizadas!!! Gracias!", "como hago para saber mis semanas"]) {
    assert.equal(type(t), "check_weeks", t);
  }
  assert.match(directAnswerText(detectDirectRequest("Cómo le ago para saber mia semanas cotisadas")), /IMSS Digital/);
});

test("¿durante cuánto tiempo tengo que pagar? no hay plazo forzoso (#13551)", () => {
  for (const t of ["Durante cuánto tiempo tengo que estar dando mensualidad", "Dime durante que tiempo tengo que cotizar los 1,100 pesos", "Ok durante un año tengo que estar pagando los 1,100 pesos o más tiempo", "por cuanto tiempo tengo que pagar"]) {
    assert.equal(type(t), "payment_duration", t);
  }
  const a = directAnswerText(detectDirectRequest("Durante cuánto tiempo tengo que estar dando mensualidad"));
  assert.match(a, /sin plazo mínimo ni forzoso/i);
  assert.match(a, /mes a mes/);
  assert.equal(type("¿Cuánto tiempo tarda el alta?") === "payment_duration", false);
});

test("'¿de dónde llama?' y 'dónde se ubican las empresas…' son ubicación, no requisitos (#13207, #13509)", () => {
  for (const t of ["¿Disculpe de donde llama?", "de donde me hablan", "Lo primero que necesito saber es donde se ubican las empresas en las que dan en alta a la persona que se necesita afiliar para gozar de servicio médico."]) {
    assert.equal(type(t), "location", t);
  }
});

test("'para hacer un retiro del afore' (en dos mensajes, con puntos) es retiro de AFORE (#13595)", () => {
  assert.equal(type("Y para hacer in.retiro\nDel.afore"), "afore_withdrawal");
});

test("'cómo puedo pagar 1,100 si no trabajo' es falta de dinero, no rechazo (#13530)", () => {
  for (const t of ["Pero yo no tengo un trabajo por lo tanto como puedo pagar esos 1100 pesos si no trabajo ahorita ya no me dan trabajo en ningún lado por mi edad", "no tengo trabajo, si no trabajo como voy a pagar"]) {
    assert.equal(detectDeferral(t), "no_money", t);
  }
});

test("'estoy buscando pagar menos' es objeción de precio (#13581)", () => {
  const d = priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "Estoy buscando pagar menos e visto que es posible");
  assert.ok(d, "debe tratarse como objeción de precio");
  assert.match(d.reply, /no manejamos descuentos/);
});

test("clientes que reportan su pago del mes son clientes, no prospectos (17-dic)", () => {
  for (const t of ["Este es el pago del mes de diciembre", "Ya pagué!!", "Ya lo avía pagado", "Me Envían recordatorios de pago pero pague antes de tiempo"]) {
    assert.equal(existingClient(t), true, t);
  }
  for (const t of ["¿Cuándo se hace el pago?", "El pago es mensual?", "ya pague mi luz y no me alcanza"]) assert.equal(existingClient(t), false, t);
});

test("los menús y avisos de Mia van sin emojis (guía de voz 16-dic)", () => {
  assert.doesNotMatch(NEED_MENU_TEXT, /\p{Extended_Pictographic}|\u20e3/u);
  for (const key of ["identity", "are_you_ai"]) assert.doesNotMatch(directAnswerText({ answerKey: key }), /\p{Extended_Pictographic}/u, key);
});

// ── Con el equipo en el chat ────────────────────────────────────────────────
function run({ memory, texts, history }) {
  const sent = []; let mem = structuredClone(memory);
  const ms = texts.map((t, i) => (t === "<adjunto>"
    ? { id: 990 + i, message_type: 0, content: "", private: false, attachments: [{ file_type: "image", data_url: "https://example.test/x.jpg" }], sender: { type: "contact" }, sender_type: "Contact", created_at: 3000 + i }
    : { id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 3000 + i }));
  const hist = history.map(([who, t], i) => ({ id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { type: "user", id: who === "mia" ? 53 : 77 }, sender_type: "User", sender_id: who === "mia" ? 53 : 77, created_at: 2900 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 82, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...hist, ...ms] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [...hist, ...ms] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge(_i, patch) { mem = { ...mem, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "¿Tienes alguna duda sobre el Plan 1 o quieres que iniciemos tu trámite?" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record() {} },
  });
  return p.process(82, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }).then(() => ({ sent, mem }));
}

test("'Claro, muchas gracias' a la despedida de una persona del equipo no es 'sí, arrancamos' (#13554)", async () => {
  const fu = "Hola de nuevo. Tengo tu lugar listo para iniciar con el Plan 1, y recuerda que no pagas nada hasta que tu alta esté vigente. ¿Arrancamos? Si prefieres pensarlo con calma, también está bien.";
  const team = "Gracias a usted. Si más adelante le interesa afiliarse con nosotros, con gusto le ayudamos con el trámite.";
  const r = await run({ memory: { presentacion_realizada: true, sales_cycle: { stage: "plan_explained", recommended_plan: "plan_1", explained_plans: ["plan_1"] }, ultima_respuesta_agente: fu }, texts: ["Claro\nMuchas gracias"], history: [["mia", fu], ["persona", team]] });
  assert.equal(r.sent.length, 0);
});

test("un comprobante (archivo) después del mensaje de cobranza del equipo no lo contesta Mia (#13336)", async () => {
  const team = "Buen día, espero se encuentre muy bien. Este mensaje es de servicio, para informarle su fecha de pago.";
  const r = await run({ memory: {}, texts: ["<adjunto>"], history: [["persona", team]] });
  assert.equal(r.sent.length, 0);
});
