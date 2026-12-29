import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserStore } from "../src/panel/user-store.js";

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "users-")), "u.json");
const is = status => error => error.status === status;

test("no guarda contraseñas ni sesiones legibles y sobrevive a un reinicio", async () => {
  const filePath = file(), store = new UserStore(filePath, { masterKey: "m" }), { clave } = await store.create({ nombre: "Ana", usuario: "Ana", rol: "auditor" });
  const { token } = await store.login({ usuario: "ana", clave }), saved = fs.readFileSync(filePath, "utf8");
  assert.ok(!saved.includes(clave) && !saved.includes(token)); assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
  assert.equal(new UserStore(filePath).session(token).nombre, "Ana"); assert.equal(JSON.stringify(store.list()).includes("hash"), false);
});
test("limita los intentos fallidos, también si llegan juntos", async () => {
  let time = Date.now(); const store = new UserStore(file(), { now: () => time }), { clave } = await store.create({ nombre: "Ana", usuario: "ana", rol: "auditor" });
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => store.login({ usuario: "ana", clave: "mala", ip: "1" })));
  assert.equal(results.filter(r => r.reason.status === 401).length, 6);
  await assert.rejects(store.login({ usuario: "ana", clave, ip: "1" }), is(429)); assert.ok(await store.login({ usuario: "ana", clave, ip: "2" }));
  time += 16 * 60000; assert.ok(await store.login({ usuario: "ana", clave, ip: "1" }));
});
test("la sesión termina a las 12 horas, al desactivar, al eliminar y al cambiar la contraseña", async () => {
  let time = Date.now(); const store = new UserStore(file(), { masterKey: "m", now: () => time });
  const make = async usuario => { const { user, clave } = await store.create({ nombre: usuario, usuario, rol: "auditor" }); return { ...user, clave, token: (await store.login({ usuario, clave })).token }; };
  const a = await make("aaa"), b = await make("bbb"), c = await make("ccc"), d = await make("ddd");
  store.update(a.id, { activo: false }, "x"); assert.equal(store.session(a.token), null); await assert.rejects(store.login({ usuario: "aaa", clave: a.clave }), is(401));
  store.remove(b.id, "x"); assert.equal(store.session(b.token), null);
  await store.reset(c.id); assert.equal(store.session(c.token), null); await assert.rejects(store.login({ usuario: "ccc", clave: c.clave }), is(401));
  const other = (await store.login({ usuario: "ddd", clave: d.clave })).token; await store.changePassword(d.id, { actual: d.clave, nueva: "clave nueva larga" }, d.token);
  assert.ok(store.session(d.token)); assert.equal(store.session(other), null);
  time += 12 * 3600000 + 1; assert.equal(store.session(d.token), null);
});
test("cambiar el nivel se aplica de inmediato y la clave maestra deja de servir si se cambia", async () => {
  const filePath = file(), store = new UserStore(filePath, { masterKey: "m" }), { user, clave } = await store.create({ nombre: "Ana", usuario: "ana", rol: "admin" });
  await store.create({ nombre: "Beto", usuario: "beto", rol: "admin" }); const { token } = await store.login({ usuario: "ana", clave });
  store.update(user.id, { rol: "auditor" }, "x"); assert.deepEqual(store.session(token).vistas, ["audit"]);
  const master = (await store.login({ clave: "m" })).token; assert.equal(new UserStore(filePath, { masterKey: "otra" }).session(master), null);
});
test("siempre queda un administrador y nadie cambia su propio acceso", async () => {
  const store = new UserStore(file()), { user } = await store.create({ nombre: "Ana", usuario: "ana", rol: "admin" });
  for (const fn of [() => store.update(user.id, { rol: "auditor" }, "x"), () => store.update(user.id, { activo: false }, "x"), () => store.remove(user.id, "x"), () => store.remove(user.id, user.id)]) assert.throws(fn, is(400));
});
test("valida usuario, nivel y contraseña", async () => {
  const store = new UserStore(file()), ok = { nombre: "Ana", usuario: "ana", rol: "auditor" }, { user, clave } = await store.create(ok);
  for (const bad of [ok, { ...ok, usuario: "a b c" }, { ...ok, usuario: "ab" }, { ...ok, usuario: "otra", rol: "constructor" }, { ...ok, usuario: "otra", nombre: " " }]) await assert.rejects(store.create(bad), is(400));
  for (const data of [{ actual: "x", nueva: "clave nueva larga" }, { actual: clave, nueva: "corta" }, { actual: clave, nueva: clave }]) await assert.rejects(store.changePassword(user.id, data), is(400));
});
