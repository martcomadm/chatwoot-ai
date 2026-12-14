import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { initialBilling } from "../src/operations/client-billing.js";

// 14-dic: en Clientes, "Cambiar día de pago" también permite cambiar el mes del próximo pago. Datos ficticios.

function completedSale() {
  const validatedAt = "2026-12-07T18:00:00Z";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clientes-mes-"));
  const store = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(store);
  let sale = store.create({ conversation_id: 951, customer: { nombre: "Cliente Prueba" }, sale: { plan: "plan_1", precio: 1100, authorized: true } });
  sale = store.update(sale.sale_id, { status: "payment_received", queue: "payment", validation: { ...sale.validation, approved: true }, validity: { ...sale.validity, confirmed: true, confirmed_at: validatedAt }, payment: { ...sale.payment, received: true, proof_name: "transferencia" } }, "test.setup");
  sale = workflow.validatePayment(sale.sale_id, { by: "Cobranza" });
  sale = store.update(sale.sale_id, { payment: { ...sale.payment, validated_at: validatedAt }, billing: initialBilling({ ...sale, payment: { ...sale.payment, validated_at: validatedAt } }) }, "test.fix_date");
  return { store, workflow, sale };
}

test("cambiar día y mes del próximo pago", () => {
  const { store, workflow, sale } = completedSale();
  assert.equal(sale.billing.next_due, "2027-01-07");
  const moved = workflow.setBillingDay(sale.sale_id, { day: 20, month: "2027-03", by: "Ana" });
  assert.equal(moved.billing.due_day, 20);
  assert.equal(moved.billing.next_due, "2027-03-20");
  const event = store.get(sale.sale_id).events?.at(-1) || store.get(sale.sale_id).history?.at(-1);
  if (event) assert.match(JSON.stringify(event), /2027-03-20/);
  // Día 31 en febrero: el último día del mes; el siguiente mes vuelve al 31.
  const feb = workflow.setBillingDay(sale.sale_id, { day: 31, month: "2027-02" });
  assert.equal(feb.billing.next_due, "2027-02-28");
  assert.equal(feb.billing.due_day, 31);
});

test("sin mes se comporta como antes; mes inválido se rechaza", () => {
  const { workflow, sale } = completedSale();
  assert.equal(workflow.setBillingDay(sale.sale_id, { day: 15 }).billing.next_due, "2027-01-15");
  assert.equal(workflow.setBillingDay(sale.sale_id, { day: 15, month: "" }).billing.next_due, "2027-01-15");
  for (const month of ["2027-13", "marzo", "2027-3-1", "1999-01"]) assert.throws(() => workflow.setBillingDay(sale.sale_id, { day: 10, month }), /mes/, month);
});

test("el botón de Clientes pide el mes y lo manda", () => {
  const src = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf('case "billing-day"'), src.indexOf('case "billing-intervene"'));
  assert.match(block, /Cambiar fecha de pago/);
  assert.match(block, /name: "month"/);
  assert.match(block, /post\("billing\/day", \{ day: Number\(data\.day\), month: data\.month/);
});
