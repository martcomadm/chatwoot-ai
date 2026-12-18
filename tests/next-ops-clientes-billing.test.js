import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { initialBilling, billingView, monthWithDay, reminderText } from "../src/operations/client-billing.js";
import { sendPaymentReminder } from "../src/operations/client-billing-service.js";
import { visibleQueues, ACTION_AREAS, extraAreasFor } from "../src/operations/access/areas.js";

// 7-dic: Atención a Clientes ya no da seguimiento a los clientes completados; lo hace Captura en una pestaña
// "Clientes" después de Cobranza: expediente, fecha de pago (día de su primer pago), recordatorios con botón,
// responsable = quien hizo su captura, y el registro del pago de cada mes. Datos ficticios.

function completedSale({ validatedAt = "2026-12-07T18:00:00Z" } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clientes-"));
  const store = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(store);
  let sale = store.create({ conversation_id: 901, customer: { nombre: "Luisa Gómez Ruiz", telefono: "+5215511111111" }, sale: { plan: "plan_1", precio: 1100, authorized: true } });
  sale = store.update(sale.sale_id, { status: "payment_received", queue: "payment", capture: { ...sale.capture, assigned_to: "ana.captura", assigned_name: "Ana Captura" }, validation: { ...sale.validation, approved: true }, validity: { ...sale.validity, confirmed: true, confirmed_at: validatedAt }, payment: { ...sale.payment, received: true, proof_name: "transferencia" } }, "test.setup");
  sale = workflow.validatePayment(sale.sale_id, { by: "Cobranza" });
  // Para fechas fijas en las pruebas: primer pago validado el 7-dic-2026.
  sale = store.update(sale.sale_id, { payment: { ...sale.payment, validated_at: validatedAt }, billing: initialBilling({ ...sale, payment: { ...sale.payment, validated_at: validatedAt } }) }, "test.fix_date");
  return { store, workflow, sale };
}

test("al validar el pago se guardan los datos de cobro (día de su primer pago, responsable = quien hizo su captura)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clientes-v-"));
  const store = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(store);
  let raw = store.create({ conversation_id: 903, customer: { nombre: "Y" }, sale: { plan: "plan_1", precio: 1100 } });
  raw = store.update(raw.sale_id, { status: "payment_received", queue: "payment", capture: { ...raw.capture, assigned_to: "ana.captura", assigned_name: "Ana Captura" }, payment: { ...raw.payment, received: true, proof_name: "t" } }, "test.setup");
  const done = workflow.validatePayment(raw.sale_id, { by: "Cobranza" });
  assert.deepEqual(done.billing, initialBilling(done));
  const { sale } = completedSale();
  assert.equal(sale.queue, "completed");
  assert.equal(sale.billing.due_day, 7);
  assert.equal(sale.billing.next_due, "2027-01-07");
  assert.deepEqual(sale.billing.assignee, { username: "ana.captura", name: "Ana Captura" });
});

test("meses cortos: el día 31 cae en el último día del mes y luego regresa al 31", () => {
  assert.equal(monthWithDay("2027-01-31", 1, 31), "2027-02-28");
  assert.equal(monthWithDay("2027-01-31", 2, 31), "2027-03-31");
  const b = initialBilling({ payment: { validated_at: "2027-01-31T20:00:00Z" } });
  assert.equal(b.next_due, "2027-02-28");
});

test("estado: al corriente, por vencer (3 días o menos) y vencido", () => {
  const sale = { sale: { plan: "plan_1", precio: 1100 }, billing: { due_day: 7, next_due: "2027-01-07", payments: [], reminders: [] } };
  assert.equal(billingView(sale, new Date("2026-12-20T18:00:00Z")).status, "ok");
  assert.equal(billingView(sale, new Date("2027-01-05T18:00:00Z")).status, "due_soon");
  const late = billingView(sale, new Date("2027-01-10T18:00:00Z"));
  assert.equal(late.status, "overdue");
  assert.equal(late.days_to_due, -3);
  // Expedientes completados antes del 7-dic (sin datos de cobro) se calculan del pago validado.
  assert.equal(billingView({ sale: { plan: "plan_2" }, payment: { validated_at: "2026-11-15T18:00:00Z" } }, new Date("2026-12-01T18:00:00Z")).next_due, "2026-12-15");
  // Completados de octubre: se suponen al corriente (próximo día 10 desde hoy), no "vencidos" desde noviembre.
  const old = billingView({ sale: { plan: "plan_1" }, payment: { validated_at: "2026-10-10T18:00:00Z" } }, new Date("2026-12-07T18:00:00Z"));
  assert.equal(old.next_due, "2026-12-10");
  assert.equal(old.status, "due_soon");
});

