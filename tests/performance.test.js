import test from "node:test";
import assert from "node:assert/strict";
import { buildPerformance } from "../src/stats/performance.js";

const MIN = 60000, settings = { from: 9, to: 18, days: [1, 2, 3, 4, 5], target: 15 };
const at = (h, m = 0, day = 28) => Date.UTC(2026, 11, day, h + 6, m);
let id = 0;
const chat = (mensajes, extra = {}) => ({ id: ++id, nombre: `C${id}`, url: "u", status: "asignado", asignado: at(10), asignado_id: 1, asignado_a: "Ana", asesor_id: 1, etiquetas: [], revision: null, mensajes, ...extra });
const quick = (mins, extra = {}, who = 1, base = at(10)) => chat([[base + mins * MIN, "a", who, 0]], { asignado: base, asignado_id: who, asignado_a: who === 1 ? "Ana" : "Beto", asesor_id: who, ...extra });
const build = (chats, extra = {}) => buildPerformance(chats, { settings, timezone: "America/Mexico_City", now: at(17), ...extra });
const titles = a => a.areas.map(x => x.titulo).join(" | ");

test("con pocos chats no evalúa, pero sí avisa lo urgente", () => {
  const [a] = build([quick(60), chat([])]).asesores;
  assert.equal(a.suficientes, false); assert.equal(a.fortalezas.length, 0); assert.equal(a.areas.length, 1); assert.equal(a.areas[0].urgente, true); assert.match(a.areas[0].titulo, /sin primera respuesta/);
});
test("detecta respuesta lenta y en qué parte del día", () => {
  const chats = [1, 2, 3].map(() => quick(5)).concat([1, 2, 3, 4].map(() => quick(50, {}, 1, at(14))));
  const [a] = build(chats).asesores, area = a.areas.find(x => /a tiempo/.test(x.titulo));
  assert.match(area.titulo, /43%/); assert.match(area.detalle, /en la tarde: 50 min, contra 5 min/);
});
test("reconoce lo que hace bien y lo compara con el equipo", () => {
  const { asesores } = build([...Array(6)].flatMap(() => [quick(4), quick(40, {}, 2)]));
  const ana = asesores.find(a => a.id === 1); assert.equal(ana.areas.length, 0); assert.match(ana.fortalezas.join(), /100%.*más rápida.*No tiene clientes/);
});
test("sin seguimiento: solo si no hubo segundo intento y el caso sigue abierto", () => {
  const now = at(12, 0, 30), first = [[at(10, 5), "a", 1, 0]], base = [...Array(5)].map(() => chat(first));
  assert.equal(build(base, { now }).asesores[0].sin_seguimiento, 5); assert.match(titles(build(base, { now }).asesores[0]), /segundo intento/);
  assert.equal(build([chat([...first, [at(15), "a", 1, 0]]), chat(first, { etiquetas: ["venta"] }), chat(first, { status: "cerrado" })], { now }).asesores[0].sin_seguimiento, 0);
});
test("un chat que pasó a otra persona no cuenta en contra", () => {
  const [a] = build([chat([[at(11), "a", 9, 0]], { asesor_id: 9 })]).asesores; assert.deepEqual([a.reasignados, a.medibles, a.sin_contestar, a.mensajes], [1, 0, 0, 0]);
});
test("cliente que espera después de la primera respuesta", () => {
  const [a] = build([chat([[at(10, 5), "a", 1, 0], [at(11), "c", 0, 0]])]).asesores; assert.deepEqual([a.esperando, a.sin_contestar], [1, 0]); assert.equal(a.areas[0].chats[0].nota, "6 h");
});
test("productividad, ventas y auditoría", () => {
  const { asesores: [a], equipo } = build([quick(5, { etiquetas: ["venta"], revision: { result: "error", note: "No dio costos" } }), quick(9), quick(5, {}, 1, at(10, 0, 29))], { now: at(17, 0, 29) });
  assert.deepEqual([a.dias_activos, a.chats_dia, a.mensajes, a.ventas, a.inicio], [2, 1.5, 3, 1, 605]); assert.equal(equipo.ventas, 1); assert.equal(a.areas.find(x => /auditoría/.test(x.titulo)).chats[0].nota, "No dio costos");
});
test("sin chats no falla", () => { const r = build([]); assert.deepEqual(r.asesores, []); assert.equal(r.equipo.cumple, null); });
