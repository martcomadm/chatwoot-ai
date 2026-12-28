import test from "node:test";
import assert from "node:assert/strict";
import { callRequest, explicitHumanRequest, acceptsAdvisorOffer } from "../src/core/human-request.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { asksNoContact } from "../src/sales/reactivation.js";
import { existingClient } from "../src/core/agent-ownership.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";
import { buildOnboardingDecision } from "../src/operations/onboarding-service.js";
import { ConversationProcessor } from "../src/core/conversation-processor.js";

test("'no quiero que me marquen' no es pedir llamada (#13624, export 22 al 28-dic)", () => {
  for (const t of ["no quiero que me marquen gracias", "No quiero que me llamen", "no quiero llamadas"]) assert.equal(callRequest(t, ""), false, t);
  assert.equal(callRequest("quiero que me marquen", ""), true);
});

test("'busco algún asesor que me pueda asesorar' pide una persona (#13627)", () => {
  assert.equal(explicitHumanRequest("No es ninguno de esos.  Mi problema es otro y busco algún asesor me pueda asesorar es referente a un trámite de pensión"), true);
  assert.equal(explicitHumanRequest("busco un asesor que me ayude"), true);
});

test("quien quiere revender ('precio especial para asesores') pasa a una persona (#13771)", () => {
  assert.equal(explicitHumanRequest("Tienen precio especial  para Asesores? Me gustaría ofrecer estos servicios"), true);
  assert.equal(explicitHumanRequest("¿Tienen precio especial para personas mayores?"), false);
});

test("'¿quieres que un asesor te apoye?' → 'Sí' acepta al asesor (#13730)", () => {
  const last = "Y te orientaré por este medio sobre la afiliación al IMSS. Si prefieres atención directa de un asesor, puedo solicitar que te contacten. ¿Quieres que un asesor te apoye?";
  assert.equal(acceptsAdvisorOffer("Si", last), true);
  assert.equal(acceptsAdvisorOffer("No", last), false);
});

test("'no me estés mandando mensajes, yo te busco' pide que ya no le escriban (#13730)", () => {
  assert.equal(asksNoContact("Te pido por favor que no me estés mandando mensajes y yo necesito de tu servicio Yo te busco yo te contacto muchas gracias pero no me estés mandando mensajes Ya tengo toda tu información Gracias"), true);
  assert.equal(asksNoContact("no me mandes mensajes por favor"), true);
});

test("'después del 12 de enero termina mi contrato y empezamos' pospone, no es pedir la CURP (#13719)", () => {
  assert.equal(detectDeferral("No sería después del 12 de enero  ese día termina mi contrato y empezamos el trámite x favor tomeme en cuenta x favor"), "later");
  assert.equal(detectDeferral("Necesito Juntar mi Documentación y entonces si le daría la información"), "later");
});

test("'se me hace elevado el precio' es objeción de precio (#13734)", () => {
  const d = priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "Se me hace elevado el precio,  gracias,");
  assert.ok(d);
  assert.match(d.reply, /no manejamos descuentos/);
});

test("'recibí un mensaje de que no había dado el pago' es de cobranza (#13781)", () => {
  assert.equal(existingClient("En nada solo recibí un mensaje k no había dado el pago"), true);
  assert.equal(existingClient("me llegó un mensaje de que tengo un pago pendiente"), true);
});

test("con el pago ya recibido Mia no vuelve a pedir la CURP aunque el expediente no diga 'documentos completos' (#13596)", () => {
  const memory = { sales_cycle: { authorized: true }, operations: { sale_id: "MART-TEST-1", status: "payment_received", queue: "payment", payment_received: true }, ultima_respuesta_agente: "Recibimos el registro de tu pago. Estamos validándolo y te confirmaré por aquí cuando quede aplicado correctamente." };
  const d = buildOnboardingDecision(memory, "Correcto quedo al pendiente");
  assert.ok(d);
  assert.doesNotMatch(d.reply, /CURP/);
});

// ── Mensaje del equipo desde Operaciones ──────────────────────────────────
function run({ memory, texts, history }) {
  const sent = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 + i }));
  const hist = history.map((t, i) => ({ id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { type: "user", id: 53 }, sender_type: "User", sender_id: 53, created_at: 1000 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 83, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...hist, ...ms] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [...hist, ...ms] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge(_i, patch) { mem = { ...mem, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "Gracias. Con 480 semanas te conviene seguir sumando; ¿quieres que iniciemos?" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record() {} },
  });
  return p.process(83, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }).then(() => ({ sent, mem }));
}
const base = team => ({ sales_cycle: { stage: "plan_recommended", recommended_plan: "plan_1" }, ultima_respuesta_agente: team, team_messages: [{ text: team, by: "Asesora", at: "2026-12-23T17:49:00Z" }] });

test("a una pregunta del equipo que no es de llamada, Mia sí contesta (#13732, #13762)", async () => {
  const q = "¿Sabe cuantas semanas cotizadas tiene actualmente? Recuerde que estamos a sus ordenes.";
  const r = await run({ memory: base(q), texts: ["Más o menos como unas 480 semanas."], history: [q] });
  assert.equal(r.sent.length, 1);
});

test("si el equipo propuso una llamada, la respuesta sigue siendo para el equipo (19-nov, #12012)", async () => {
  const q = "¡perfecto! Vamos a realizarle una llamada para que pueda aclarar sus dudas. ¿En este momento puede tomar mi llamada?";
  const r = await run({ memory: base(q), texts: ["Ahorita no puedo ando trabajando sería como a las 8:00 pm"], history: [q] });
  assert.equal(r.sent.length, 0);
});
