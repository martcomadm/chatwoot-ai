import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AdvisorStore, AdvisorWatch, HandoffRouter, ParticipantCleaner } from "../src/handoff/index.js";
import { buildStats } from "../src/stats/service-stats.js";
import { buildPerformance } from "../src/stats/performance.js";

const MIN = 60000, DAYS = [0, 1, 2, 3, 4, 5, 6];
async function setup({ names = ["Ana", "Beto", "Caro"], settings = {} } = {}) {
  const store = new AdvisorStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "watch-")), "a.json"));
  for (const [i, name] of names.entries()) await store.save({ id: i + 1, name, active: true, days: DAYS });
  const config = { ai: { timezone: "America/Mexico_City" }, handoff: { enabled: true }, chatwoot: { agentId: 12 } };
  const state = { assignee: null, status: "open", messages: [], notes: [], participants: null, reads: 0, reject: new Set() };
  const chatwoot = {
    async getConversation() { state.reads += 1; return { status: state.status, meta: { assignee: { id: state.assignee } } }; },
    async assignConversation(_id, agent) { if (state.reject.has(agent)) throw new Error("404"); state.assignee = agent; return { id: agent }; },
    async sendMessage(_id, text, priv) { state.notes.push([text, priv]); }, async setParticipants(_id, ids) { state.participants = ids; },
  };
  const router = new HandoffRouter({ config, store, chatwoot, participants: new ParticipantCleaner({ chatwoot, delays: [] }) });
  const processor = { exclusive: (_id, fn) => fn(), async record() {}, attempt: (_id, _label, fn) => fn() };
  const values = { from: 0, to: 24, days: DAYS, target: 5, rotar: true, ...settings };
  const watch = new AdvisorWatch({ config, store, router, chatwoot, processor, memories: { async merge() {} }, audit: { async messages() { return { messages: state.messages }; } }, settings: () => values });
  await router.route({ conversationId: 1 });
  return { store, state, values, at: () => Date.parse(store.assignment(1).at), run: minutes => watch.run(Date.parse(store.assignment(1).at) + minutes * MIN) };
}

test("a los 5 minutos sin respuesta pasa al siguiente y quita participantes", async () => {
  const s = await setup(); await s.run(4); assert.equal(s.state.assignee, 1); assert.equal(s.state.reads, 0);
  await s.run(5); assert.equal(s.state.assignee, 2); assert.deepEqual(s.state.participants, []); assert.match(s.state.notes[0][0], /Ana no contestó en 5 min.*Beto/); assert.equal(s.state.notes[0][1], true);
  assert.deepEqual(s.store.assignment(1).turnos.map(t => t.nombre), ["Ana"]);
});
test("si el asesor ya contestó, no se mueve", async () => {
  const s = await setup(); s.state.messages = [{ message_type: 1, created_at: Math.floor(s.at() / 1000), sender: { id: 1 } }]; await s.run(6); assert.equal(s.state.assignee, 1); assert.deepEqual(s.store.watched(), []);
});
test("mensajes de Mía, del cliente y notas internas no cuentan como respuesta", async () => {
  const s = await setup(), created_at = Math.floor(s.at() / 1000) + 60;
  s.state.messages = [{ message_type: 1, created_at, sender: { id: 12 } }, { message_type: 0, created_at }, { message_type: 1, private: true, created_at, sender: { id: 1 } }]; await s.run(6); assert.equal(s.state.assignee, 2);
});
test("respeta chats cerrados, pospuestos o movidos a mano", async () => {
  for (const change of [{ status: "resolved" }, { status: "snoozed" }, { assignee: 40 }, { assignee: null }]) { const s = await setup(); Object.assign(s.state, change, { participants: null }); await s.run(6); assert.equal(s.state.participants, null); assert.deepEqual(s.store.watched(), []); }
});
test("da una sola vuelta y avisa una vez", async () => {
  const s = await setup({ names: ["Ana", "Beto"] }); await s.run(5); await s.run(6); await s.run(12); await s.run(30);
  assert.equal(s.state.assignee, 2); assert.equal(s.state.notes.filter(([t]) => t.includes("no hay otro asesor")).length, 1);
  await s.store.save({ id: 3, name: "Caro", active: true, days: DAYS }); await s.run(40); assert.equal(s.state.assignee, 3);
});
test("si Chatwoot rechaza al siguiente, prueba con otro", async () => { const s = await setup(); s.state.reject.add(2); await s.run(5); assert.equal(s.state.assignee, 3); });
test("fuera del horario de atención no corre el tiempo", async () => {
  const s = await setup(); const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", hour: "2-digit", hourCycle: "h23" }).format(new Date(s.at())));
  Object.assign(s.values, hour < 12 ? { from: 14, to: 24 } : { from: 0, to: 8 }); await s.run(20); assert.equal(s.state.assignee, 1); assert.equal(s.state.reads, 0);
});
test("se puede apagar y no toca asignaciones de versiones anteriores", async () => {
  const off = await setup({ settings: { rotar: false } }); await off.run(30); assert.equal(off.state.assignee, 1);
  const old = await setup(); delete old.store.state.assignments["1"].watch; await old.run(30); assert.equal(old.state.assignee, 1);
});
test("las estadísticas cobran el chat perdido a quien no contestó", () => {
  const t0 = Date.UTC(2026, 11, 28, 18), settings = { from: 0, to: 24, days: DAYS, target: 5 };
  const chat = { id: 1, status: "asignado", asignado: t0, turno_desde: t0 + 5 * MIN, turnos: [{ id: 1, nombre: "Ana", desde: t0, hasta: t0 + 5 * MIN }], asignado_id: 2, asignado_a: "Beto", asesor_id: 2, etiquetas: [], mensajes: [[t0 + 7 * MIN, "a", 2, 0]] };
  const options = { settings, timezone: "America/Mexico_City", now: t0 + 20 * MIN }, s = buildStats([chat], options), p = buildPerformance([chat], options);
  assert.deepEqual([s.asignados, s.cumplen, s.medibles, s.cambios], [1, 0, 1, 1]);
  const of = (list, id) => list.find(a => a.id === id);
  assert.deepEqual([of(s.asesores, 1).perdidos, of(s.asesores, 1).cumplen, of(s.asesores, 2).cumplen, of(s.asesores, 2).primera.mediana], [1, 0, 1, 2 * MIN]);
  assert.equal(of(p.asesores, 1).perdidos, 1); assert.match(of(p.asesores, 1).areas[0].titulo, /Se le quitaron 1 chat/); assert.equal(of(p.asesores, 2).cumple, 1);
});
