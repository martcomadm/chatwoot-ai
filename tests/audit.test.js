import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AuditService, auditRow, messageView, toMs } from "../src/audit/audit-service.js";
import { ReviewStore } from "../src/audit/review-store.js";
import { MemoryStore } from "../src/memory/memory-store.js";
import { auditRange } from "../src/panel/router.js";

const config = { chatwoot: { agentId: 12, inboxId: 6, accountId: 1, baseUrl: "https://chat" } };
const now = Date.now(), ago = min => Math.floor((now - min * 60000) / 1000);
const conv = (extra = {}) => ({ id: 1, inbox_id: 6, status: "open", created_at: ago(60), last_activity_at: ago(20), waiting_since: 0, meta: { sender: { name: "Luz" }, assignee: { id: 12, name: "IA" } }, last_non_activity_message: { message_type: 1, content: "Hola", sender: { id: 12 }, created_at: ago(20) }, ...extra });
const pamela = { meta: { assignee: { id: 26, name: "Pamela" } } };
const row = (c, extra = {}) => auditRow(c, { config, now, ...extra });
const mine = (...ids) => ({ assignment: id => ids.length === 0 || ids.includes(Number(id)) ? { agent_name: "Pamela", at: new Date(now - 700 * 60000).toISOString() } : null, assignmentsSince: () => (ids.length ? ids : [1]).map(id => ({ conversation_id: id })) });
const files = () => fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));

