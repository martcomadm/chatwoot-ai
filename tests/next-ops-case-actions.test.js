import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { CaseStore } from "../src/operations/customer-service/case-store.js";
import { CustomerService } from "../src/operations/customer-service/customer-service.js";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { returnCaseToMia, moveCaseToArea, closeDeadCase } from "../src/operations/customer-service/case-actions.js";

// 9-dic: en Atención a Clientes, desde el caso: regresar el chat a Mia con motivo, pasar a un área si se generó una
// venta, y cerrar un caso muerto (cancelando su expediente). Datos ficticios.
function setup({ memory = {}, labels = ["asignado", "validacion"] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "case-act-"));
  const store = new CaseStore(path.join(dir, "cases.json"));
  const users = { list: () => [{ username: "luis", name: "Luis", active: true, areas: ["atencion"], chatwoot_agent_id: 51 }] };
  const assigned = []; const notes = []; let current = [...labels];
  const chatwoot = {
    async assignConversation(id, agent) { assigned.push([id, agent]); },
    async sendMessage(id, text, priv) { if (priv) notes.push(text); },
    async getLabels() { return { payload: [...current] }; },
    async setLabels(_id, next) { current = [...next]; },
    async getConversation() { return { id: 901, meta: { sender: { name: "Marta Ficticia", phone_number: "+5215500000000" } }, messages: [] }; },
  };
  const mems = new Map([[901, { nombre: "Marta Ficticia", sales_cycle: { recommended_plan: "plan_1" }, ...memory }]]);
  const memories = { get: id => mems.get(Number(id)), async merge(id, patch) { mems.set(Number(id), { ...(mems.get(Number(id)) || {}), ...patch }); } };
  const customerService = new CustomerService({ store, users, chatwoot, notifier: { async notify() {} }, autoCases: false });
  const saleStore = new SaleStore(path.join(dir, "sales.json"));
  const workflow = new SaleWorkflowEngine(saleStore);
  const deps = { customerService, memories, chatwoot, workflow, saleStore, inspectorEvents: { async record() {} }, miaAgentId: 53 };
  return { deps, store, mems, assigned, notes, labels: () => current, saleStore };
}
const user = { username: "luis", name: "Luis", areas: ["atencion"], chatwoot_agent_id: 51 };

test("Regresar chat a Mia: pide motivo, quita las etiquetas que la callan, se asigna a Mia y cierra el caso", async () => {
  const { deps, store, mems, assigned, notes, labels } = setup({ memory: { service_sale: { active: true } } });
  const c = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "duda" });
  await assert.rejects(returnCaseToMia(deps, { c, user, note: " " }), /por qué/i);
  const r = await returnCaseToMia(deps, { c: store.get(c.case_id), user, note: "Ya resolví su duda; quiere seguir con la venta" });
  assert.equal(r.status, "resolved");
  assert.deepEqual(assigned.at(-1), [901, 53]);
  assert.deepEqual(labels(), ["asignado"]);
  assert.equal(mems.get(901).service_sale.active, false);
  assert.match(notes.at(-1), /^ATENCIÓN A CLIENTES REGRESÓ EL CHAT A MIA\nPor: Luis\nMotivo: Ya resolví/);
  assert.ok(r.events.some(e => e.type === "case.resolved" && /Regresado a Mia: Ya resolví/.test(e.details.note)));
});

test("Pasar a área: se abre el expediente en Captura, el chat regresa a Mia para pedir documentos y el caso se cierra", async () => {
  const { deps, store, assigned, labels, saleStore } = setup();
  const c = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "llamada" });
  const r = await moveCaseToArea(deps, { c, user, target: "capture", plan: "plan_1", reason: "Aceptó por llamada" });
  const sale = saleStore.get(r.sale.sale_id);
  assert.equal(sale.queue, "capture");
  assert.equal(r.case.status, "resolved");
  assert.equal(r.case.sale_id, sale.sale_id);
  assert.deepEqual(assigned.at(-1), [901, 53]);
  assert.ok(!labels().includes("validacion"));
  // Si ya tiene expediente se usa "Regresar expediente".
  await assert.rejects(moveCaseToArea(deps, { c: store.get(c.case_id), user, target: "capture", plan: "plan_1", reason: "otra vez" }), /ya tiene el expediente/);
});

test("Pasar a área Clientes: el chat no regresa a Mia", async () => {
  const { deps, assigned } = setup();
  const c = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "x" });
  assigned.length = 0;
  const r = await moveCaseToArea(deps, { c, user, target: "clients", plan: "plan_1", reason: "Ya paga cada mes", first_payment_date: "2026-11-05" });
  assert.equal(r.sale.queue, "completed");
  assert.ok(!assigned.some(([, agent]) => agent === 53));
});

test("Caso muerto: cancela el expediente, Mia deja de escribirle y se cierra el caso", async () => {
  const { deps, store, mems, saleStore } = setup();
  const c = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "x" });
  const moved = await moveCaseToArea(deps, { c, user, target: "capture", plan: "plan_1", reason: "Aceptó" });
  const c2 = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "ya no contesta" });
  await assert.rejects(closeDeadCase(deps, { c: c2, user, reason: "" }), /motivo/i);
  const r = await closeDeadCase(deps, { c: store.get(c2.case_id), user, reason: "No contesta en 2 semanas, ya no le interesa" });
  assert.equal(saleStore.get(moved.sale.sale_id).status, "cancelled");
  assert.equal(r.status, "resolved");
  assert.equal(mems.get(901).mia_omitted.active, true);
  assert.ok(r.events.some(e => e.type === "case.resolved" && /Caso cerrado sin venta: No contesta/.test(e.details.note)));
});

test("caso muerto de un cliente completado: no se cancela el expediente, solo se cierra el caso", async () => {
  const { deps, saleStore } = setup();
  const c = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "x" });
  const moved = await moveCaseToArea(deps, { c, user, target: "clients", plan: "plan_1", reason: "ya paga", first_payment_date: "2026-11-05" });
  const c2 = await deps.customerService.openCase({ conversation_id: 901, kind: "escalated", reason: "y" });
  const r = await closeDeadCase(deps, { c: c2, user, reason: "Número equivocado" });
  assert.equal(saleStore.get(moved.sale.sale_id).status, "completed");
  assert.equal(r.status, "resolved");
});

test("botones en el caso", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  for (const act of ["return_chat_mia", "move_area", "close_dead"]) assert.match(ui, new RegExp(`data-case-act="${act}"`));
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  for (const p of ["return-chat-mia", "move-area", "close-dead"]) assert.match(router, new RegExp(`/operations/api/cases/:id/${p}`));
});
