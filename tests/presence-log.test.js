import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PresenceLog } from "../src/handoff/index.js";

const MIN = 60000, H = 60 * MIN, D0 = Date.UTC(2026, 11, 28, 6), day = (n = 0) => ({ fecha: `2026-12-${28 + n}`, dia: 1 + n, desde: D0 + n * 24 * H, hasta: D0 + (n + 1) * 24 * H });
const u = (estado, id = 1) => ({ id, name: `A${id}`, availability_status: estado });
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "log-")), "l.json");
// Revisa cada minuto entre dos horas.
const watch = (log, from, to, estado) => { for (let t = from; t < to; t += MIN) log.record([u(estado)], D0 + t); };

test("registra entrada, salida, tiempos y cambios", () => {
  const log = new PresenceLog(file()); watch(log, 8 * H, 9 * H, "offline"); watch(log, 9 * H, 12 * H, "online"); watch(log, 12 * H, 13 * H, "busy"); watch(log, 13 * H, 14 * H, "offline"); watch(log, 14 * H, 18 * H, "online"); watch(log, 18 * H, 19 * H, "offline");
  const [r] = log.report([day()]);
  assert.deepEqual([r.entrada - D0, r.entrada_exacta, r.salida - D0, r.conectado, r.disponible, r.ocupado, r.desconexiones], [9 * H, true, 18 * H, false, 7 * H, H, 2]); assert.equal(r.tramos.length, 6);
});
test("quien sigue conectado no tiene salida y cruza la medianoche en los dos días", () => {
  const log = new PresenceLog(file()); watch(log, 22 * H, 26 * H, "online"); const [today, before] = log.report([day(), day(1)]);
  assert.deepEqual([before.salida, before.cruza], [null, true]); assert.equal(before.disponible, 2 * H); assert.equal(before.entrada_exacta, false); assert.equal(today.conectado, true); assert.equal(today.salida, null); assert.equal(today.entrada, day(1).desde); assert.equal(today.entrada_exacta, false);
});
test("un rato sin servicio no se cuenta como conectado, y sobrevive al reinicio", () => {
  const filePath = file(); watch(new PresenceLog(filePath), 9 * H, 10 * H, "online"); const log = new PresenceLog(filePath); watch(log, 12 * H, 13 * H, "online");
  const [r] = log.report([day()]); assert.equal(r.disponible, 2 * H - 2 * MIN); assert.equal(r.tramos.length, 2);
  const same = new PresenceLog(filePath); same.record([u("online")], D0 + 13 * H); assert.equal(same.events.length, log.events.length);
});
test("los que no se conectaron solo aparecen si les tocaba trabajar; los quitados no", () => {
  const log = new PresenceLog(file()); for (let t = 9 * H; t < 10 * H; t += MIN) log.record([u("offline"), u("offline", 2), u("online", 3)], D0 + t);
  const rows = log.report([day()], { expected: id => id === 1, hidden: new Set([3]) }); assert.deepEqual(rows.map(r => [r.id, r.entrada]), [[1, null]]);
});
test("un usuario borrado de Chatwoot deja de contar", () => { const log = new PresenceLog(file()); watch(log, 9 * H, 10 * H, "online"); log.record([], D0 + 10 * H); log.record([], D0 + 10 * H + MIN); assert.equal(log.report([day()])[0].disponible, H); });
test("no guarda más de 120 días", () => { const log = new PresenceLog(file()); log.record([u("online")], D0); log.record([u("offline")], D0 + MIN); log.record([u("online")], D0 + 130 * 24 * H); assert.ok(log.events.every(e => e.at >= D0 + MIN)); });
