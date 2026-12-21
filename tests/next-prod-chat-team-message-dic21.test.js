import test from "node:test";
import assert from "node:assert/strict";
import { ConversationProcessor } from "../src/core/conversation-processor.js";

// 21-dic (#13521): el equipo mandó desde Operaciones "Intervenir solo con mensaje" ("Si aún estás interesado…, con
// gusto puedo ayudarte a iniciar tu proceso") y a "Buen día si yo le aviso gracias" Mia ya no contestó: la regla
// del 19-nov (un "gracias" al mensaje del equipo no necesita respuesta) también se tragaba el "yo le aviso".
function run({ memory, texts, history }) {
  const sent = []; const events = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 + i }));
  const hist = history.map((t, i) => ({ id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { type: "user", id: 53 }, sender_type: "User", sender_id: 53, created_at: 1000 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...hist, ...ms] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [...hist, ...ms] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type, data) { events.push({ type, data }); } },
  });
  return p.process(80, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }).then(() => ({ sent, events, mem }));
}
const team = "Hola, buen día.\nSi aún estás interesado en afiliarte al IMSS, con gusto puedo ayudarte a iniciar tu proceso.";
const withTeam = { sales_cycle: { stage: "plan_recommended", recommended_plan: "plan_1", explained_plans: ["plan_1"] }, ultima_respuesta_agente: team, team_messages: [{ text: team, by: "Asesora", at: "2026-12-19T18:32:00Z" }] };

test("al mensaje del equipo, 'yo le aviso' sí lo contesta Mia como pospone (#13521)", async () => {
  for (const t of ["Buen día si yo le Aviso gracias", "Lo voy a pensar gracias", "Después le confirmo, gracias"]) {
    const r = await run({ memory: withTeam, texts: [t], history: [team] });
    assert.equal(r.sent.length, 1, t);
    assert.match(r.sent[0], /lugar apartado|pensarlo con calma|cuando (?:puedas|quieras)/i, t);
    assert.doesNotMatch(r.sent[0], /CURP/, t);
  }
});

test("un 'gracias' u 'ok' solo al mensaje del equipo sigue sin respuesta (19-nov)", async () => {
  for (const t of ["Gracias", "Ok gracias", "👍👍"]) {
    const r = await run({ memory: withTeam, texts: [t], history: [team] });
    assert.equal(r.sent.length, 0, t);
  }
});