test("registrar el pago del mes pasa la fecha al mes siguiente y queda en el historial", () => {
  const { workflow, sale } = completedSale();
  assert.throws(() => workflow.registerMonthlyPayment(sale.sale_id, { by: "Ana" }), /comprobante|referencia/);
  const paid = workflow.registerMonthlyPayment(sale.sale_id, { proof_name: "transferencia enero", reference: "REF1", by: "Ana Captura" });
  assert.equal(paid.billing.next_due, "2027-02-07");
  assert.equal(paid.billing.payments.length, 1);
  assert.equal(paid.billing.payments[0].period, "2027-01-07");
  assert.equal(paid.billing.payments[0].amount, 1100);
  assert.ok(paid.events.some(e => e.type === "billing.payment_registered"));
});

test("cambiar el día de pago recalcula la próxima fecha; reasignar responsable", () => {
  const { workflow, sale } = completedSale();
  const changed = workflow.setBillingDay(sale.sale_id, { day: 15, by: "Ana" });
  assert.equal(changed.billing.due_day, 15);
  assert.equal(changed.billing.next_due, "2027-01-15");
  assert.throws(() => workflow.setBillingDay(sale.sale_id, { day: 32 }), /día/);
  const assigned = workflow.assignBilling(sale.sale_id, { username: "beto.captura", name: "Beto Captura", by: "Supervisión" });
  assert.deepEqual(assigned.billing.assignee, { username: "beto.captura", name: "Beto Captura" });
});

test("solo expedientes completados tienen cobro mensual", () => {
  const { store, workflow } = completedSale();
  const open = store.create({ conversation_id: 902, customer: { nombre: "X" }, sale: { plan: "plan_1" } });
  assert.throws(() => workflow.registerMonthlyPayment(open.sale_id, { proof_name: "x" }), /completad/);
});

test("recordatorio con la ventana de 24 h abierta: texto con monto y fecha, como mensaje del equipo", async () => {
  const { store, workflow, sale } = completedSale();
  const sent = []; const merged = [];
  const deps = { workflow, saleStore: store, memories: { get: () => ({}), async merge(id, p) { merged.push(p); } }, chatwoot: { async getConversation() { return { can_reply: true }; }, async sendMessage(id, text) { sent.push(text); } }, templates: { async sendNamed() { throw new Error("no"); } } };
  const result = await sendPaymentReminder(deps, { saleId: sale.sale_id, user: { username: "ana.captura", name: "Ana Captura" }, now: new Date("2027-01-05T18:00:00Z") });
  assert.equal(result.via, "text");
  assert.match(sent[0], /Luisa/);
  assert.match(sent[0], /\$1,100 MXN/);
  assert.match(sent[0], /7 de enero/);
  assert.equal(store.get(sale.sale_id).billing.reminders.length, 1);
  assert.equal(merged[0].team_messages.at(-1).by, "Ana Captura");
});

test("recordatorio fuera de las 24 h: plantilla aprobada elegida (si no elige, no se manda)", async () => {
  const { store, workflow, sale } = completedSale();
  const named = [];
  const deps = { workflow, saleStore: store, memories: { get: () => ({}), async merge() {} }, chatwoot: { async getConversation() { return { can_reply: false }; }, async sendMessage() { throw new Error("fuera de ventana"); } }, templates: { async sendNamed(id, name) { named.push(name); return { sent: true, name }; } } };
  await assert.rejects(sendPaymentReminder(deps, { saleId: sale.sale_id, user: { name: "Ana" } }), /plantilla/);
  const result = await sendPaymentReminder(deps, { saleId: sale.sale_id, user: { name: "Ana" }, template: "seguimientocobro1" });
  assert.equal(result.via, "template");
  assert.deepEqual(named, ["seguimientocobro1"]);
  await assert.rejects(sendPaymentReminder(deps, { saleId: sale.sale_id, user: { name: "Ana" }, template: "planes" }), /plantilla/);
});

test("Captura ve los completados, tiene la pestaña Clientes y las acciones de cobro mensual", () => {
  assert.ok(visibleQueues({ areas: ["captura"] }).includes("completed"));
  assert.ok(!visibleQueues({ areas: ["validacion"] }).includes("completed"));
  assert.deepEqual(extraAreasFor({ areas: ["captura"] }).map(a => a.key), ["clientes"]);
  assert.deepEqual(extraAreasFor({ areas: ["supervision"] }).map(a => a.key), ["clientes"]);
  assert.deepEqual(extraAreasFor({ areas: ["atencion"] }), []);
  for (const action of ["billing/remind", "billing/payment", "billing/day", "billing/assign"]) assert.deepEqual(ACTION_AREAS[action], ["captura", "clientes"], action);
});

