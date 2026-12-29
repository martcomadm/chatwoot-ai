// 7-dic (#12582): "Pasar a área" desde Chats de Mia. El cliente ya aceptó (o hasta pagó) por llamada o con una
// persona y Mia no lo detectó: se abre su expediente y queda en la cola del área que le toca. Al cliente no le
// llega ningún mensaje; en el chat queda una nota interna con quién lo pasó y por qué.
import { RETURN_TARGETS } from "./workflow-engine.js";
import { saleInputFromMemory } from "./sale-factory.js";
import { operationsMemoryFromSale } from "./onboarding-service.js";
import { teamNoteContent } from "./conversation-items.js";
import { hasArea } from "./access/areas.js";
import { localDate, monthWithDay } from "./client-billing.js";

// 9-dic: también a Clientes (cliente ya completado que solo necesita seguimiento de cobro mensual).
export const MOVE_TARGETS = Object.freeze({ ...Object.fromEntries(Object.entries(RETURN_TARGETS).map(([key, value]) => [key, value.label])), clients: "Clientes" });

// Cobro mensual de un cliente que se pasa a Clientes: día de pago = día de su primer pago; el próximo pago es el
// siguiente a partir de hoy. Responsable: quien lo pasa si es de Captura o Clientes.
export function billingForMovedClient(firstPaymentDate, user, now = new Date()) {
  const first = String(firstPaymentDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) throw new Error("Indica la fecha de su primer pago");
  const day = Number(first.slice(8, 10));
  const today = localDate(now);
  let next = monthWithDay(first, 1, day);
  for (let i = 0; next < today && i < 600; i++) next = monthWithDay(next, 1, day);
  const inArea = (user?.areas || []).some(a => a === "captura" || a === "clientes");
  const assignee = inArea && user?.username ? { username: user.username, name: user.name || user.username } : null;
  return { due_day: day, first_payment_date: first, next_due: next, assignee, payments: [], reminders: [] };
}
const PLANS = { plan_1: 1100, plan_2: 1500 };

// Captura (quien interviene chats), Atención a Clientes, Supervisión y Admin.
export const canMoveMiaChat = user => hasArea(user, "captura") || hasArea(user, "atencion");

export async function openSaleFromChat({ workflow, saleStore, memories, chatwoot, inspectorEvents }, { conversationId, target, plan, reason, user, first_payment_date = null, now = new Date() }) {
  const id = Number(conversationId);
  if (!id) throw new Error("Conversación inválida");
  if (!MOVE_TARGETS[target]) throw new Error("Área destino inválida");
  if (!PLANS[plan]) throw new Error("Elige el Plan 1 o el Plan 2");
  const why = String(reason || "").trim();
  if (!why) throw new Error("Se requiere indicar el motivo");
  const by = user?.name || user?.username || "Operaciones";
  const billing = target === "clients" ? billingForMovedClient(first_payment_date, user, now) : null;
  const memory = memories.get(id) || {};
  let conversation = {};
  try { conversation = (await chatwoot?.getConversation?.(id)) || {}; } catch {}
  const salesCycle = { ...(memory.sales_cycle || {}), authorized: true, stage: "authorized", selected_plan: plan, recommended_plan: plan, last_plan: plan, authorization_text: `Pasado a ${MOVE_TARGETS[target]} desde Chats de Mia por ${by}: ${why}` };
  const input = saleInputFromMemory({ conversationId: id, conversation, memory: { ...memory, sales_cycle: salesCycle } });
  input.sale = { ...input.sale, plan, precio: PLANS[plan], authorized: true };
  const actor = { username: user?.username || null, name: by };
  const run = fn => (saleStore?.runAs ? saleStore.runAs(actor, fn) : fn());
  let sale = run(() => workflow.openManualSale(input, { target, reason: why, by, billing }));
  sale = run(() => workflow.syncDocuments(sale.sale_id, { customer: input.customer, files: input.documents?.files || [], fillOnly: true }));
  await memories.merge(id, { sale_id: sale.sale_id, sales_cycle: salesCycle, operations: { ...(memory.operations || {}), ...operationsMemoryFromSale(sale) } });
  try { await chatwoot?.sendMessage?.(id, teamNoteContent(user, `Pasé este chat a ${MOVE_TARGETS[target]} (expediente ${sale.sale_id}, ${plan === "plan_1" ? "Plan 1" : "Plan 2"}). Motivo: ${why}`), true); } catch {}
  // A Clientes: la conversación se le asigna en Chatwoot a quien lo pasa (si tiene agente), igual que un completado.
  if (target === "clients" && Number(user?.chatwoot_agent_id) && chatwoot?.assignConversation) {
    try { await chatwoot.assignConversation(id, Number(user.chatwoot_agent_id)); } catch {}
  }
  try { await inspectorEvents?.record?.(id, "sale_opened_manually", { sale_id: sale.sale_id, target, plan, reason: why, by }); } catch {}
  return sale;
}
