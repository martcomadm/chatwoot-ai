import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { createPanelRouter } from "../src/panel/router.js";
import { AdvisorStore } from "../src/handoff/index.js";

async function start(t, { adminToken = "clave", listAgents = async () => [{ id: 12, name: "IA" }, { id: 1, name: "Ana Ruiz" }, { id: 5, name: "Nuevo" }] } = {}) {
  const advisors = new AdvisorStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "panel-")), "a.json"), { defaults: { weekday: [{ id: 1, name: "Ana" }] } });
  const config = { ai: { timezone: "America/Mexico_City" }, handoff: { enabled: true }, inspector: { adminToken }, chatwoot: { agentId: 12, accountId: 1, baseUrl: "https://chat" } };
  const memories = { list: () => [{ id: 3, nombre: "Luz", curp_valor: "SECRETA", actualizado_en: new Date().toISOString(), handoff: {}, intereses: {} }] };
  const app = express(); app.use("/panel", createPanelRouter({ config, memories, advisors, chatwoot: { listAgents }, authorized: req => req.get("x-inspector-admin-token") === adminToken }));
  const server = app.listen(0); t.after(() => server.close()); await new Promise(r => server.once("listening", r));
  return { advisors, call: (url, options = {}) => fetch(`http://127.0.0.1:${server.address().port}/panel${url}`, { ...options, headers: { "content-type": "application/json", "x-inspector-admin-token": "clave", ...options.headers } }) };
}
test("sin clave no entrega nada ni deja guardar", async t => {
  const { call } = await start(t); const headers = { "x-inspector-admin-token": "otra" };
  for (const [url, method] of [["/api/advisors", "GET"], ["/api/chats", "GET"], ["/api/advisors/1", "PUT"]]) assert.equal((await call(url, { method, headers })).status, 401);
});
test("sin INSPECTOR_ADMIN_TOKEN el panel queda cerrado", async t => { const { call } = await start(t, { adminToken: "" }); assert.equal((await call("/api/advisors")).status, 401); });
test("lista a los usuarios de Chatwoot sin la IA y guarda cambios", async t => {
  const { call, advisors } = await start(t);
  const data = await (await call("/api/advisors")).json();
  assert.deepEqual(data.advisors.map(a => a.name), ["Ana Ruiz", "Nuevo"]); assert.deepEqual(data.uncovered, ["sábado", "domingo"]);
  assert.equal((await call("/api/advisors/5", { method: "PUT", body: JSON.stringify({ name: "Nuevo", active: true, days: [0, 6] }) })).status, 200);
  assert.deepEqual(advisors.uncoveredDays(), []);
  assert.equal((await call("/api/advisors/5", { method: "PUT", body: JSON.stringify({ active: true, days: [] }) })).status, 400);
});
test("si Chatwoot no responde, el panel sigue funcionando", async t => {
  const { call } = await start(t, { listAgents: async () => { throw new Error("caído"); } });
  const data = await (await call("/api/advisors")).json(); assert.equal(data.directoryOk, false); assert.equal(data.advisors.length, 1);
});
test("los chats dicen qué falta y no exponen la CURP", async t => {
  const { call } = await start(t); const text = await (await call("/api/chats")).text();
  assert.doesNotMatch(text, /SECRETA/); assert.deepEqual(JSON.parse(text).items[0].faltan, ["necesidad", "edad", "ocupación", "CURP"]);
});
test("quitar a un usuario: deja de recibir chats, queda oculto y se puede regresar", async t => {
  const { call, advisors } = await start(t);
  const find = async id => (await (await call("/api/advisors")).json()).advisors.find(a => a.id === id);
  for (const id of [1, 5]) {
    assert.equal((await call(`/api/advisors/${id}`, { method: "DELETE", body: JSON.stringify({ name: "Nuevo" }) })).status, 200);
    assert.equal((await find(id)).hidden, true);
  }
  assert.deepEqual(advisors.queueFor(1), []);
  await call("/api/advisors/1", { method: "PUT", body: JSON.stringify({ active: false, days: [] }) });
  assert.equal((await find(1)).hidden, false);
  assert.equal((await call("/api/advisors/1", { method: "DELETE", headers: { "x-inspector-admin-token": "otra" } })).status, 401);
});