test("Atención a Clientes ya no recibe el caso de la venta completada", () => {
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /^\s*workflowBridge\.onCompletedSale\s*=/m);
});

test("el aviso al cliente sobre su recordatorio usa el texto, no inventa recargos", () => {
  const text = reminderText({ customer: { nombre: "Luisa" }, sale: { plan: "plan_2", precio: 1500 }, billing: { due_day: 7, next_due: "2027-01-07", payments: [], reminders: [] } }, new Date("2027-01-10T18:00:00Z"));
  assert.match(text, /venció el 7 de enero/);
  assert.match(text, /\$1,500 MXN/);
  assert.doesNotMatch(text, /recargo/i);
});

test("si un cliente completado escribe, se avisa a su responsable de Clientes (máx. uno cada 10 min)", async () => {
  const { notifyBillingAssignee } = await import("../src/operations/client-billing-service.js");
  const sent = []; const notifier = { async notify(n) { sent.push(n); } }; const cache = new Map();
  const sale = { sale_id: "MART-9", queue: "completed", customer: { nombre: "Luisa" }, billing: { assignee: { username: "ana.captura", name: "Ana" } } };
  await notifyBillingAssignee(notifier, sale, "Ya pagué", { cache, now: 0 });
  await notifyBillingAssignee(notifier, sale, "Aquí el comprobante", { cache, now: 60_000 });
  await notifyBillingAssignee(notifier, sale, "¿Lo recibieron?", { cache, now: 11 * 60_000 });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].to, ["ana.captura"]);
  assert.match(sent[0].url, /area=clientes/);
  assert.equal(await notifyBillingAssignee(notifier, { ...sale, queue: "capture" }, "x", { cache, now: 0 }), false);
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(src, /notifyBillingAssignee\(/);
});

test("aviso a la persona responsable 3 días antes de la fecha de pago (una sola vez por fecha)", async () => {
  const { checkUpcomingPayments } = await import("../src/operations/client-billing-service.js");
  const { store, sale } = completedSale(); // próximo pago: 7-ene-2027, responsable ana.captura
  const sent = []; const notifier = { async notify(n) { sent.push(n); } };
  assert.equal(await checkUpcomingPayments({ saleStore: store, notifier, now: new Date("2027-01-03T16:00:00Z") }), 0, "faltan 4 días");
  assert.equal(await checkUpcomingPayments({ saleStore: store, notifier, now: new Date("2027-01-04T13:00:00Z") }), 0, "7:00 a.m.: todavía no (desde las 9:00)");
  assert.equal(await checkUpcomingPayments({ saleStore: store, notifier, now: new Date("2027-01-04T16:00:00Z") }), 1, "faltan 3 días, 10:00 a.m.");
  assert.equal(await checkUpcomingPayments({ saleStore: store, notifier, now: new Date("2027-01-05T16:00:00Z") }), 0, "ya se avisó para esa fecha");
  assert.deepEqual(sent[0].to, ["ana.captura"]);
  assert.match(sent[0].title, /3 días/);
  assert.match(sent[0].body, /7 de enero/);
  assert.match(sent[0].url, /area=clientes/);
  assert.equal(store.get(sale.sale_id).billing.notified_due, "2027-01-07");
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(src, /checkUpcomingPayments\(/);
});

test("mensaje como Mia desde Clientes: solo dentro de las 24 h; Mia lo toma como su última respuesta", async () => {
  const { sendClientMessage } = await import("../src/operations/client-billing-service.js");
  const { store, workflow, sale } = completedSale();
  const sent = []; const merged = [];
  const deps = { workflow, saleStore: store, memories: { get: () => ({}), async merge(id, p) { merged.push(p); } }, chatwoot: { async getConversation() { return { can_reply: true }; }, async sendMessage(id, text) { sent.push([id, text]); } } };
  await sendClientMessage(deps, { saleId: sale.sale_id, text: "Hola Luisa, ¿pudo realizar su pago?", user: { username: "ana.captura", name: "Ana Captura" } });
  assert.deepEqual(sent, [[901, "Hola Luisa, ¿pudo realizar su pago?"]]);
  assert.equal(merged[0].ultima_respuesta_agente, "Hola Luisa, ¿pudo realizar su pago?");
  await assert.rejects(sendClientMessage(deps, { saleId: sale.sale_id, text: " ", user: {} }), /Escribe/);
  deps.chatwoot.getConversation = async () => ({ can_reply: false });
  await assert.rejects(sendClientMessage(deps, { saleId: sale.sale_id, text: "Hola", user: {} }), /24 h/);
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /add\("billing-message"/);
});
