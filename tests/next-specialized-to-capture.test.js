import test from "node:test";
import assert from "node:assert/strict";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { CaptureReviewRouter } from "../src/operations/capture-review.js";

// 8-dic: los casos que Mia canaliza (cálculo de pensión, pensión negada, invalidez, verificar datos…) ya no van a
// Atención a Clientes (ahí solo llegan los que se mandan con el botón): se asignan por turnos a Captura, con el
// mismo mensaje al cliente y la misma nota interna. Datos ficticios.

function setup() {
  const sent = []; const notes = []; const assigned = []; const teams = []; const notices = [];
  const chatwoot = {
    async sendMessage(_id, text, priv) { (priv ? notes : sent).push(text); },
    async assignConversation(id, agent) { assigned.push([id, agent]); return { id: agent }; },
    async assignTeam(id, team) { teams.push([id, team]); return { ok: true }; },
  };
  const users = { list: () => [
    { username: "ana.captura", name: "Ana", active: true, areas: ["captura"], chatwoot_agent_id: 61 },
    { username: "beto.captura", name: "Beto", active: true, areas: ["captura"], chatwoot_agent_id: 62 },
    { username: "luis.at", name: "Luis", active: true, areas: ["atencion"], chatwoot_agent_id: 51 },
  ] };
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: { customerServiceTeamId: 9 } },
    chatwoot, labels: { async mergeSafe() { return []; } },
    memories: { get: () => ({}), async set() {}, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { handoffSummary: async () => "Resumen del caso" },
    inspectorEvents: { async record() {} },
  });
  p.captureReview = new CaptureReviewRouter({ users, chatwoot, notifier: { async notify(n) { notices.push(n); } } });
  return { p, sent, notes, assigned, teams, notices };
}

test("un caso especializado de Mia se asigna por turnos a Captura con el mismo mensaje y nota", async () => {
  const { p, sent, notes, assigned, teams, notices } = setup();
  const reason = "El cliente requiere una proyección o cálculo individual de pensión.";
  await p.transferToCustomerService(501, { messages: [] }, reason, { nombre: "Juan Ficticio" }, { kind: "specialized_pension" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0], "Para revisar correctamente esa parte de tu caso necesito apoyo de nuestro equipo. Voy a canalizar tu conversación y les dejaré el contexto de lo que ya revisamos para que no tengas que repetir la información.");
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^MÍA → CAPTURA \(caso especializado\)\nMotivo: El cliente requiere una proyección/);
  assert.match(notes[0], /Resumen del caso/);
  assert.deepEqual(assigned, [[501, 61]]);
  assert.deepEqual(teams, [], "ya no se asigna al equipo de Atención a Clientes");
  assert.deepEqual(notices[0].to, ["ana.captura"]);
  assert.match(notices[0].title, /Caso especializado/);
  // El siguiente le toca a la otra persona de Captura.
  await p.transferToCustomerService(502, { messages: [] }, reason, {}, {});
  assert.deepEqual(assigned.at(-1), [502, 62]);
});

test("quien pide hablar con una persona también pasa por turnos a Captura; la llamada sigue con asesores", async () => {
  const { p, sent, notes, assigned, notices } = setup();
  const advisors = [];
  p.humanHandoffRouter = { async route() { throw new Error("no debe usarse la rotación de atención humana"); } };
  p.handoffRouter = { async route({ conversationId }) { advisors.push(conversationId); return { status: "completed" }; } };
  await p.transfer(601, { messages: [] }, "Consulta relacionada con ISSSTE; requiere revisión humana.", { nombre: "Rosa Ficticia" });
  assert.match(sent[0], /le pido a un asesor de nuestro equipo/);
  assert.match(notes[0], /^MÍA → CAPTURA \(pidió hablar con una persona\)\nMotivo: Consulta relacionada con ISSSTE/);
  assert.deepEqual(assigned, [[601, 61]]);
  assert.match(notices[0].title, /pidió hablar con una persona/);
  await p.transfer(602, { messages: [] }, "Pide que le llamen", {}, { call: true });
  assert.deepEqual(advisors, [602]);
  assert.equal(assigned.length, 1);
});
