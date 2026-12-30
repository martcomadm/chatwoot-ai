import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { setTimeout as wait } from "node:timers/promises";
import { ParticipantCleaner } from "../src/handoff/participants.js";
import { HandoffRouter } from "../src/handoff/handoff-router.js";
import { createRouter } from "../src/routes.js";

test("quita a todos al asignar y otra vez después, cuando Chatwoot ya agregó al asesor", async () => {
  let people = [1, 2];
  const cleaner = new ParticipantCleaner({ chatwoot: { async setParticipants(_id, ids) { people = ids; } }, delays: [20, 40] });
  await cleaner.assigned(5); assert.deepEqual(people, []);
  people = [3]; await wait(90); assert.deepEqual(people, []); assert.equal(cleaner.timers.size, 0);
});
test("si Chatwoot falla al quitar participantes, la asignación sigue", async () => {
  const participants = new ParticipantCleaner({ chatwoot: { async setParticipants() { throw new Error("500"); } }, delays: [] });
  const router = new HandoffRouter({ config: { handoff: { enabled: true }, ai: { timezone: "America/Mexico_City" } }, store: { async assign() { return { status: "completed", agent: { id: 1 } }; } }, chatwoot: {}, participants });
  assert.equal((await router.route({ conversationId: 1 })).status, "completed");
});
test("una reasignación a mano en Chatwoot también limpia; otros cambios y otras bandejas no", async () => {
  const cleaned = [], app = express(); app.use(express.json());
  app.use(createRouter({ config: { webhookSecret: "", ai: { timezone: "America/Mexico_City" }, handoff: {}, chatwoot: { inboxId: 6, agentId: 12 }, inspector: {} }, buffer: { enqueue() {} }, participants: { later(id) { cleaned.push(id); } } }));
  const server = app.listen(0); await new Promise(done => server.once("listening", done));
  const hook = body => fetch(`http://127.0.0.1:${server.address().port}/webhook/chatwoot`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "conversation_updated", inbox_id: 6, meta: { assignee: { id: 40 } }, messages: [], ...body }) });
  const changed = [{ updated_at: {} }, { assignee_id: { previous_value: 1, current_value: 40 } }];
  await hook({ id: 1, changed_attributes: changed }); await hook({ id: 2, changed_attributes: [{ label_list: {} }] }); await hook({ id: 3, inbox_id: 9, changed_attributes: changed }); await hook({ id: 4, changed_attributes: null });
  server.close(); assert.deepEqual(cleaned, [1]);
});
