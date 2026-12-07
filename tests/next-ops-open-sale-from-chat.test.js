import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { openSaleFromChat, canMoveMiaChat, MOVE_TARGETS } from "../src/operations/manual-sale.js";

// 7-dic (#12582): el cliente ya se convenció y hasta pagó, pero seguía en Chats de Mia como "Interesado" sin
// expediente. Botón "Pasar a área": abre el expediente y lo deja en Captura, Validación, Vigencia o Cobranza.
// También sirve para mandar a Captura los casos que Mia no detectó. Datos ficticios.

function setup(memory = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-sale-"));
  const store = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(store);
  const mems = new Map([[501, { nombre: "Juan Pérez", curp_valor: null, sales_cycle: { recommended_plan: "plan_1", stage: "interested" }, ...memory }]]);
  const memories = { get: id => mems.get(Number(id)), async merge(id, patch) { mems.set(Number(id), { ...(mems.get(Number(id)) || {}), ...patch }); } };
  const notes = []; const events = [];
  const chatwoot = { async getConversation() { return { id: 501, meta: { sender: { id: 9, name: "Juan Pérez", phone_number: "+5215500000000" } }, messages: [] }; }, async sendMessage(id, text, priv) { notes.push({ id, text, priv }); } };
  const inspectorEvents = { async record(id, type, data) { events.push({ id, type, data }); } };
  const deps = { workflow, saleStore: store, memories, chatwoot, inspectorEvents };
  return { deps, store, mems, notes, events };
}
const user = { username: "ana", name: "Ana Ruiz", areas: ["captura"] };

test("abre el expediente en Cobranza para un cliente que ya pagó (sin mandarle mensaje al cliente)", async () => {
  const { deps, mems, notes, events } = setup();
  const sale = await openSaleFromChat(deps, { conversationId: 501, target: "payment", plan: "plan_1", reason: "Ya pagó por transferencia el 6-dic", user });
  assert.equal(sale.queue, "payment");
  assert.equal(sale.status, "validity_confirmed");
  assert.equal(sale.sale.plan, "plan_1");
  assert.equal(sale.sale.precio, 1100);
  assert.equal(sale.sale.authorized, true);
  assert.equal(sale.validation.approved, true);
  assert.equal(sale.validity.confirmed, true);
  assert.ok(sale.events.some(e => e.type === "sale.opened_manually" && e.details.reason.includes("Ya pagó")));
  // Mia ya lo trata como cliente en trámite.
  const m = mems.get(501);
  assert.equal(m.sale_id, sale.sale_id);
  assert.equal(m.sales_cycle.authorized, true);
  assert.equal(m.sales_cycle.selected_plan, "plan_1");
  // Queda una nota interna en el chat; al cliente no le llega nada.
  assert.equal(notes.length, 1);
  assert.equal(notes[0].priv, true);
  assert.match(notes[0].text, /Cobranza/);
  assert.ok(events.some(e => e.type === "sale_opened_manually"));
});

test("Captura: casos que Mia no detectó quedan en espera de captura", async () => {
  const { deps } = setup();
  const sale = await openSaleFromChat(deps, { conversationId: 501, target: "capture", plan: "plan_2", reason: "Aceptó por llamada", user });
  assert.equal(sale.queue, "capture");
  assert.equal(sale.status, "waiting_capture");
  assert.equal(sale.sale.precio, 1500);
  assert.equal(sale.validation.approved, false);
});

test("Validación y Vigencia marcan como hechas las etapas anteriores", async () => {
  const a = await openSaleFromChat(setup().deps, { conversationId: 501, target: "validation", plan: "plan_1", reason: "Alta ya hecha", user });
  assert.equal(a.queue, "validation");
  assert.ok(a.capture.completed_at);
  const b = await openSaleFromChat(setup().deps, { conversationId: 501, target: "validity", plan: "plan_1", reason: "Validado por teléfono", user });
  assert.equal(b.queue, "validity");
  assert.equal(b.validation.approved, true);
  assert.equal(b.validity.confirmed, false);
});

test("pide motivo, plan válido y destino válido; no abre un segundo expediente", async () => {
  const { deps } = setup();
  await assert.rejects(openSaleFromChat(deps, { conversationId: 501, target: "payment", plan: "plan_1", reason: " ", user }), /motivo/);
  await assert.rejects(openSaleFromChat(deps, { conversationId: 501, target: "payment", plan: "plan_3", reason: "x", user }), /plan/i);
  await assert.rejects(openSaleFromChat(deps, { conversationId: 501, target: "completed", plan: "plan_1", reason: "x", user }), /área/i);
  const first = await openSaleFromChat(deps, { conversationId: 501, target: "capture", plan: "plan_1", reason: "Aceptó", user });
  await assert.rejects(openSaleFromChat(deps, { conversationId: 501, target: "payment", plan: "plan_1", reason: "Pagó", user }), new RegExp(first.sale_id));
});

test("quién puede: Captura, Atención a Clientes, Supervisión y Admin; no Observador ni Calidad", () => {
  for (const areas of [["captura"], ["atencion"], ["supervision"], ["admin"]]) assert.equal(canMoveMiaChat({ areas }), true, areas.join());
  for (const areas of [["observador"], ["calidad"], ["chats_mia"], ["cobranza"]]) assert.equal(canMoveMiaChat({ areas }), false, areas.join());
  assert.deepEqual(Object.keys(MOVE_TARGETS), ["capture", "validation", "validity", "payment"]);
});

test("Cobranza registra el pago de quien ya pagó sin solicitarle el pago otra vez", async () => {
  const { deps, store } = setup();
  const sale = await openSaleFromChat(deps, { conversationId: 501, target: "payment", plan: "plan_1", reason: "Ya pagó", user });
  const workflow = new SaleWorkflowEngine(store);
  const received = workflow.receivePayment(sale.sale_id, { proof_name: "transferencia 6-dic", reference: "ABC123", by: "Cobranza" });
  assert.equal(received.status, "payment_received");
  assert.equal(received.payment.requested, false);
  assert.equal(workflow.validatePayment(sale.sale_id, { by: "Cobranza" }).status, "completed");
  // La pantalla ofrece "Registrar pago" junto a "Solicitar pago".
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /sale\.status === "validity_confirmed"\) \{[^}]*payment-receive/);
});
