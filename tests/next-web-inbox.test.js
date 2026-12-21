import test from "node:test";
import assert from "node:assert/strict";
import { validateNextIsolation } from "../src/config.js";
import { isMiaInbox, isWebInbox, webAdapt, installWebChannel } from "../src/chatwoot/web-channel.js";
import { ConversationProcessor } from "../src/core/conversation-processor.js";

// 21-dic: Mia también atiende el buzón del sitio web (Chatwoot "Sitio web", p. ej. inbox 10) y vende ahí completo.
const cfg = { chatwoot: { inboxId: 7, agentId: 53, webInboxIds: [10] } };

test("el buzón web es de Mia solo si está en CHATWOOT_WEB_INBOX_IDS y en ALLOWED_INBOX_IDS", () => {
  assert.equal(isMiaInbox(cfg, 7), true);
  assert.equal(isMiaInbox(cfg, 10), true);
  assert.equal(isMiaInbox(cfg, 6), false);
  assert.equal(isWebInbox(cfg, 10), true);
  assert.equal(isWebInbox(cfg, 7), false);
  const base = { appEnv: "next", allowedInboxIds: [7], chatwoot: { inboxId: 7, agentId: 53, webInboxIds: [10] }, storage: { dataDir: "/tmp/x" } };
  assert.throws(() => validateNextIsolation(base), /CHATWOOT_WEB_INBOX_IDS/);
  assert.equal(validateNextIsolation({ ...base, allowedInboxIds: [7, 10] }), true);
});

test("en la web Mia no habla de 'este WhatsApp' ni de 'este número'", () => {
  const cases = [
    ["Si te queda mejor, ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.", /me dejas tu número a 10 dígitos/],
    ["Este número no recibe llamadas, pero todo el trámite se hace por este WhatsApp: aquí te atendemos Mia y el equipo.", /^Por este chat no podemos llamarte, pero todo el trámite se hace por este chat:/],
    ["Este número de WhatsApp no recibe llamadas, pero con gusto un asesor te llama.", /^Por este chat no podemos llamarte, pero/],
    ["¡Perfecto! Un asesor te va a llamar a este número y ya le dejo el contexto.", /al número que me compartiste/],
    ["Cuando pueda, puede escribirnos a este número.", /escribirnos por aquí/],
    ["Atendemos de lunes a domingo de 7:00 a.m. a 9:00 p.m. por este WhatsApp.", /por este chat\.$/],
  ];
  for (const [t, re] of cases) {
    const out = webAdapt(t);
    assert.match(out, re, t);
    assert.doesNotMatch(out, /WhatsApp|este número/i, t);
  }
  assert.equal(webAdapt("Hola, ¿actualmente cuentas con IMSS?"), "Hola, ¿actualmente cuentas con IMSS?");
});

test("en la web los mensajes se adaptan y las plantillas se mandan como texto normal; WhatsApp no cambia", async () => {
  const calls = [];
  const chatwoot = {
    async sendMessage(id, text, priv) { calls.push(["msg", id, text, Boolean(priv)]); return { id: 1 }; },
    async sendTemplate(id, t) { calls.push(["tpl", id, t.name]); return { id: 2 }; },
  };
  const web = new Set([501]);
  installWebChannel(chatwoot, { isWeb: id => web.has(Number(id)) });
  await chatwoot.sendMessage(501, "Te marcamos a este número.");
  await chatwoot.sendMessage(501, "nota por este WhatsApp", true);
  await chatwoot.sendMessage(77, "Te marcamos a este número.");
  await chatwoot.sendTemplate(501, { name: "seguimiento3", content: "Hola, ¿sigues interesado?" });
  await chatwoot.sendTemplate(77, { name: "seguimiento3", content: "Hola" });
  assert.deepEqual(calls, [
    ["msg", 501, "Te marcamos al número que me compartas.", false],
    ["msg", 501, "nota por este WhatsApp", true],
    ["msg", 77, "Te marcamos a este número.", false],
    ["msg", 501, "Hola, ¿sigues interesado?", false],
    ["tpl", 77, "seguimiento3"],
  ]);
});

test("Mia contesta una conversación del buzón web y la marca como canal web", async () => {
  const sent = []; let mem = {};
  const m = { id: 991, message_type: 0, content: "Hola, quiero información para afiliarme al IMSS", private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 };
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53, webInboxIds: [10] }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 81, inbox_id: 10, meta: { assignee: { id: 53 } }, labels: [], messages: [m] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [m] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge(_i, patch) { mem = { ...mem, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: { next: async () => "Mia de MARTCOM" }, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record() {} },
  });
  await p.process(81, { ids: ["991"], webhookMessages: new Map([["991", m]]) });
  assert.equal(mem.channel, "web");
  assert.ok(sent.length >= 1);
});
