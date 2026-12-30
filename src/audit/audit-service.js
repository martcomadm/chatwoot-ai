import { hasNeed, missingData, needText } from "../core/capture.js";
import { isIncoming } from "../utils/conversation.js";

export const LATE_MS = 15 * 60 * 1000;
const MAX_PAGES = 80, CACHE_MS = 15 * 1000, ERROR_AGE_MS = 24 * 60 * 60 * 1000;
const ERRORS = new Set(["openai_error", "chatwoot_write_error", "processor_error"]);

// Chatwoot manda fechas en segundos (número) o en texto ISO, según el campo.
export function toMs(value) {
  if (value === null || value === undefined || value === "" || value === 0) return 0;
  const number = Number(value);
  const ms = Number.isFinite(number) ? (number < 1e12 ? number * 1000 : number) : Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}
const minutes = ms => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };

export function auditRow(conversation, { memory = null, events = [], review = null, assignment = null, config, now = Date.now() }) {
  const assignee = conversation.meta?.assignee || conversation.assignee || null;
  const mia = Number(assignee?.id) === config.chatwoot.agentId;
  const closed = ["resolved", "closed"].includes(conversation.status);
  const handoff = memory?.handoff || {};
  const last = conversation.last_non_activity_message || (conversation.messages || []).at(-1) || null;
  const activity = toMs(conversation.last_activity_at || conversation.timestamp || last?.created_at);
  const pending = mia && !closed && handoff.status === "pending";
  const status = closed ? "cerrado" : pending ? "sin_asesor" : mia ? "con_mia" : assignee ? "asignado" : "sin_asignar";

  const flags = [];
  if (!closed) {
    // waiting_since: desde cuándo espera respuesta el cliente. Si no viene, se usa el último mensaje.
    const since = conversation.waiting_since !== undefined ? toMs(conversation.waiting_since) : last && isIncoming(last) ? toMs(last.created_at) : 0;
    const assignedAt = toMs(handoff.assigned_at);
    if (pending) flags.push(`No se pudo asignar: ${handoff.last_error || "sin asesor disponible"}`);
    if (since && now - since > LATE_MS) flags.push(`El cliente espera respuesta desde hace ${minutes(now - since)}`);
    else if (status === "asignado" && handoff.status === "completed" && now - assignedAt > LATE_MS && !isIncoming(last || {}) && Number(last?.sender?.id) === config.chatwoot.agentId) {
      flags.push(`${assignee.name || "El asesor"} no ha escrito desde que se le asignó, hace ${minutes(now - assignedAt)}`);
    }
  }
  if (events.some(event => ERRORS.has(event.type) && now - Date.parse(event.timestamp) < ERROR_AGE_MS)) flags.push("Mía tuvo un error técnico en este chat");

  return {
    id: Number(conversation.id),
    nombre: memory?.nombre || conversation.meta?.sender?.name || null,
    necesidad: memory && hasNeed(memory) ? needText(memory) : null,
    status, asesor: assignee && !mia ? assignee.name || `Usuario ${assignee.id}` : null, asesor_id: assignee && !mia ? Number(assignee.id) : null,
    etiquetas: Array.isArray(conversation.labels) ? conversation.labels : [],
    faltan: status === "con_mia" && memory ? missingData(memory) : [],
    motivo: handoff.status === "completed" ? handoff.reason : null,
    ultimo: last ? String(last.content || (last.attachments?.length ? "Archivo" : "")).slice(0, 140) : "",
    asignado: toMs(assignment?.first_at || assignment?.at), turno_desde: toMs(assignment?.at), turnos: (assignment?.turnos || []).map(turn => ({ ...turn, desde: toMs(turn.desde), hasta: toMs(turn.hasta) })), asignado_a: assignment?.agent_name || null, asignado_id: assignment?.agent_id || null, datos_completos: Boolean(memory) && !missingData(memory).length,
    creado: toMs(conversation.created_at), actividad: activity, avisos: flags,
    revision: review ? { ...review, nuevos: activity > review.activity_at } : null,
    url: `${config.chatwoot.baseUrl}/app/accounts/${config.chatwoot.accountId}/conversations/${conversation.id}`,
  };
}

export function messageView(message, config) {
  const system = Number(message.message_type) === 2 || message.message_type === "activity";
  const isMia = Number(message.sender?.id) === config.chatwoot.agentId && String(message.sender?.type || "user").toLowerCase() !== "contact";
  const who = system ? "sistema" : isIncoming(message) ? "cliente" : message.private ? "nota" : isMia ? "mia" : "asesor";
  return {
    id: message.id, who, texto: String(message.content || ""), hora: toMs(message.created_at),
    nombre: { cliente: "Cliente", mia: "Mía", sistema: "" }[who] ?? (who === "nota" ? `Nota interna${isMia ? " de Mía" : message.sender?.name ? ` de ${message.sender.name}` : ""}` : message.sender?.name || "Mensaje automático"),
    archivos: (message.attachments || []).map(file => ({
      tipo: { image: "Foto", audio: "Audio", video: "Video", file: "Documento", location: "Ubicación" }[file.file_type] || "Archivo",
      url: /^https?:\/\//i.test(file.data_url || "") ? file.data_url : null,
    })),
  };
}

