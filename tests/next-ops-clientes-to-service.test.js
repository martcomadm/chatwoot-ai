import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { CaseStore, CASE_KIND_LABELS } from "../src/operations/customer-service/case-store.js";
import { CustomerService } from "../src/operations/customer-service/customer-service.js";
import { initialBilling } from "../src/operations/client-billing.js";
import { sendClientToService } from "../src/operations/client-billing-service.js";
import { canRunAction } from "../src/operations/access/areas.js";

// 7-dic: desde Clientes se pasa a Atención a Clientes un caso especializado que necesita una llamada.
// El cliente sigue en Clientes (su cobro no se mueve); Atención recibe el caso con el motivo. Datos ficticios.

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cl-at-"));
  const saleStore = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(saleStore);
  let sale = saleStore.create({ conversation_id: 931, customer: { nombre: "Marta Ficticia", telefono: "+5215500000000" }, sale: { plan: "plan_2", precio: 1500, authorized: true } });
  sale = saleStore.update(sale.sale_id, { status: "payment_received", queue: "payment", capture: { ...sale.capture, assigned_to: "ana.captura", assigned_name: "Ana Captura" }, payment: { ...sale.payment, received: true, proof_name: "t" } }, "test.setup");
  sale = workflow.validatePayment(sale.sale_id, { by: "Cobranza" });
  const caseStore = new CaseStore(path.join(dir, "cases.json"));
  const assigned = [];
  const users = { list: () => [{ username: "luis.at", name: "Luis", active: true, areas: ["atencion"], chatwoot_agent_id: 51 }] };
  const chatwoot = { async assignConversation(id, agent) { assigned.push([id, agent]); } };
  const customerService = new CustomerService({ store: caseStore, users, chatwoot, notifier: { async notify() {} }, autoCases: false });
  customerService.isOpen = () => true;
  return { saleStore, workflow, customerService, caseStore, sale, assigned };
}

test("Clientes pasa a Atención a Clientes un caso que necesita llamada; el cliente sigue en Clientes", async () => {
  const { saleStore, workflow, customerService, caseStore, sale, assigned } = setup();
  const user = { username: "ana.captura", name: "Ana Captura", areas: ["captura"] };
  const result = await sendClientToService({ workflow, saleStore, customerService }, { saleId: sale.sale_id, reason: "Tiene semanas duplicadas y hay que explicarle por llamada", user });
  const c = caseStore.get(result.case_id);
  assert.equal(c.kind, "client_call");
  assert.equal(c.sale_id, sale.sale_id);
  assert.match(c.reason, /Clientes.*semanas duplicadas/);
  assert.equal(c.assignee.username, "luis.at");
  assert.deepEqual(assigned, [[931, 51]]);
  const after = saleStore.get(sale.sale_id);
  assert.equal(after.queue, "completed");
  assert.equal(after.billing.next_due, sale.billing.next_due);
  assert.equal(after.billing.service.case_id, c.case_id);
  assert.match(after.billing.service.reason, /semanas duplicadas/);
  assert.ok(CASE_KIND_LABELS.client_call);
});

test("sin motivo no se manda, y solo es para clientes completados", async () => {
  const { saleStore, workflow, customerService, sale } = setup();
  const user = { username: "ana.captura", name: "Ana", areas: ["captura"] };
  await assert.rejects(sendClientToService({ workflow, saleStore, customerService }, { saleId: sale.sale_id, reason: "  ", user }), /motivo|por qué/i);
  const other = saleStore.create({ conversation_id: 932, customer: { nombre: "X" }, sale: { plan: "plan_1", precio: 1100 } });
  await assert.rejects(sendClientToService({ workflow, saleStore, customerService }, { saleId: other.sale_id, reason: "llamada", user }), /completad/i);
});

test("permisos y botón: Captura, Clientes y Supervisión; no Validación", () => {
  for (const areas of [["captura"], ["clientes"], ["supervision"], ["admin"]]) assert.ok(canRunAction({ areas }, "billing/service"), areas.join());
  assert.ok(!canRunAction({ areas: ["validacion"] }, "billing/service"));
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /add\("billing-service", "Pasar a Atención a Clientes \(llamada\)"\)/);
  assert.match(ui, /post\("billing\/service"/);
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.match(router, /salePath\("billing\/service"\)/);
});
