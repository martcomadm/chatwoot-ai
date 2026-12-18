// 9-dic: acciones de Atención a Clientes sobre un caso.
// - Regresar el chat a Mia (con motivo): se le quitan las etiquetas que callan a Mia (validacion, venta), se le
//   asigna a Mia en Chatwoot y el caso se cierra.
// - Pasar a área: si de ahí salió una venta, se abre el expediente en Captura, Validación, Vigencia, Cobranza o
//   Clientes (igual que "Pasar a área" de Chats de Mia). Salvo Clientes, el chat regresa a Mia para que siga el
//   trámite (pedir documentos, avisos de vigencia y pago).
// - Caso muerto: se cancela su expediente (si tiene uno en trámite), Mia deja de escribirle y el caso se cierra.
import { openSaleFromChat, MOVE_TARGETS } from "../manual-sale.js";

const MIA_STOP_LABELS = ["validacion", "venta"];

// 14-dic: número de expediente del caso: el ligado al caso o, si no tiene, el de su conversación.
export function caseExpediente(c, saleStore) {
  const sale = (c?.sale_id ? saleStore?.get?.(c.sale_id) : null) || (c?.conversation_id ? saleStore?.findByConversationId?.(c.conversation_id) : null);
  return sale ? { sale_id: sale.sale_id, status: sale.status || null } : null;
}
const text = value => String(value || "").trim();
const actor = user => ({ username: user?.username || null, name: user?.name || user?.username || "Atención a Clientes" });

async function handBackToMia({ chatwoot, memories, conversationId, miaAgentId, logger = console }) {
  const memory = memories.get(conversationId) || {};
  const patch = {};
  if (memory.service_sale?.active) patch.service_sale = { ...memory.service_sale, active: false, returned_at: new Date().toISOString() };
  if (memory.capture_intervention?.active) patch.capture_intervention = { ...memory.capture_intervention, active: false, released_at: new Date().toISOString() };
  if (Object.keys(patch).length) await memories.merge(conversationId, patch);
  try {
    if (typeof chatwoot?.getLabels === "function" && typeof chatwoot?.setLabels === "function") {
      const current = (await chatwoot.getLabels(conversationId))?.payload || [];
      const next = current.filter(label => !MIA_STOP_LABELS.includes(label));
      if (next.length !== current.length) await chatwoot.setLabels(conversationId, next);
    }
    if (miaAgentId && chatwoot?.assignConversation) await chatwoot.assignConversation(conversationId, Number(miaAgentId));
  } catch (error) { logger.warn?.("Regresar chat a Mia (Chatwoot):", error?.message || error); }
}

export async function returnCaseToMia({ customerService, memories, chatwoot, miaAgentId }, { c, user, note }) {
  if (!c?.conversation_id) throw new Error("Este caso no tiene conversación");
  const why = text(note);
  if (!why) throw new Error("Escribe por qué regresa con Mia");
  if (!miaAgentId) throw new Error("No está configurado el agente de Mia en Chatwoot");
  await handBackToMia({ chatwoot, memories, conversationId: c.conversation_id, miaAgentId });
  try { await chatwoot?.sendMessage?.(c.conversation_id, `ATENCIÓN A CLIENTES REGRESÓ EL CHAT A MIA\nPor: ${actor(user).name}\nMotivo: ${why}`, true); } catch {}
  return customerService.setStatus(c.case_id, "resolved", { note: `Regresado a Mia: ${why}`, by: actor(user) });
}

export async function moveCaseToArea(deps, { c, user, target, plan, reason, first_payment_date = null }) {
  const { customerService, memories, chatwoot, workflow, saleStore, inspectorEvents, miaAgentId } = deps;
  if (!c?.conversation_id) throw new Error("Este caso no tiene conversación");
  if (!MOVE_TARGETS[target]) throw new Error("Área destino inválida");
  const existing = c.sale_id ? saleStore.get(c.sale_id) : saleStore.findByConversationId?.(c.conversation_id);
  if (existing && existing.status !== "cancelled") throw new Error(`Este cliente ya tiene el expediente ${existing.sale_id}: usa "Regresar expediente" o búscalo en su área`);
  const sale = await openSaleFromChat({ workflow, saleStore, memories, chatwoot, inspectorEvents }, { conversationId: c.conversation_id, target, plan, reason, user, first_payment_date });
  // Salvo Clientes (ya es cliente), Mia sigue el trámite con el cliente.
  if (target !== "clients") await handBackToMia({ chatwoot, memories, conversationId: c.conversation_id, miaAgentId });
  customerService.store.runAs(actor(user), () => customerService.store.update(c.case_id, { sale_id: sale.sale_id }, "case.linked_sale", { sale_id: sale.sale_id }));
  const closed = customerService.setStatus(c.case_id, "resolved", { note: `Pasado a ${MOVE_TARGETS[target]} (expediente ${sale.sale_id}): ${text(reason)}`, by: actor(user) });
  return { case: closed, sale };
}

export async function closeDeadCase({ customerService, memories, chatwoot, workflow, saleStore, inspectorEvents }, { c, user, reason }) {
  const why = text(reason);
  if (!why) throw new Error("Escribe el motivo para cerrar el caso");
  const sale = c.sale_id ? saleStore.get(c.sale_id) : (c.conversation_id ? saleStore.findByConversationId?.(c.conversation_id) : null);
  let cancelled = null;
  if (sale && !["cancelled", "completed"].includes(sale.status)) {
    cancelled = saleStore.runAs(actor(user), () => workflow.cancelSale(sale.sale_id, { reason: `Caso muerto en Atención a Clientes: ${why}` }));
  }
  // Mia ya no le contesta ni le manda seguimientos (queda en "Omitidos" de Chats de Mia), salvo clientes completados.
  if (c.conversation_id && sale?.status !== "completed") {
    const memory = memories.get(c.conversation_id);
    if (memory && !memory.mia_omitted?.active) await memories.merge(c.conversation_id, { mia_omitted: { active: true, by: actor(user).name, username: actor(user).username, note: `Caso muerto: ${why}`.slice(0, 300), at: new Date().toISOString() } });
    try { await inspectorEvents?.record?.(c.conversation_id, "mia_omitted", { by: actor(user).name, note: `Caso muerto: ${why}` }); } catch {}
  }
  try { await chatwoot?.sendMessage?.(c.conversation_id, `ATENCIÓN A CLIENTES CERRÓ EL CASO SIN VENTA\nPor: ${actor(user).name}\nMotivo: ${why}${cancelled ? `\nSe canceló el expediente ${cancelled.sale_id}.` : ""}`, true); } catch {}
  return customerService.setStatus(c.case_id, "resolved", { note: `Caso cerrado sin venta: ${why}${cancelled ? ` (expediente ${cancelled.sale_id} cancelado)` : ""}`, by: actor(user) });
}
