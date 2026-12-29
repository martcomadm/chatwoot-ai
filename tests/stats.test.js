import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildStats, compact, elapsed, isCourtesy, localClock, percentile, waits } from "../src/stats/service-stats.js";
import { StatsService, cleanSettings } from "../src/stats/stats-service.js";

const tz = "America/Mexico_City", MIN = 60000, settings = { from: 9, to: 18, days: [1, 2, 3, 4, 5], target: 15 };
const at = (h, m = 0, day = 28) => Date.UTC(2026, 11, day, h + 6, m); // 28-dic-2026 es lunes
const chat = (mensajes, extra = {}) => ({ id: 1, status: "asignado", asignado: at(10, 5), asignado_id: 26, asignado_a: "Pamela", asesor: "Pamela", kind: "datos", completo: true, necesidad: "Servicio médico, AFORE", mensajes, ...extra });
const base = [[at(10), "c", 0, 0], [at(10) + 8000, "m", 12, 0], [at(10, 4), "c", 0, 0], [at(10, 5), "m", 12, 0]];
const build = (chats, extra = {}) => buildStats(chats, { settings, timezone: tz, now: at(12), ...extra });

test("mide a Mía, la asignación y la primera respuesta del asesor", () => {
  const s = build([chat([...base, [at(10, 15), "a", 26, 0], [at(10, 20), "c", 0, 0], [at(10, 50), "a", 26, 0], [at(11), "c", 0, 1]])]);
  assert.deepEqual([s.mia.mediana, s.mia.p90, s.asignacion.mediana, s.primera.mediana, s.siguientes.mediana], [8000, MIN, 5 * MIN, 10 * MIN, 30 * MIN]);
  assert.deepEqual([s.cumplen, s.medibles, s.esperando.length], [1, 1, 0]);
  assert.equal(s.asesores[0].siguientes.mediana, 30 * MIN); assert.equal(s.distribucion[1].n, 1); assert.equal(s.calor[1][10], 3);
  assert.deepEqual(s.necesidades.map(n => n.label), ["Servicio médico", "AFORE"]);
});
test("el que no contesta cuenta en contra al pasar la meta, no antes", () => {
  let s = build([chat(base)]); assert.deepEqual([s.sin_contestar, s.cumplen, s.medibles, s.primera.mediana], [1, 0, 1, null]); assert.equal(s.esperando[0].espera, 115 * MIN);
  s = build([chat(base)], { now: at(10, 10) }); assert.deepEqual([s.sin_contestar, s.medibles], [1, 0]);
});
test("un mensaje de Mía o de otro bot no cuenta como respuesta del asesor", () => {
  assert.equal(build([chat([...base, [at(10, 6), "m", 12, 0], [at(10, 7), "b", 0, 0]])]).contestados, 0);
});
test("solo horario de atención descuenta la noche y el fin de semana", () => {
  const clock = localClock(tz);
  assert.equal(elapsed(at(17, 50), at(9, 10, 29), settings, clock), 20 * MIN);
  assert.equal(elapsed(at(17, 0, 25), at(10, 0, 28), settings, clock), 120 * MIN);
  const night = chat([[at(20), "c", 0, 0], [at(9, 5, 29), "a", 26, 0]], { asignado: at(20, 1) });
  assert.equal(build([night], { now: at(12, 0, 29) }).cumplen, 0); assert.equal(build([night], { now: at(12, 0, 29), onlyHours: true }).cumplen, 1);
});
test("clientes esperando: cuenta desde su primer mensaje sin respuesta e ignora cortesías", () => {
  assert.deepEqual(waits([[1, "c", 0, 1], [2, "c", 0, 0], [3, "c", 0, 0]]), [{ start: 2, end: null }]);
  for (const t of ["Gracias", "ok 👍", "Muchas gracias, buenas tardes", "👍"]) assert.ok(isCourtesy(t), t);
  for (const t of ["gracias, ¿cuánto cuesta?", "sigo esperando", "hola", "si?"]) assert.ok(!isCourtesy(t), t);
  assert.equal(build([chat([...base, [at(11), "c", 0, 0]], { status: "cerrado" })]).esperando.length, 0);
});
test("lo de hace más de un día antes de asignar no se mezcla", () => {
  assert.equal(build([chat([[at(10, 0, 1), "c", 0, 0], [at(12, 0, 1), "a", 5, 0], ...base])]).mensajes_cliente, 2);
});
test("notas, actividad y plantillas no son respuestas", () => {
  const m = { created_at: 1700000000, sender: { id: 26 } };
  assert.equal(compact({ ...m, message_type: 1, private: true }, 12), null); assert.equal(compact({ ...m, message_type: 2 }, 12), null); assert.equal(compact({ ...m, message_type: 3 }, 12), null);
  assert.deepEqual(compact({ ...m, message_type: 1 }, 12), [1700000000000, "a", 26, 0]); assert.equal(compact({ ...m, message_type: 1, sender: { id: 12 } }, 12)[1], "m");
});
test("sin datos no inventa ceros", () => { const s = build([]); assert.equal(s.primera.mediana, null); assert.equal(percentile([], .5), null); assert.equal(percentile([1, 2, 3, 4], .5), 2); });
test("lee cada chat una vez, vuelve a leer si cambió y no guarda textos", async () => {
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stats-")), "s.json");
  const row = { id: 1, status: "asignado", asignado: at(10, 5), asignado_id: 26, asignado_a: "Pamela", actividad: Date.now(), datos_completos: true };
  let reads = 0, fail = false;
  const audit = { async list() { return { items: [{ ...row }], truncated: false }; }, async messages() { reads += 1; if (fail) throw new Error("x"); return { messages: [{ message_type: 0, content: "SECRETO", created_at: at(10) / 1000 }] }; } };
  const make = () => new StatsService({ config: { ai: { timezone: tz, startHour: 7, endHour: 22 }, chatwoot: { agentId: 12 } }, memories: { data: { 1: { handoff: { kind: "pago" } } } }, audit, filePath });
  const service = make();
  const first = await service.get(0, Infinity, false); await service.get(0, Infinity, false);
  assert.equal(reads, 1); assert.equal(first.motivos[0].label, "pago"); assert.equal(first.pendientes, 0);
  service.setSettings({ ...settings, target: 30 }); assert.doesNotMatch(fs.readFileSync(filePath, "utf8"), /SECRETO/); assert.equal(make().settings.target, 30);
  row.actividad += 5; fail = true; const third = await service.get(0, Infinity, false); assert.equal(reads, 2); assert.equal(third.sin_leer, 1); assert.equal(third.asignados, 1);
});
test("valida horario y meta", () => { for (const bad of [{ from: 18, to: 9 }, { days: [] }, { target: 0 }, { to: 25 }]) assert.throws(() => cleanSettings({ ...settings, ...bad })); });
