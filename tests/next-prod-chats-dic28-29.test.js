import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { detectDeferral, aiIntentDeferral } from "../src/sales/customer-deferral.js";
import { saysStart } from "../src/sales/commitment-flow.js";
import { buildOnboardingDecision } from "../src/operations/onboarding-service.js";
import { ConversationProcessor } from "../src/core/conversation-processor.js";

const type = t => detectDirectRequest(t)?.type ?? null;

test("'¿cómo cobran sus honorarios?' / '¿son honorarios?': la mensualidad es todo lo que paga (#13922, #13832)", () => {
  for (const t of ["Y como cobran sus honorarios?", "Son honorarios ?"]) assert.equal(type(t), "fees", t);
  assert.match(directAnswerText(detectDirectRequest("Son honorarios ?")), /honorarios son la mensualidad/);
});

test("'¿ya pagando la mensualidad no necesito trabajar?' tiene respuesta propia (#13928)", () => {
  for (const t of ["Ya pagando ese cantidad mensualmente ,.no necesito trabajar?", "Mi.pregunta es q si empiezo a pagar esa cantidad mensualmente , no hay necesidad d q yo trabaje?", "Sería como si estuviera trabajando?"]) assert.equal(type(t), "no_need_to_work", t);
  const a = directAnswerText(detectDirectRequest("no necesito trabajar?"));
  assert.match(a, /como trabajador/);
  assert.doesNotMatch(a, /\$1,500/);
});

test("'¿cómo me darían de alta?' explica el proceso (#13827)", () => {
  assert.equal(type("Cómo me darian de alta ?"), "how_to_start");
});

test("'ahorita no estoy trabajando como para empezar a pagar' es falta de dinero (#13936)", () => {
  assert.equal(detectDeferral("Pero ahorita no estoy trabajando como para empezar a pagar"), "no_money");
});

test("'por el momento no tengo IMSS' contesta la pregunta, no pospone (#13938)", () => {
  const memory = { ultima_respuesta_agente: "Buen día. ¿Qué estás buscando principalmente: servicio médico, seguir sumando semanas para tu pensión o también AFORE e INFONAVIT?" };
  assert.equal(aiIntentDeferral(memory, "Pues. Por. El. Momento. No. Tengo. IMSS", { intencion: "pospone", intencion_confianza: 0.9 }), null);
});

test("'pues no, inicia con el trámite' es aceptar (#13907)", () => {
  assert.equal(saysStart("Pues no , inicia con el trámite"), true);
  assert.equal(saysStart("no inicie el trámite todavía"), false);
});

test("si nunca ha tenido IMSS y no tiene NSS, Mia no se lo vuelve a pedir (#13914)", () => {
  const memory = { sales_cycle: { authorized: true }, operations: { sale_id: "MART-TEST-2", status: "capturing", onboarding_next: "nss", documents_missing: ["nss"] }, ultima_respuesta_agente: "Gracias. Ahora compárteme por favor el número de seguridad social (NSS) del titular." };
  const d = buildOnboardingDecision(memory, "No tiene seguro\nEs primer vez\nYa le comenté");
  assert.ok(d);
  assert.match(d.reply, /solicitamos nuevo con tu CURP/);
  const d2 = buildOnboardingDecision(memory, "No tiene");
  assert.ok(d2);
  assert.doesNotMatch(d2.reply, /compárteme por favor el número de seguridad social/);
});

function run({ memory, texts, history, conv = {} }) {
  const sent = []; let mem = structuredClone(memory);
  const ms = texts.map((t, i) => (t === "<adjunto>"
    ? { id: 990 + i, message_type: 0, content: "", private: false, attachments: [{ file_type: "image", data_url: "https://example.test/x.jpg" }], sender: { type: "contact" }, sender_type: "Contact", created_at: Math.floor(Date.now() / 1000) + i }
    : { id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: Math.floor(Date.now() / 1000) + i }));
  const hist = history.map(([who, t], i) => who === "cliente"
    ? { id: 900 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: Math.floor(Date.now() / 1000) - 900000 }
    : { id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { type: "user", id: who === "mia" ? 53 : 77 }, sender_type: "User", sender_id: who === "mia" ? 53 : 77, created_at: Math.floor(Date.now() / 1000) - 600 + i });
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 84, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...hist, ...ms], ...conv }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [...hist, ...ms] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge(_i, patch) { mem = { ...mem, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "Mientras trabajes, tu patrón te da el IMSS." }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type, d) { (globalThis.EV ||= []).push(type + " " + JSON.stringify(d).slice(0, 160)); } },
  });
  return p.process(84, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }).then(() => ({ sent, mem }));
}

test("'sí' a una pregunta del equipo (no de llamada) lo contesta Mia (#13821)", async () => {
  const q = "¡Buenas tardes! ¿usted esta cotizando por parte de su trabajo?";
  const r = await run({ memory: { presentacion_realizada: true, sales_cycle: { stage: "plan_explained", recommended_plan: "plan_1" }, ultima_respuesta_agente: q, team_messages: [{ text: q, by: "Asesora", at: "2026-12-28T21:12:00Z" }] }, texts: ["si"], history: [["cliente", "Hola"], ["mia", q]] });
  assert.equal(r.sent.length, 1);
});

test("un archivo después del mensaje de cobranza de una persona no lo contesta Mia (#13779)", async () => {
  const team = "¡Buen día! Le recuerdo que el día de hoy corresponde con su fecha de pago. Ayúdeme confirmando para enviarle las cuentas.";
  const r = await run({ memory: {}, texts: ["<adjunto>"], history: [["cliente", "Hola"], ["persona", team]] });
  assert.equal(r.sent.length, 0);
});

test("a una pregunta de costo después de una plantilla de reactivación, Mia da el costo (no el menú) (#13580)", async () => {
  const tpl = "Hola, ¿sigues interesado en tu afiliación al IMSS?";
  const r = await run({ memory: { presentacion_realizada: true, reactivation: { step: 1, sent_at: new Date(Date.now() - 3600e3).toISOString(), template: "seguimiento3" }, ultima_respuesta_agente: tpl }, texts: ["Ok. Cuál es el costo"], history: [["cliente", "Hola"], ["mia", tpl]] });
  assert.equal(r.sent.length, 1);
  assert.match(r.sent[0], /\$1,100/);
  assert.doesNotMatch(r.sent[0], /Responde con el número/);
});
