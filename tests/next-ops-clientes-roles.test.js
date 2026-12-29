import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ChatwootWorkflowBridge } from "../src/operations/chatwoot-workflow-bridge.js";
import { AREAS, hasArea, canRunAction, visibleQueues, extraAreasFor, SUPERVISED_AREAS } from "../src/operations/access/areas.js";

// 7-dic: al validar el pago la conversación se asigna en Chatwoot a quien inició la captura (antes: equipo de
// Atención). Y hay un rol "Clientes" en Admin para dar acceso a la pestaña a quien no es de Captura.

function bridge({ agentId = 0 } = {}) {
  const calls = [];
  const chatwoot = { async assignConversation(id, a) { calls.push(["agent", id, a]); }, async assignTeam(id, t) { calls.push(["team", id, t]); }, async getConversation() { return { labels: ["completado"], meta: {} }; } };
  const b = new ChatwootWorkflowBridge({ saleStore: { on() {}, off() {}, list: () => [] }, chatwoot, labels: { async finalizeForCustomerService() { calls.push(["labels"]); } }, memories: { get: () => ({}), async merge() {} }, inspectorEvents: { async record() {} }, customerServiceTeamId: 5 });
  b.resolveCaptureAgent = () => agentId;
  return { b, calls };
}

test("pago validado: la conversación se asigna en Chatwoot a quien inició la captura", async () => {
  const { b, calls } = bridge({ agentId: 41 });
  await b.completeHumanHandoff(900, { sale_id: "MART-1", capture: { assigned_to: "ana.captura" } });
  assert.deepEqual(calls, [["labels"], ["agent", 900, 41]]);
});

test("si quien capturó no tiene ID de Chatwoot, va al equipo de Atención como antes", async () => {
  const { b, calls } = bridge({ agentId: 0 });
  await b.completeHumanHandoff(900, { sale_id: "MART-1" });
  assert.deepEqual(calls, [["labels"], ["team", 900, 5]]);
});

test("al reiniciar no se reasignan los completados que ya tienen la etiqueta 'completado'", async () => {
  const { b, calls } = bridge({ agentId: 41 });
  b.saleStore = { list: () => [{ sale_id: "MART-2", conversation_id: 901, status: "completed" }] };
  await b.reconcileCompletedSales();
  assert.deepEqual(calls, []);
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(src, /workflowBridge\.resolveCaptureAgent\s*=/);
});

test("rol Clientes: da acceso a la pestaña, a los completados y a las acciones de cobro mensual", () => {
  assert.ok(AREAS.some(a => a.key === "clientes" && a.label === "Clientes"));
  const user = { areas: ["clientes"] };
  assert.ok(hasArea(user, "clientes"));
  assert.ok(visibleQueues(user).includes("completed"));
  for (const action of ["billing/remind", "billing/payment", "billing/day", "billing/assign"]) assert.ok(canRunAction(user, action), action);
  assert.ok(!canRunAction(user, "capture/complete"));
  assert.deepEqual(extraAreasFor(user).map(a => a.key), ["clientes"]);
  // Captura conserva el acceso; Supervisión también.
  assert.deepEqual(extraAreasFor({ areas: ["captura"] }).map(a => a.key), ["clientes"]);
  assert.ok(SUPERVISED_AREAS.includes("clientes"));
  assert.ok(canRunAction({ areas: ["captura"] }, "billing/remind"));
  assert.ok(!canRunAction({ areas: ["validacion"] }, "billing/remind"));
});

test("Clientes: puede dejar nota interna (el botón del panel del expediente)", async () => {
  const { canLeaveNote } = await import("../src/operations/access/areas.js");
  assert.equal(canLeaveNote({ areas: ["clientes"] }), true);
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  assert.match(ui, /Conversación con el cliente<\/h3><span class="chat-head-actions">\$\{noteButton\(\)\}/);
});

test("Clientes: Supervisión y Admin ven todos los casos asignados, con filtro y resumen por responsable", async () => {
  const { canSeeClients, visibleQueues } = await import("../src/operations/access/areas.js");
  for (const user of [{ areas: ["supervision"] }, { areas: ["admin"] }]) {
    assert.ok(canSeeClients(user), JSON.stringify(user));
    assert.ok(visibleQueues(user).includes("completed"), JSON.stringify(user));
  }
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  // Entran viendo todos, no solo "Míos".
  assert.match(ui, /if \(sup && !state\.clientFilterSet\) \{ f\.clientAssignee = "all"/);
  // Selector de responsable y tabla de resumen por persona.
  assert.match(ui, /data-client-person aria-label="Responsable"/);
  assert.match(ui, /aria-label="Clientes por responsable"/);
  assert.match(ui, /f\.clientAssignee\.startsWith\("u:"\) && who !== f\.clientAssignee\.slice\(2\)/);
  // El contador del menú cuenta todos los clientes vencidos o por vencer.
  assert.match(ui, /me\.can\?\.supervise \|\| sale\.billing\?\.assignee\?\.username === me\.user\.username/);
});
