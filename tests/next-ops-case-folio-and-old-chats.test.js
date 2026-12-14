import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { MemoryStore } from "../src/memory/memory-store.js";
import { InspectorEventStore } from "../src/inspector/event-store.js";
import { MiaConsole } from "../src/inspector/mia-console.js";
import { caseExpediente } from "../src/operations/customer-service/case-actions.js";

// 14-dic: (1) los casos de Atención a Clientes muestran su número de expediente; (2) en Chats de Mia se pueden
// buscar chats de más de 30 días. Datos ficticios.

test("caso de Atención: número de expediente ligado, o el de su conversación", () => {
  const sales = { "VTA-1": { sale_id: "VTA-1", conversation_id: 70, status: "completed" }, "VTA-2": { sale_id: "VTA-2", conversation_id: 71, status: "cancelled" } };
  const saleStore = { get: id => sales[id] || null, findByConversationId: conv => Object.values(sales).find(s => s.conversation_id === conv) || null };
  assert.deepEqual(caseExpediente({ sale_id: "VTA-1", conversation_id: 99 }, saleStore), { sale_id: "VTA-1", status: "completed" });
  assert.deepEqual(caseExpediente({ sale_id: null, conversation_id: 70 }, saleStore), { sale_id: "VTA-1", status: "completed" });
  assert.deepEqual(caseExpediente({ sale_id: null, conversation_id: 71 }, saleStore), { sale_id: "VTA-2", status: "cancelled" });
  assert.equal(caseExpediente({ sale_id: null, conversation_id: 72 }, saleStore), null);
  assert.equal(caseExpediente({ sale_id: null, conversation_id: null }, saleStore), null);
});

test("Atención: la lista y el panel del caso enseñan el expediente; el buscador lo encuentra", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.match(router, /expediente: caseExpediente\(/);
  const list = ui.slice(ui.indexOf("async function renderCustomerService"), ui.indexOf("async function renderCustomerService") + 6000);
  assert.match(list, /Expediente \$\{esc\(c\.expediente\.sale_id\)\}/);
  assert.match(list, /Sin expediente/);
  assert.match(ui, /c\.expediente\?\.sale_id, c\.customer\?\.nombre/);
});

async function oldChats() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "next-oldchats-"));
  const memories = new MemoryStore(path.join(dir, "m.json"));
  const events = new InspectorEventStore(path.join(dir, "e.json"));
  await memories.merge(501, { nombre: "Rosa Vieja", sales_cycle: { stage: "exploring" } });
  await events.record(501, "ai_reply_sent", { customer_text: "Hola", reply: "¡Hola!", decision_source: "progressive_opening" });
  return new MiaConsole({ config: { ai: {} }, memories, inspectorEvents: events });
}

test("Chats de Mia: un chat de hace 60 días se encuentra al buscarlo y con el periodo 'Todo'", async () => {
  const mia = await oldChats();
  const now = new Date(Date.now() + 60 * 864e5);
  assert.equal(mia.rescueList({ filter: "all", days: 30, now }).total, 0, "sin buscar, el periodo de 30 días no lo muestra");
  assert.equal(mia.rescueList({ filter: "all", days: 30, now, search: "Rosa" }).total, 1, "al buscar no importa el periodo");
  assert.equal(mia.rescueList({ filter: "all", days: 30, now, search: "501" }).total, 1);
  assert.equal(mia.rescueList({ filter: "all", days: 0, now }).total, 1, "días 0 = todo");
  assert.equal(mia.rescueList({ filter: "all", days: 90, now }).total, 1);
});

test("Chats de Mia: botones de periodo 90 días y Todo; el servidor acepta days=0", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /\[90, "90 días"\], \[0, "Todo"\]/);
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.doesNotMatch(router, /days: Number\(req\.query\.days \|\| 7\)/);
});
