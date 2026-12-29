import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { takeClientChat } from "../src/operations/client-billing-service.js";
import { canRunAction } from "../src/operations/access/areas.js";

// 9-dic: en el expediente de Clientes, "Intervenir chat" asigna la conversación en Chatwoot a quien lo pide para
// que pueda mandar plantillas desde Chatwoot. Datos ficticios.
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cl-int-"));
  const saleStore = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(saleStore);
  let sale = saleStore.create({ conversation_id: 941, customer: { nombre: "Marta Ficticia" }, sale: { plan: "plan_1", precio: 1100, authorized: true } });
  sale = saleStore.update(sale.sale_id, { status: "payment_received", queue: "payment", capture: { ...sale.capture, assigned_to: "ana.captura", assigned_name: "Ana" }, payment: { ...sale.payment, received: true, proof_name: "t" } }, "test.setup");
  sale = workflow.validatePayment(sale.sale_id, { by: "Cobranza" });
  const assigned = []; const notes = [];
  const chatwoot = { async assignConversation(id, agent) { assigned.push([id, agent]); }, async sendMessage(id, text, priv) { if (priv) notes.push(text); } };
  return { saleStore, workflow, sale, chatwoot, assigned, notes };
}

test("Intervenir chat: la conversación se asigna a quien lo pide y queda anotado en el expediente", async () => {
  const { saleStore, workflow, sale, chatwoot, assigned, notes } = setup();
  const user = { username: "beto.clientes", name: "Beto", areas: ["clientes"], chatwoot_agent_id: 64 };
  const r = await takeClientChat({ saleStore, workflow, chatwoot }, { saleId: sale.sale_id, user });
  assert.deepEqual(assigned, [[941, 64]]);
  assert.match(notes[0], /^CLIENTES INTERVINO ESTE CHAT\nResponsable: Beto/);
  assert.match(notes[0], /plantilla/i);
  assert.equal(r.sale.billing.chat_owner.username, "beto.clientes");
  assert.equal(saleStore.get(sale.sale_id).queue, "completed");
  assert.equal(saleStore.get(sale.sale_id).billing.next_due, sale.billing.next_due);
});

test("sin agente de Chatwoot o sin conversación no se puede; solo clientes completados", async () => {
  const { saleStore, workflow, sale, chatwoot } = setup();
  await assert.rejects(takeClientChat({ saleStore, workflow, chatwoot }, { saleId: sale.sale_id, user: { username: "x", areas: ["clientes"] } }), /agente de Chatwoot/);
  const other = saleStore.create({ conversation_id: 942, customer: { nombre: "Y" }, sale: { plan: "plan_1", precio: 1100 } });
  await assert.rejects(takeClientChat({ saleStore, workflow, chatwoot }, { saleId: other.sale_id, user: { username: "b", areas: ["clientes"], chatwoot_agent_id: 64 } }), /completad/i);
});

test("permiso y botón: Captura, Clientes, Supervisión y Admin", () => {
  for (const areas of [["captura"], ["clientes"], ["supervision"], ["admin"]]) assert.ok(canRunAction({ areas }, "billing/intervene"), areas.join());
  assert.ok(!canRunAction({ areas: ["validacion"] }, "billing/intervene"));
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /add\("billing-intervene", "Intervenir chat \(asignármelo\)"/);
  assert.match(ui, /post\("billing\/intervene"/);
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.match(router, /salePath\("billing\/intervene"\)/);
});
