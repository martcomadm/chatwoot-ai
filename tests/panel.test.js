import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { createPanelRouter } from "../src/panel/router.js";
import { UserStore } from "../src/panel/user-store.js";
import { AdvisorPresence, AdvisorStore, PresenceLog } from "../src/handoff/index.js";

async function start(t, { adminToken = "clave", listAgents = async () => [{ id: 12, name: "IA" }, { id: 1, name: "Ana Ruiz" }, { id: 5, name: "Nuevo" }] } = {}) {
  const advisors = new AdvisorStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "panel-")), "a.json"), { defaults: { weekday: [{ id: 1, name: "Ana" }] } });
  const config = { ai: { timezone: "America/Mexico_City" }, handoff: { enabled: true }, inspector: { adminToken }, chatwoot: { agentId: 12, accountId: 1, baseUrl: "https://chat" } };
  const users = new UserStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "users-")), "u.json"), { masterKey: adminToken });
  const audit = { async list() { return { items: [] }; }, async detail() { return {}; }, reviews: { set: (_id, data) => data } }, stats = { async get() { return {}; }, async performance() { return {}; }, setSettings: x => x };
  const app = express(); app.use("/panel", createPanelRouter({ config, advisors, audit, stats, users, presenceLog: new PresenceLog(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "log-")), "l.json")), presence: new AdvisorPresence({ chatwoot: { listAgents } }) }));
  const server = app.listen(0); t.after(() => server.close()); await new Promise(r => server.once("listening", r));
  const raw = (url, options = {}, cookie = "") => fetch(`http://127.0.0.1:${server.address().port}/panel${url}`, { ...options, headers: { "content-type": "application/json", "x-mia-panel": "1", cookie, ...options.headers } });
  const enter = async (usuario, clave) => { const response = await raw("/api/login", { method: "POST", body: JSON.stringify({ usuario, clave }) }); return { status: response.status, set: response.headers.get("set-cookie") || "", cookie: (response.headers.get("set-cookie") || "").split(";")[0], body: await response.json() }; };
  const master = adminToken ? (await enter("", adminToken)).cookie : "";
  return { advisors, users, raw, enter, master, call: (url, options) => raw(url, options, master) };
}
const ROUTES = [["/api/advisors", "GET", "advisors"], ["/api/advisors/1", "DELETE", "advisors"], ["/api/advisors/connections", "GET", "advisors"], ["/api/audit", "GET", "audit"], ["/api/audit/3", "GET", "audit"], ["/api/audit/3/review", "PUT", "audit"], ["/api/stats", "GET", "stats"], ["/api/stats/settings", "PUT", "stats"], ["/api/performance", "GET", "team"], ["/api/users", "GET", "users"], ["/api/users", "POST", "users"], ["/api/users/x", "PUT", "users"], ["/api/users/x", "DELETE", "users"], ["/api/users/x/reset", "POST", "users"]];
test("sin sesión no entrega nada ni deja guardar", async t => {
  const { raw } = await start(t);
  for (const cookie of ["", `mia_sesion=${"a".repeat(64)}`]) for (const [url, method] of [...ROUTES, ["/api/me", "GET"]]) assert.equal((await raw(url, { method }, cookie)).status, 401, url);
  assert.equal((await raw("/api/audit", { headers: { "x-inspector-admin-token": "clave" } })).status, 401);
});
test("cada nivel entra solo a lo suyo", async t => {
  const { raw, enter, users } = await start(t);
  const allowed = { auditor: ["audit"], supervisor: ["advisors", "audit", "stats", "team"], admin: ["advisors", "audit", "stats", "team", "users"] };
  for (const rol of Object.keys(allowed)) {
    const { user, clave } = await users.create({ nombre: rol, usuario: rol, rol });
    const temporary = await enter(rol, clave); assert.equal((await raw("/api/audit", {}, temporary.cookie)).status, 403);
    assert.equal((await raw("/api/me/password", { method: "PUT", body: JSON.stringify({ actual: clave, nueva: "una-clave-larga" }) }, temporary.cookie)).status, 200);
    const { cookie, set } = await enter(rol.toUpperCase(), "una-clave-larga"); assert.match(set, /HttpOnly; SameSite=Strict/);
    for (const [url, method, view] of ROUTES) assert.equal((await raw(url, { method, body: method === "GET" ? undefined : "{}" }, cookie)).status !== 403, allowed[rol].includes(view), `${rol} ${method} ${url}`);
    assert.equal(users.list().find(u => u.id === user.id).temporal, false);
  }
});
test("la revisión guarda quién la hizo y rechaza solicitudes de otras páginas", async t => {
  const { call } = await start(t), options = { method: "PUT", body: JSON.stringify({ result: "bien", by: "Otro" }) };
  assert.equal((await (await call("/api/audit/3/review", options)).json()).revision.by, "Clave maestra");
  assert.equal((await call("/api/audit/3/review", { ...options, headers: { "x-mia-panel": "" } })).status, 403);
});
test("salir cierra la sesión y la cookie es segura detrás de https", async t => {
  const { raw, call } = await start(t); assert.equal((await call("/api/me")).status, 200); await call("/api/logout", { method: "POST" }); assert.equal((await call("/api/me")).status, 401);
  const response = await raw("/api/login", { method: "POST", body: JSON.stringify({ clave: "clave" }), headers: { "x-forwarded-proto": "https" } }); assert.match(response.headers.get("set-cookie"), /; Secure/);
});
test("sin INSPECTOR_ADMIN_TOKEN ni usuarios el panel queda cerrado", async t => { const { enter } = await start(t, { adminToken: "" }); assert.equal((await enter("", "")).status, 401); });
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
});
