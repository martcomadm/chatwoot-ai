import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AdvisorPresence, AdvisorStore, HandoffRouter } from "../src/handoff/index.js";

const DAYS = [0, 1, 2, 3, 4, 5, 6];
async function setup(states, { enabled = true } = {}) {
  const store = new AdvisorStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pres-")), "a.json"));
  for (const id of [1, 2, 3]) await store.save({ id, name: `A${id}`, active: true, days: DAYS });
  const live = { states, calls: 0, time: 0 };
  const chatwoot = { async listAgents() { live.calls += 1; if (!live.states) throw new Error("500"); return Object.entries(live.states).map(([id, availability_status]) => ({ id: Number(id), availability_status })); }, async assignConversation(_id, id) { return { id }; } };
  const presence = new AdvisorPresence({ chatwoot, enabled: () => enabled, now: () => live.time });
  return { store, live, presence, router: new HandoffRouter({ config: { ai: { timezone: "America/Mexico_City" }, handoff: { enabled: true } }, store, chatwoot, presence }) };
}
test("solo asigna a quien está Disponible", async () => {
  const { router } = await setup({ 1: "offline", 2: "busy", 3: "online" });
  assert.equal((await router.route({ conversationId: 1 })).agent.id, 3); assert.equal((await router.route({ conversationId: 2 })).agent.id, 3); assert.equal(await router.hasAdvisor(), true);
});
test("si nadie está Disponible espera, y asigna cuando alguien se conecta", async () => {
  const { router, live } = await setup({ 1: "offline", 2: "busy", 3: "offline" });
  assert.equal((await router.route({ conversationId: 1 })).reason, "no_agents_available"); assert.equal(await router.hasAdvisor(), false); assert.equal(live.calls, 1);
  live.states = { 1: "offline", 2: "online", 3: "offline" }; live.time = 16000; assert.equal(await router.hasAdvisor(), true); assert.equal((await router.route({ conversationId: 1 })).agent.id, 2);
});
test("al cambiar de asesor también busca a uno Disponible", async () => {
  const { router, live } = await setup({ 1: "online", 2: "offline", 3: "online" });
  assert.equal((await router.route({ conversationId: 1 })).agent.id, 1); assert.equal((await router.next({ conversationId: 1 })).agent.id, 3); assert.equal((await router.next({ conversationId: 1 })).reason, "no_more_advisors");
  live.states[2] = "online"; live.time = 16000; assert.equal((await router.next({ conversationId: 1 })).agent.id, 2);
});
test("un cliente que regresa no cae con su asesor si está desconectado", async () => {
  const { router, live } = await setup({ 1: "online", 2: "online", 3: "offline" }); await router.route({ conversationId: 1 }); live.states[1] = "offline"; live.time = 16000; assert.equal((await router.route({ conversationId: 1 })).agent.id, 2);
});
test("si Chatwoot falla o la opción está apagada, asigna como antes", async () => {
  assert.equal((await (await setup(null)).router.route({ conversationId: 1 })).agent.id, 1); assert.equal((await (await setup({ 1: "offline" }, { enabled: false })).router.route({ conversationId: 1 })).agent.id, 1);
  assert.equal((await (await setup({ 1: undefined, 2: undefined })).router.route({ conversationId: 1 })).agent.id, 1);
});
