import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { CaseStore } from "../src/operations/customer-service/case-store.js";
import { CustomerService } from "../src/operations/customer-service/customer-service.js";

// 9-dic: Atención a Clientes agenda una llamada (fecha y hora de CDMX) en el caso; hay una vista "Llamadas
// agendadas" y avisos ese día a las 9:00 y a la hora de la llamada. Datos ficticios.
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "case-call-"));
  const store = new CaseStore(path.join(dir, "cases.json"));
  const users = { list: () => [{ username: "ana", name: "Ana", active: true, areas: ["atencion"], chatwoot_agent_id: 41 }, { username: "beto", name: "Beto", active: true, areas: ["atencion"] }] };
  const notices = [];
  const service = new CustomerService({ store, users, chatwoot: { async assignConversation() {} }, notifier: { async notify(n) { notices.push(n); } }, autoCases: false });
  return { store, service, notices };
}
const at = s => new Date(s); // horas en UTC; CDMX = UTC-6

test("agendar llamada: guarda fecha y hora de CDMX y queda en el historial", async () => {
  const { service } = setup();
  const c = await service.openCase({ conversation_id: 811, kind: "escalated", reason: "Duda de su pensión", customer: { nombre: "Marta Ficticia" } });
  const by = { username: "ana", name: "Ana" };
  assert.throws(() => service.scheduleCall(c.case_id, { date: "2026-12-10", time: "", by }), /fecha y hora/);
  assert.throws(() => service.scheduleCall(c.case_id, { date: "2026-12-08", time: "10:00", by, now: at("2026-12-09T18:00:00Z") }), /ya pasó/);
  const updated = service.scheduleCall(c.case_id, { date: "2026-12-10", time: "11:30", note: "Le explico su cálculo", by, now: at("2026-12-09T18:00:00Z") });
  assert.equal(updated.scheduled_call.at, "2026-12-10T17:30:00.000Z");
  assert.equal(updated.scheduled_call.date, "2026-12-10");
  assert.equal(updated.scheduled_call.time, "11:30");
  assert.equal(updated.scheduled_call.by, "Ana");
  assert.ok(updated.events.some(e => e.type === "case.call_scheduled" && /10-dic.*11:30/.test(e.details.note)));
});

test("avisos: a las 9:00 de ese día y a la hora de la llamada, una sola vez cada uno, a su responsable", async () => {
  const { service, notices } = setup();
  const c = await service.openCase({ conversation_id: 812, kind: "escalated", reason: "x", customer: { nombre: "Marta Ficticia" } });
  service.scheduleCall(c.case_id, { date: "2026-12-10", time: "11:30", by: { username: "ana", name: "Ana" }, now: at("2026-12-09T18:00:00Z") });
  notices.length = 0;
  const owner = c.assignee.username;
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T14:59:00Z")), 0, "8:59 CDMX aún no");
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T15:00:00Z")), 1, "9:00 CDMX");
  assert.deepEqual(notices[0].to, [owner]);
  assert.match(notices[0].title, /Hoy tienes una llamada agendada/);
  assert.match(notices[0].body, /Marta Ficticia a las 11:30/);
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T16:00:00Z")), 0, "no repite");
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T17:30:00Z")), 1, "a la hora");
  assert.match(notices[1].title, /Es hora de la llamada/);
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T17:35:00Z")), 0);
});

test("llamada agendada hoy después de las 9: solo el aviso a la hora; si se marca hecha ya no avisa", async () => {
  const { service, notices } = setup();
  const c = await service.openCase({ conversation_id: 813, kind: "escalated", reason: "x" });
  service.scheduleCall(c.case_id, { date: "2026-12-10", time: "17:00", by: { username: "ana", name: "Ana" }, now: at("2026-12-10T18:00:00Z") });
  notices.length = 0;
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T18:05:00Z")), 0);
  const c2 = await service.openCase({ conversation_id: 814, kind: "escalated", reason: "y" });
  service.scheduleCall(c2.case_id, { date: "2026-12-11", time: "10:00", by: { username: "ana", name: "Ana" }, now: at("2026-12-10T18:00:00Z") });
  service.completeCall(c2.case_id, { note: "Ya le llamé", by: { username: "ana", name: "Ana" } });
  assert.equal(await service.checkScheduledCalls(at("2026-12-10T23:00:00Z")), 1, "la de 813 a su hora");
  assert.equal(await service.checkScheduledCalls(at("2026-12-11T15:00:00Z")), 0, "la de 814 ya se hizo");
  assert.equal(await service.checkScheduledCalls(at("2026-12-11T16:00:00Z")), 0);
});

test("vista Llamadas agendadas y botones", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /\["calls", `Llamadas agendadas/);
  assert.match(ui, /data-case-act="schedule_call"/);
  assert.match(ui, /data-case-act="call_done"/);
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.match(router, /\/operations\/api\/cases\/:id\/schedule-call/);
  assert.match(router, /\/operations\/api\/cases\/:id\/call-done/);
});
