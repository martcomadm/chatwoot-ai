// 7-dic: botón "Recordar pago" de la pestaña Clientes. Con la ventana de 24 h de WhatsApp abierta, Mia manda un
// texto con el monto y la fecha (queda como mensaje de la persona del equipo, así Mia tiene el contexto). Fuera de
// la ventana solo se puede con una plantilla aprobada, y la persona elige cuál.
import { replyWindowOpen } from "../chatwoot/whatsapp-templates.js";
import { reminderText, REMINDER_TEMPLATES, billingView, longDate, BILLING_TZ } from "./client-billing.js";
import { localClock } from "../core/business-hours.js";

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

// 7-dic: "Mandar mensaje como Mia" desde Clientes. El texto sale por la cuenta de Mia y Mia lo toma como su última
// respuesta. Fuera de la ventana de 24 h WhatsApp no deja texto libre: se usa "Recordar pago" (plantilla).
export async function sendClientMessage({ saleStore, memories, chatwoot }, { saleId, text, user = {}, now = new Date() }) {
  const sale = saleStore.get(saleId);
  if (!sale) throw new Error("Expediente no encontrado");
  const id = Number(sale.conversation_id);
  if (!id) throw new Error("El expediente no tiene conversación de WhatsApp");
  const message = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!message) throw new Error("Escribe el mensaje para el cliente");
  if (message.length > 1500) throw new Error("El mensaje es muy largo (máximo 1,500 caracteres)");
  let conversation = {};
  try { conversation = (await chatwoot?.getConversation?.(id)) || {}; } catch {}
  if (!replyWindowOpen(conversation, now.getTime())) throw new Error("Pasaron más de 24 h desde el último mensaje del cliente: WhatsApp solo deja mandar una plantilla. Usa \"Recordar pago\".");
  await chatwoot.sendMessage(id, message);
  const by = user.name || user.username || "Operaciones";
  const memory = memories?.get?.(id) || {};
  try { await memories?.merge?.(id, { ultima_respuesta_agente: message, team_messages: [...(memory.team_messages || []), { text: message, by, username: user.username || null, at: now.toISOString() }].slice(-20) }); } catch {}
  return { ok: true };
}

// 7-dic: aviso a la persona responsable 3 días antes de la fecha de pago (una vez por fecha, desde las 9:00).
export const DUE_NOTICE_DAYS = 3;
export async function checkUpcomingPayments({ saleStore, notifier, now = new Date() }) {
  if (!notifier?.notify) return 0;
  if (localClock(now, BILLING_TZ).hour < 9) return 0;
  let sent = 0;
  for (const sale of saleStore.list({ status: "completed" })) {
    const view = billingView(sale, now);
    const username = view.assignee?.username;
    if (!username || view.days_to_due < 0 || view.days_to_due > DUE_NOTICE_DAYS || view.notified_due === view.next_due) continue;
    const plan = sale.sale?.plan === "plan_2" ? "Plan 2" : "Plan 1";
    const when = view.days_to_due === 0 ? "hoy" : `en ${view.days_to_due} ${view.days_to_due === 1 ? "día" : "días"}`;
    try {
      await notifier.notify({ kind: "billing", to: [username], title: `Pago ${when}: ${sale.customer?.nombre || "cliente"}`, body: `${longDate(view.next_due)} · $${Number(view.amount || 0).toLocaleString("en-US")} · ${plan}`, url: `/operations?area=clientes&sale=${encodeURIComponent(sale.sale_id)}`, sale_id: sale.sale_id });
    } catch { continue; }
    const { amount, days_to_due, status, last_reminder, legacy, ...stored } = view;
    saleStore.update(sale.sale_id, { billing: { ...stored, notified_due: view.next_due } }, "billing.due_notice", { due: view.next_due, to: username });
    sent++;
  }
  return sent;
}

// 7-dic: botón "Pasar a Atención a Clientes (llamada)" de la pestaña Clientes. Abre el caso en Atención (responsable
// por turnos y la conversación pasa a esa persona en Chatwoot) y lo deja anotado en el expediente del cliente.
export async function sendClientToService({ workflow, saleStore, customerService }, { saleId, reason, user = {} }) {
  const sale = saleStore.get(saleId);
  if (!sale) throw new Error("Expediente no encontrado");
  if (sale.queue !== "completed") throw new Error("Solo para clientes completados");
  const text = String(reason || "").trim();
  if (!text) throw new Error("Escribe por qué lo pasas a Atención a Clientes");
  if (!customerService) throw new Error("Atención a Clientes no disponible");
  workflow.completedForBilling(saleId);
  const by = user.name || user.username || "Operaciones";
  const full = `Clientes (${by}): necesita llamada — ${text}`;
  let c = await customerService.openCase({ conversation_id: sale.conversation_id, kind: "client_call", reason: full, sale });
  // Si ya había un caso abierto de ese cliente, se liga al expediente con el nuevo motivo.
  if (c.sale_id !== sale.sale_id || c.kind !== "client_call") c = customerService.store.update(c.case_id, { sale_id: sale.sale_id, kind: "client_call", reason: full }, "case.linked_sale", { sale_id: sale.sale_id });
  const updated = saleStore.runAs({ username: user.username || null, name: by }, () => workflow.recordBillingService(saleId, { reason: text, case_id: c.case_id, by }));
  return { case_id: c.case_id, sale: updated };
}

// 8-dic: a quién se asigna en Chatwoot un cliente completado: su responsable de Clientes o quien lo capturó, solo si
// sigue activo en Captura o Clientes (alguien que pasó a Validación ya no); si no, la siguiente persona de Captura.
export function captureAgentFor(sale, users, nextCaptureAgent = () => 0) {
  const username = sale?.billing?.assignee?.username || sale?.capture?.assigned_to;
  const user = username ? users?.get?.(username) : null;
  const inArea = user?.active && (user.areas || []).some(a => a === "captura" || a === "clientes");
  return inArea && Number(user.chatwoot_agent_id) ? Number(user.chatwoot_agent_id) : Number(nextCaptureAgent() || 0);
}

// 9-dic: "Intervenir chat (asignármelo)" en el expediente de Clientes: la conversación se asigna en Chatwoot a quien lo
// pide para que desde ahí pueda mandar plantillas (fuera de las 24 h solo se puede con plantilla). El cobro no cambia.
export async function takeClientChat({ saleStore, workflow, chatwoot }, { saleId, user = {} }) {
  const sale = saleStore.get(saleId);
  if (!sale) throw new Error("Expediente no encontrado");
  if (sale.queue !== "completed") throw new Error("Solo para clientes completados");
  if (!sale.conversation_id) throw new Error("Este cliente no tiene conversación en Chatwoot");
  const agentId = Number(user.chatwoot_agent_id || 0);
  if (!agentId) throw new Error("Tu usuario no tiene un agente de Chatwoot. Pide a Admin que lo configure para poder intervenir.");
  if (!chatwoot?.assignConversation) throw new Error("Chatwoot no está disponible");
  workflow.completedForBilling(saleId);
  await chatwoot.assignConversation(Number(sale.conversation_id), agentId);
  const name = user.name || user.username;
  try { await chatwoot.sendMessage?.(Number(sale.conversation_id), `CLIENTES INTERVINO ESTE CHAT\nResponsable: ${name}\nLa conversación quedó asignada a esta persona para darle seguimiento y mandarle plantillas desde Chatwoot.`, true); } catch {}
  const updated = saleStore.runAs({ username: user.username || null, name }, () => workflow.recordBillingChatTaken(saleId, { username: user.username, name, agent_id: agentId }));
  return { sale: updated };
}
