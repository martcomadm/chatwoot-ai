import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AdvisorStore, HandoffRouter } from "../src/handoff/index.js";

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "asesores-"));
const A = { id: 1, name: "Ana" }, B = { id: 2, name: "Beto" }, C = { id: 3, name: "Caro" };
const monday = new Date("2026-08-10T18:00:00Z"), sunday = new Date("2026-08-09T18:00:00Z");

function setup({ defaults = { weekday: [A, B, C] }, fail = new Set(), enabled = true } = {}) {
  const store = new AdvisorStore(path.join(dir(), "advisors.json"), { defaults });
  const calls = [];
  const chatwoot = { async assignConversation(_id, agentId) { calls.push(agentId); if (fail.has(agentId)) throw new Error("Chatwoot 404"); await new Promise(r => setTimeout(r, 3)); return { id: agentId }; } };
  return { store, calls, router: new HandoffRouter({ config: { ai: { timezone: "America/Mexico_City" }, handoff: { enabled } }, store, chatwoot }) };
}
const send = async (router, id, date = monday) => (await router.route({ conversationId: id, date })).agent?.id;

test("reparte por turnos y vuelve a empezar", async () => {
  const { router } = setup();
  const got = []; for (let i = 1; i <= 4; i++) got.push(await send(router, i));
  assert.deepEqual(got, [1, 2, 3, 1]);
});
test("dos chats al mismo tiempo no caen al mismo asesor", async () => {
  const { router } = setup();
  assert.deepEqual((await Promise.all([send(router, 1), send(router, 2), send(router, 3)])).sort(), [1, 2, 3]);
});
test("si Chatwoot rechaza a un asesor, el chat pasa al siguiente", async () => {
  const { router, calls } = setup({ fail: new Set([1]) });
  assert.equal(await send(router, 1), 2);
  assert.deepEqual(calls, [1, 2]);
});
test("si fallan todos, avisa que falló", async () => {
  const { router } = setup({ fail: new Set([1, 2, 3]) });
  assert.equal((await router.route({ conversationId: 1, date: monday })).status, "failed");
});
test("el cliente que regresa vuelve con su asesor si trabaja ese día", async () => {
  const { router, store } = setup();
  await send(router, 1); await send(router, 2);
  assert.equal(await send(router, 1), 1);
  await store.save({ id: 1, name: "Ana", active: false, days: [1] });
  assert.notEqual(await send(router, 1), 1);
});
test("sin asesores ese día no asigna", async () => {
  const { router, calls, store } = setup();
  assert.equal((await router.route({ conversationId: 1, date: sunday })).reason, "no_agents_configured");
  assert.equal(calls.length, 0);
  assert.deepEqual(store.uncoveredDays(), [6, 0]);
});
test("pasa la rotación anterior al panel nuevo sin borrar el archivo viejo", () => {
  const folder = dir(), legacyFile = path.join(folder, "handoff-config.json");
  fs.writeFileSync(legacyFile, JSON.stringify({ groups: { weekday: [A, { ...B, enabled: false }], saturday: [A], sunday: [C] } }));
  const file = path.join(folder, "advisors.json");
  const list = new AdvisorStore(file, { legacyFile }).list();
  assert.deepEqual(list.find(a => a.id === 1).days, [1, 2, 3, 4, 5, 6]);
  assert.equal(list.find(a => a.id === 2).active, false);
  assert.deepEqual(list.find(a => a.id === 3).days, [0]);
  assert.ok(fs.existsSync(legacyFile));
  assert.deepEqual(new AdvisorStore(file).list(), list);
});
test("un archivo dañado se guarda aparte", () => {
  const folder = dir(), file = path.join(folder, "advisors.json");
  fs.writeFileSync(file, "{roto");
  new AdvisorStore(file, { defaults: { sunday: [A] } });
  assert.ok(fs.readdirSync(folder).some(name => name.includes("danado")));
});
