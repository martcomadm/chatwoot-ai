import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { CaseStore } from "../src/operations/customer-service/case-store.js";
import { CustomerService, UNATTENDED_MINUTES } from "../src/operations/customer-service/customer-service.js";

// 9-dic: Atención a Clientes recibe alertas de casos sin atender (siguen en "Nuevo") después de 10 minutos, y la
// lista se puede ordenar por más antiguos y filtrar por la persona asignada. Datos ficticios.
function setup(people = [{ username: "ana", name: "Ana", active: true, areas: ["atencion"], chatwoot_agent_id: 41 }]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac-unatt-"));
  const store = new CaseStore(path.join(dir, "cases.json"));
  const users = { list: () => [...people, { username: "sofi", name: "Sofi", active: true, areas: ["supervision"] }] };
  const notices = [];
  const service = new CustomerService({ store, users, chatwoot: { async assignConversation() {} }, notifier: { async notify(n) { notices.push(n); } }, autoCases: false, unattendedAlerts: true });
  return { store, service, notices };
}
const MIN = 60 * 1000;

test("caso en 'Nuevo' por más de 10 minutos → alerta a su responsable y a Supervisión; una sola vez cada 30 min", async () => {
  const { store, service, notices } = setup();
  assert.equal(UNATTENDED_MINUTES, 10);
  const c = await service.openCase({ conversation_id: 801, kind: "escalated", reason: "Duda de su pago", customer: { nombre: "Marta Ficticia" } });
  notices.length = 0;
  const t0 = Date.parse(c.assignee.assigned_at);
  assert.equal(await service.checkUnattended(t0 + 9 * MIN), 0);
  assert.equal(await service.checkUnattended(t0 + 11 * MIN), 1);
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0].to.sort(), ["ana", "sofi"]);
  assert.match(notices[0].title, /sin atender/i);
  assert.match(notices[0].body, /Marta Ficticia.*11 min/);
  assert.equal(await service.checkUnattended(t0 + 20 * MIN), 0, "no repite antes de 30 min");
  assert.equal(await service.checkUnattended(t0 + 42 * MIN), 1, "repite a los 30 min");
  assert.equal(store.get(c.case_id).unattended_alerts, 2);
});

test("en cuanto lo toman (Atendiendo) ya no hay alerta; sin responsable avisa a todo Atención y Supervisión", async () => {
  const { service, notices } = setup();
  const c = await service.openCase({ conversation_id: 802, kind: "escalated", reason: "x" });
  service.setStatus(c.case_id, "in_progress", { by: { username: "ana" } });
  notices.length = 0;
  assert.equal(await service.checkUnattended(Date.now() + 60 * MIN), 0);
  const empty = setup([]);
  await empty.service.openCase({ conversation_id: 803, kind: "escalated", reason: "y" });
  empty.notices.length = 0;
  assert.equal(await empty.service.checkUnattended(Date.now() + 15 * MIN), 1);
  assert.deepEqual(empty.notices[0].to, ["sofi"]);
});

test("fuera de horario no se alerta", async () => {
  const { service } = setup();
  await service.openCase({ conversation_id: 804, kind: "escalated", reason: "z" });
  service.isOpen = () => false;
  assert.equal(await service.checkUnattended(Date.now() + 15 * MIN), 0);
});

test("lista: sin atender, más antiguos y filtro por persona asignada", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /\["unattended", `Sin atender \+10 min/);
  assert.match(ui, /data-case-sort/);
  assert.match(ui, /\["oldest", "Más antiguos"\]/);
  assert.match(ui, /data-case-agent/);
});

test("10-dic: la alarma de casos sin atender está desactivada por defecto", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac-off-"));
  const notices = [];
  const service = new CustomerService({ store: new CaseStore(path.join(dir, "cases.json")), users: { list: () => [{ username: "ana", name: "Ana", active: true, areas: ["atencion"] }] }, chatwoot: { async assignConversation() {} }, notifier: { async notify(n) { notices.push(n); } }, autoCases: false });
  await service.openCase({ conversation_id: 805, kind: "escalated", reason: "z" });
  notices.length = 0;
  assert.equal(await service.checkUnattended(Date.now() + 60 * MIN), 0);
  assert.equal(notices.length, 0);
});