export class AuditService {
  constructor({ config, chatwoot, memories, inspectorEvents, reviews, advisors }) {
    Object.assign(this, { config, chatwoot, memories, inspectorEvents, reviews, advisors });
    this.cache = new Map();
  }

  // Chats de Mía desde la versión 3.4: los que asignó y los que todavía trae ella. Devuelve la fecha o 0.
  // `intentos` solo existe en memorias que ya procesó esta versión; las anteriores quedan fuera.
  ownedSince(id) {
    const assignment = this.advisors.assignment(id);
    if (assignment) return toMs(assignment.first_at || assignment.at);
    const memory = this.memories.data?.[String(id)];
    return memory?.intentos ? toMs(memory.actualizado_en) : 0;
  }

  visible(row) { return Boolean(row.asignado) || (["con_mia", "sin_asesor"].includes(row.status) && this.ownedSince(row.id) > 0); }

  row(conversation) {
    const id = String(conversation.id);
    return auditRow(conversation, {
      memory: this.memories.data?.[id] ? this.memories.get(id) : null,
      events: this.inspectorEvents?.data?.[id] || [],
      review: this.reviews.get(id), assignment: this.advisors.assignment(id), config: this.config,
    });
  }

  // Chats de la bandeja con movimiento desde esa fecha; list() deja solo los de Mía.
  conversations(from) {
    const cached = this.cache.get(from);
    if (cached && Date.now() - cached.at < cached.ttl) return cached.promise;
    const promise = this.fetchAll(from);
    for (const [key, item] of this.cache) if (Date.now() - item.at >= item.ttl) this.cache.delete(key);
    // Los periodos largos piden muchas páginas a Chatwoot: se guardan más tiempo.
    this.cache.set(from, { at: Date.now(), ttl: Date.now() - from > 3 * 24 * 60 * 60 * 1000 ? 4 * CACHE_MS : CACHE_MS, promise });
    promise.catch(() => this.cache.delete(from));
    return promise;
  }

  async fetchAll(from) {
    const found = new Map();
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const response = await this.chatwoot.listConversations(page);
      const items = response?.data?.payload || response?.payload || [];
      for (const item of items) if (toMs(item.last_activity_at || item.timestamp) >= from) found.set(item.id, item);
      const oldest = Math.min(...items.map(item => toMs(item.last_activity_at || item.timestamp)));
      if (!items.length || oldest < from) return { items: [...found.values()], truncated: false };
    }
    return { items: [...found.values()], truncated: true };
  }

  // `field`: "asignado", "actividad" (último mensaje) o "creado" (cuándo entró el chat).
  async list(from, until = Infinity, field = "actividad") {
    const start = from;
    // No hace falta buscar más atrás que el primer chat de Mía.
    const ids = new Set([...Object.keys(this.memories.data || {}), ...this.advisors.assignmentsSince("").map(item => item.conversation_id)].map(String));
    const first = Math.min(...[...ids].map(id => this.ownedSince(id)).filter(Boolean));
    if (!Number.isFinite(first)) return { items: [], truncated: false };
    from = Math.max(from, first - 10 * 60 * 1000);
    // Los que aún no se asignan se ubican por su último mensaje.
    const date = item => item[field] || item.actividad;
    const { items, truncated } = await this.conversations(from);
    return { truncated, items: items.map(item => this.row(item)).filter(item => this.visible(item) && date(item) >= start && date(item) < until).sort((a, b) => date(b) - date(a)) };
  }

  // Mensajes en orden, del más viejo al más nuevo (hasta 200). Con `since` no busca más atrás de esa fecha.
  async messages(id, since = 0) {
    const messages = new Map();
    let before = null, more = true;
    for (let page = 0; page < 10 && more; page += 1) {
      const items = (await this.chatwoot.listMessages(id, before))?.payload || [];
      const size = messages.size;
      for (const item of items) messages.set(item.id, item);
      more = items.length >= 20 && messages.size > size;
      before = Math.min(...items.map(item => Number(item.id)));
      if (Math.min(...items.map(item => toMs(item.created_at))) < since) break;
    }
    return { messages: [...messages.values()].sort((a, b) => a.id - b.id), more };
  }

  async detail(id) {
    const conversation = await this.chatwoot.getConversation(id);
    if (Number(conversation?.inbox_id) !== this.config.chatwoot.inboxId) throw Object.assign(new Error("Ese chat no es de esta bandeja"), { status: 404 });
    if (!this.visible(this.row({ ...conversation, id }))) throw Object.assign(new Error("Ese chat no lo asignó Mía"), { status: 404 });
    const { messages: sorted, more } = await this.messages(id);
    const last = sorted.filter(item => Number(item.message_type) !== 2 && item.message_type !== "activity").at(-1) || null;
    const memory = this.memories.data?.[String(id)] ? this.memories.get(id) : null;
    return {
      ...this.row({ ...conversation, id, last_non_activity_message: last || conversation.last_non_activity_message }),
      datos: memory ? {
        Necesidad: needText(memory), Nombre: memory.nombre, Edad: memory.edad, Ocupación: memory.actividad,
        CURP: memory.curp_recibida ? "Recibida" : null, NSS: memory.nss_recibido ? "Recibido" : null,
      } : null,
      mensajes: sorted.map(item => messageView(item, this.config)), incompleto: more,
    };
  }
}
