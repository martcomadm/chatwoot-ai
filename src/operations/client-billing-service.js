// 7-dic: botón "Recordar pago" de la pestaña Clientes. Con la ventana de 24 h de WhatsApp abierta, Mia manda un
// texto con el monto y la fecha (queda como mensaje de la persona del equipo, así Mia tiene el contexto). Fuera de
// la ventana solo se puede con una plantilla aprobada, y la persona elige cuál.
import { replyWindowOpen } from "../chatwoot/whatsapp-templates.js";
import { reminderText, REMINDER_TEMPLATES } from "./client-billing.js";

export async function sendPaymentReminder({ workflow, saleStore, memories, chatwoot, templates }, { saleId, user = {}, template = "", now = new Date() }) {
  const sale = saleStore.get(saleId);
  if (!sale) throw new Error("Expediente no encontrado");
  workflow.completedForBilling(saleId);
  const id = Number(sale.conversation_id);
  if (!id) throw new Error("El expediente no tiene conversación de WhatsApp");
  const by = user.name || user.username || "Operaciones";
  let conversation = {};
  try { conversation = (await chatwoot?.getConversation?.(id)) || {}; } catch {}
  if (replyWindowOpen(conversation, now.getTime())) {
    const text = reminderText(sale, now);
    await chatwoot.sendMessage(id, text);
    const memory = memories?.get?.(id) || {};
    try { await memories?.merge?.(id, { ultima_respuesta_agente: text, team_messages: [...(memory.team_messages || []), { text, by, username: user.username || null, at: now.toISOString() }].slice(-20) }); } catch {}
    const updated = workflow.recordBillingReminder(saleId, { via: "text", text, by });
    return { via: "text", text, sale: updated };
  }
  const name = String(template || "").trim();
  if (!REMINDER_TEMPLATES[name]) throw new Error("Pasaron más de 24 h desde el último mensaje del cliente: elige una plantilla aprobada para recordarle el pago");
  const result = await templates?.sendNamed?.(id, name);
  if (!result?.sent) throw new Error(`No se pudo mandar la plantilla ${name}${result?.reason ? ` (${result.reason})` : ""}`);
  const updated = workflow.recordBillingReminder(saleId, { via: "template", template: name, by });
  return { via: "template", template: name, sale: updated };
}

// Un cliente completado escribió por WhatsApp: aviso a su responsable de Clientes (uno cada 10 min por expediente).
export async function notifyBillingAssignee(notifier, sale, text, { cache = new Map(), now = Date.now() } = {}) {
  const username = sale?.billing?.assignee?.username;
  if (!notifier?.notify || sale?.queue !== "completed" || !username) return false;
  const last = cache.get(sale.sale_id);
  if (last !== undefined && now - last < 10 * 60 * 1000) return false;
  cache.set(sale.sale_id, now);
  const body = String(text || "").replace(/\s+/g, " ").trim().slice(0, 140) || "(adjunto)";
  try { await notifier.notify({ kind: "billing", to: [username], title: `${sale.customer?.nombre || "Cliente"} escribió por WhatsApp`, body, url: `/operations?area=clientes&sale=${encodeURIComponent(sale.sale_id)}`, sale_id: sale.sale_id }); } catch { return false; }
  return true;
}
