import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { CaseStore } from "../src/operations/customer-service/case-store.js";
import { CustomerService } from "../src/operations/customer-service/customer-service.js";

// 7-dic: a Atención a Clientes ya no se pasan casos automáticos (cliente que vuelve a escribir, lo que Mia canaliza,
// lo asignado en Chatwoot). Solo los que una persona manda con el botón y las ventas completadas (pago validado).

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac-manual-"));
  const store = new CaseStore(path.join(dir, "cases.json"));
  const users = { list: () => [{ username: "ana", name: "Ana", active: true, areas: ["atencion"], chatwoot_agent_id: 41 }] };
  const chatwoot = { async assignConversation() {}, async listConversations() { return { payload: [{ id: 700, inbox_id: 7, meta: { team: { id: 3 } }, last_activity_at: Math.floor(Date.now() / 1000) }] }; } };
  const service = new CustomerService({ store, users, chatwoot, notifier: { async notify() {} }, autoCases: false });
  return { store, service };
}

test("un cliente con su trámite completado que vuelve a escribir no abre caso solo", async () => {
  const { store, service } = setup();
  assert.equal(await service.customerWrote(600, "Hola, ¿ya quedó mi alta?", { sale: { sale_id: "MART-1", queue: "completed", conversation_id: 600 } }), null);
  assert.equal(store.forConversation(600).length, 0);
});

test("lo asignado en Chatwoot al equipo de Atención no abre casos solo", async () => {
  const { store, service } = setup();
  assert.deepEqual(await service.syncFromChatwoot({ teamId: 3, inboxId: 7 }), { created: 0 });
  assert.equal(store.forConversation(700).length, 0);
});

test("el botón (caso manual) sigue funcionando", async () => {
  const { service } = setup();
  const c = await service.openCase({ conversation_id: 601, kind: "escalated", reason: "Captura: duda de su factura" });
  assert.equal(c.kind, "escalated");
});

test("el servidor ya no conecta lo que Mia canaliza; la venta completada sí sigue pasando a Atención", () => {
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(src, /^\s*workflowBridge\.onCompletedSale\s*=.*kind: "completed_sale"/m);
  assert.doesNotMatch(src, /^\s*processor\.onCustomerServiceCase\s*=/m);
  assert.doesNotMatch(src, /^\s*customerService\.startChatwootSync\(/m);
  assert.match(src, /new CustomerService\(\{[^}]*autoCases: false/);
});
