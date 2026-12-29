import test from "node:test";
import assert from "node:assert/strict";
import { peakHours, teamAdvice } from "../src/stats/team-advice.js";

const MIN = 60000, settings = { from: 9, to: 18, days: [1, 2, 3, 4, 5], target: 15 };
const heat = (hour, n) => Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => d === 1 && h === hour ? n : 0));
const good = { asignados: 20, con_mia: 0, contestados: 20, medibles: 20, cumplen: 19, completos: 19, mensajes_cliente: 0, fuera_horario: 0, calor: heat(0, 0), primera: { n: 20, mediana: 5 * MIN }, mia: { n: 30, mediana: 9000 }, asesores: [], esperando: [], motivos: [], necesidades: [] };
const perf = { equipo: { sin_seguimiento: 0, ventas: 3 }, lento: null };
const run = (stats = {}, team = {}, extra = {}) => teamAdvice({ ...good, ...stats }, { ...perf, equipo: { ...perf.equipo, ...team }, ...extra }, settings);
const text = result => result.items.map(x => `${x.titulo} ${x.detalle}`).join(" | ");

test("si todo va bien no inventa recomendaciones", () => assert.deepEqual(run().items, []));
test("con pocos chats solo avisa lo urgente", () => {
  const r = run({ asignados: 4, cumplen: 0, medibles: 4, completos: 0, esperando: [{ con_asesor: true, espera: 20 * MIN }, { con_asesor: true, espera: 5 * MIN }, { con_asesor: false, espera: 99 * MIN }] }, { ventas: 0 }); assert.equal(r.suficientes, false); assert.equal(r.items.length, 1); assert.equal(r.items[0].urgente, true); assert.match(r.items[0].titulo, /^1 cliente espera/);
});
test("distingue si falla por demora o porque nadie contesta", () => {
  assert.match(text(run({ cumplen: 8, contestados: 18, primera: { n: 18, mediana: 40 * MIN } })), /40%.*demora.*40 min/); assert.match(text(run({ cumplen: 8, contestados: 9 })), /11 de los 12.*sin respuesta/);
});
test("horario lento, diferencias, seguimiento, datos y molestias", () => {
  const t = text(run({ completos: 10, motivos: [{ label: "molestia", n: 4 }], asesores: [{ primera: { n: 6, mediana: 5 * MIN } }, { primera: { n: 6, mediana: 50 * MIN } }, { primera: { n: 1, mediana: 900 * MIN } }] }, { sin_seguimiento: 7, ventas: 0 }, { lento: { label: "en la tarde", slow: 30 * MIN, other: 6 * MIN } }));
  for (const part of [/en la tarde/, /5 min y el más lento en 50 min/, /7 clientes dejaron/, /Solo 50%/, /4 clientes llegaron molestos/, /No hay ventas/]) assert.match(t, part);
});
test("hora fuerte y mensajes fuera de horario", () => {
  assert.deepEqual(peakHours(heat(11, 9)), { from: 9, n: 9, to: 12 }); const t = text(run({ mensajes_cliente: 50, fuera_horario: 15, calor: heat(23, 50) })); assert.match(t, /9 p\.m\. a 12 a\.m\./); assert.match(t, /30% de los mensajes/);
});
