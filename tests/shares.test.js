import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AdvisorStore, HandoffRouter } from "../src/handoff/index.js";

const DAYS = [0, 1, 2, 3, 4, 5, 6];
async function setup({ share = { percent: 50, directo: true, fijo: true }, pool = [2, 3], online = null } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "share-")), "a.json"), store = new AdvisorStore(file);
  await store.save({ id: 1, name: "Adjutor", active: true, days: DAYS, ...share });
  for (const id of pool) await store.save({ id, name: `A${id}`, active: true, days: DAYS });
  const live = { online };
  const router = new HandoffRouter({ config: { ai: { timezone: "America/Mexico_City" }, handoff: { enabled: true } }, store, chatwoot: { async assignConversation(_c, id) { return { id }; } }, presence: { async available() { return live.online; } } });
  // Llega un chat: se decide y se asigna.
  let next = 1;
  const arrive = async (conversationId = next++) => { const advisor = await router.arrive({ conversationId }); return (await router.route({ conversationId, reserved: advisor?.id || 0, only: Boolean(advisor?.directo) })).agent?.id; };
  return { store, router, arrive, live, file };
}
const many = async (fn, n) => { const out = []; for (let i = 0; i < n; i++) out.push(await fn()); return out; };
const count = (list, id) => list.filter(x => x === id).length;

test("50%: uno sí y uno no; el resto por turno y él no entra al turno", async () => {
  const { arrive } = await setup(); assert.deepEqual(await many(arrive, 8), [1, 2, 1, 3, 1, 2, 1, 3]);
});
test("también es exacto si llegan muchos a la vez y con otros porcentajes", async () => {
  const a = await setup(), got = await Promise.all(Array.from({ length: 100 }, () => a.arrive())); assert.equal(count(got, 1), 50); assert.equal(count(got, 2), 25);
  const b = await setup({ share: { percent: 30, directo: true, fijo: true } }); await b.store.save({ id: 4, name: "Otro", active: true, days: DAYS, percent: 20, directo: true, fijo: true });
  const mixed = await many(b.arrive, 100); assert.deepEqual([1, 4].map(id => count(mixed, id)), [30, 20]);
});
test("recibe aunque no esté Disponible, y no se vigila ni se le quita", async () => {
  const s = await setup({ online: new Set([2]) }); assert.deepEqual(await many(s.arrive, 4), [1, 2, 1, 2]); assert.deepEqual(s.store.watched().map(w => w.agent_id), [2, 2]);
});
test("sin la opción fija, si no está Disponible su parte va por turno y no se acumula", async () => {
  const s = await setup({ share: { percent: 50, directo: true, fijo: false }, online: new Set([2, 3]) }); assert.equal(count(await many(s.arrive, 10), 1), 0);
  s.live.online = new Set([1, 2, 3]); assert.equal(count(await many(s.arrive, 10), 1), 5);
});
test("no recibe los chats que se le quitan a otros", async () => {
  const s = await setup(); await s.arrive(); assert.equal(await s.arrive(), 2); assert.equal((await s.router.next({ conversationId: 2 })).agent.id, 3); assert.equal((await s.router.next({ conversationId: 2 })).reason, "no_more_advisors");
});
test("si nadie del turno está Disponible, sus chats esperan y no se van al de porcentaje", async () => {
  const s = await setup({ online: new Set() }); assert.deepEqual(await many(s.arrive, 4), [1, undefined, 1, undefined]); assert.equal(await s.router.hasAdvisor(), false);
});
test("si es el único que trabaja ese día, recibe todo", async () => { const s = await setup({ pool: [] }); assert.deepEqual(await many(s.arrive, 3), [1, 1, 1]); });
test("un cliente que ya tenía asesor no cuenta como chat nuevo", async () => { const s = await setup(); await s.arrive(); await s.arrive(); assert.equal(await s.router.arrive({ conversationId: 2 }), null); assert.equal((await s.router.route({ conversationId: 2 })).agent.id, 2); });
test("valida la suma, se guarda y un cambio de días no borra el porcentaje", async () => {
  const s = await setup({ share: { percent: 60 } }); await assert.rejects(s.store.save({ id: 2, name: "A2", active: true, days: DAYS, percent: 50 }), /Quedan 40%/);
  for (const percent of [-1, 101, 1.5, "x"]) await assert.rejects(s.store.save({ id: 1, active: true, days: DAYS, percent }));
  await s.store.save({ id: 1, active: true, days: [1] }); assert.equal(new AdvisorStore(s.file).list()[0].percent, 60);
});