test("la situación sale de quién tiene el chat en Chatwoot", () => {
  assert.equal(row(conv()).status, "con_mia"); assert.equal(row(conv(pamela)).asesor, "Pamela");
  assert.equal(row(conv({ meta: {} })).status, "sin_asignar"); assert.equal(row(conv({ status: "resolved" })).status, "cerrado");
});
test("avisa si el cliente lleva más de 15 minutos esperando", () => {
  assert.match(row(conv({ waiting_since: ago(40) })).avisos[0], /40 min/);
  assert.deepEqual(row(conv({ waiting_since: ago(5) })).avisos, []); assert.deepEqual(row(conv({ status: "resolved", waiting_since: ago(40) })).avisos, []);
  const old = conv({ last_non_activity_message: { message_type: 0, content: "hola?", created_at: ago(30) } }); delete old.waiting_since;
  assert.match(row(old).avisos[0], /espera respuesta/);
});
test("avisa si el asesor no ha escrito desde que le tocó", () => {
  const memory = { handoff: { status: "completed", assigned_at: new Date(now - 50 * 60000).toISOString() } };
  assert.match(row(conv(pamela), { memory }).avisos[0], /Pamela no ha escrito/);
  assert.deepEqual(row(conv({ ...pamela, last_non_activity_message: { message_type: 1, sender: { id: 26 }, created_at: ago(20) } }), { memory }).avisos, []);
});
test("junta todas las páginas del periodo y se detiene al pasarlo", async () => {
  const pages = [];
  const chatwoot = { async listConversations(page) { pages.push(page); return { data: { payload: Array.from({ length: 25 }, (_, i) => conv({ id: page * 100 + i, last_activity_at: ago(page * 100) })) } }; } };
  const dir = files();
  const service = new AuditService({ advisors: mine(), config, chatwoot, memories: new MemoryStore(path.join(dir, "m.json")), inspectorEvents: { data: {} }, reviews: new ReviewStore(path.join(dir, "r.json")) });
  const [a] = await Promise.all([service.list(now - 250 * 60000), service.list(now - 250 * 60000)]);
  assert.equal(a.items.length, 50); assert.deepEqual(pages, [1, 2, 3]);
});
test("conversación completa por páginas y sin exponer CURP en los datos; otra bandeja no se abre", async () => {
  const dir = files(), memories = new MemoryStore(path.join(dir, "m.json")); await memories.set(1, { nombre: "Luz", curp_recibida: true, curp_valor: "SECRETA" });
  const all = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, content: `m${i + 1}`, message_type: 0, created_at: ago(10) }));
  const chatwoot = { async getConversation(id) { return conv({ inbox_id: id === 1 ? 6 : 9 }); }, async listMessages(_id, before) { return { payload: all.filter(m => !before || m.id < before).slice(-20) }; } };
  const service = new AuditService({ advisors: mine(), config, chatwoot, memories, inspectorEvents: null, reviews: new ReviewStore(path.join(dir, "r.json")) });
  const detail = await service.detail(1);
  assert.deepEqual(detail.mensajes.map(m => m.id), all.map(m => m.id)); assert.equal(detail.incompleto, false); assert.doesNotMatch(JSON.stringify(detail), /SECRETA/);
  await assert.rejects(service.detail(2), /bandeja/);
});
test("distingue cliente, Mía, asesor, nota y sistema", () => {
  const who = m => messageView(m, config).who;
  assert.equal(who({ message_type: 0, sender: { id: 12, type: "contact" } }), "cliente"); assert.equal(who({ message_type: 1, sender: { id: 12 } }), "mia"); assert.equal(who({ message_type: 1, sender: { id: 26 } }), "asesor");
  assert.equal(who({ message_type: 1, private: true, sender: { id: 12 } }), "nota"); assert.equal(who({ message_type: 2 }), "sistema");
  assert.equal(messageView({ message_type: 0, attachments: [{ file_type: "image", data_url: "javascript:alert(1)" }] }, config).archivos[0].url, null);
});
test("guarda la revisión, avisa si hubo mensajes después y se puede quitar", () => {
  const file = path.join(files(), "r.json"), store = new ReviewStore(file);
  store.set(1, { result: "error", note: " pidió dos veces ", activityAt: ago(30) * 1000 });
  const review = new ReviewStore(file).get(1); assert.equal(review.note, "pidió dos veces"); assert.equal(row(conv(), { review }).revision.nuevos, true);
  assert.throws(() => store.set(1, { result: "x" })); store.set(1, { result: null }); assert.equal(new ReviewStore(file).get(1), null);
});
test("fechas de Chatwoot y medianoche de México", () => {
  assert.equal(toMs(1700000000), 1700000000000); assert.equal(toMs("2026-01-01T00:00:00Z"), Date.UTC(2026, 0, 1)); assert.equal(toMs(null), 0);
});
test("fechas: días completos en hora de México, hoy por omisión, y rechaza las inválidas", () => {
  const tz = "America/Mexico_City", iso = q => Object.values(auditRange(q, tz, Date.UTC(2026, 11, 30, 3))).map(t => new Date(t).toISOString().slice(0, 13));
  assert.deepEqual(iso(), ["2026-12-29T06", "2026-12-30T06"]);
  assert.deepEqual(iso({ desde: "2026-11-30", hasta: "2026-12-01" }), ["2026-11-30T06", "2026-12-02T06"]);
  for (const q of [{ desde: "2026-02-31" }, { desde: "x" }, { desde: ["2026-01-01", "a"] }, { desde: "2026-12-05", hasta: "2026-12-01" }]) assert.throws(() => auditRange(q, tz), error => error.status === 400);
});
test("filtra por último mensaje o por fecha de entrada", async () => {
  const dir = files(), items = [conv({ id: 1, created_at: ago(500), last_activity_at: ago(20) }), conv({ id: 2, created_at: ago(300), last_activity_at: ago(290) })];
  const service = new AuditService({ advisors: mine(), config, chatwoot: { async listConversations(page) { return { data: { payload: page === 1 ? items : [] } }; } }, memories: new MemoryStore(path.join(dir, "m.json")), inspectorEvents: null, reviews: new ReviewStore(path.join(dir, "r.json")) });
  const ids = async (...args) => (await service.list(...args)).items.map(i => i.id);
  assert.deepEqual(await ids(now - 400 * 60000, now - 200 * 60000), [2]);
  assert.deepEqual(await ids(now - 600 * 60000, now - 400 * 60000, "creado"), [1]);
});
test("solo aparecen los chats que asignó Mía y los que trae; los anteriores y los ajenos no", async () => {
  const dir = files(), memories = new MemoryStore(path.join(dir, "m.json"));
  await memories.set(3, { nombre: "En proceso" });
  memories.data["4"] = { nombre: "De la versión anterior", actualizado_en: new Date(now).toISOString(), handoff: { status: "completed" } };
  const items = [conv({ id: 1, ...pamela }), conv({ id: 2, ...pamela }), conv({ id: 3 }), conv({ id: 4 }), conv({ id: 5, meta: {} })];
  let calls = 0;
  const make = (advisors, mem = memories) => new AuditService({ config, advisors, memories: mem, chatwoot: { async listConversations(page) { calls += 1; return { data: { payload: page === 1 ? items : [] } }; }, async getConversation(id) { return items.find(i => i.id === id); }, async listMessages() { return { payload: [] }; } }, inspectorEvents: null, reviews: new ReviewStore(path.join(dir, "r.json")) });
  const service = make(mine(1));
  assert.deepEqual((await service.list(now - 60 * 60000)).items.map(i => i.id).sort(), [1, 3]);
  for (const id of [2, 4, 5]) await assert.rejects(service.detail(id), /no lo asignó/);
  assert.equal((await service.detail(1)).asignado_a, "Pamela");
  calls = 0;
  const empty = make({ assignment: () => null, assignmentsSince: () => [] }, new MemoryStore(path.join(dir, "x.json")));
  assert.deepEqual((await empty.list(0)).items, []); assert.equal(calls, 0);
});
