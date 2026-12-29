// 16-dic: Envíos a números nuevos (Admin → Envíos). Admin pega una lista de números; Mia crea el contacto y la
// conversación en Chatwoot (asignada a Mia), manda la plantilla aprobada "nuevaconversacion" y, cuando el cliente
// contesta, la venta sigue con el flujo normal de Mia. Solo de 9:00 a 19:00 (hora de CDMX), al ritmo por hora que
// Admin eligió. A quien ya tiene conversación no se le manda nada. Si no contesta, no recibe nada más: los
// seguimientos y la reactivación solo salen después de un mensaje del cliente.
import { readJson, writeJson } from "../access/json-file.js";

export const OUTREACH_TEMPLATE = Object.freeze({
  name: "nuevaconversacion",
  sid: "HX742e5d87d971e422c7ccbd2cbba20423",
  text: "Hola, te contactamos de Afiliaciones Martcom para darte información sobre el servicio del IMSS.",
});

export const OUTREACH_MAX_ITEMS = 2000;
const WINDOW = { from: 9, to: 19 };
const MX_OFFSET_MS = 6 * 3600 * 1000;
const HOUR = 3600 * 1000;
const PER_TICK = 5;
const mxHour = now => new Date(now.getTime() - MX_OFFSET_MS).getUTCHours();
const iso = d => new Date(d).toISOString();
const digits = v => String(v || "").replace(/\D/g, "");

// Una línea por número; el nombre es opcional (después de coma, tabulador o punto y coma).
export function parsePhoneList(text = "") {
  const items = []; const invalid = []; const seen = new Set(); let duplicates = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [phonePart, ...rest] = line.split(/[,\t;]/);
    let d = digits(phonePart);
    if (d.length === 13 && d.startsWith("521")) d = d.slice(3);
    else if (d.length === 12 && d.startsWith("52")) d = d.slice(2);
    if (d.length !== 10 || !/^[2-9]/.test(d)) { invalid.push(line.slice(0, 60)); continue; }
    if (seen.has(d)) { duplicates += 1; continue; }
    seen.add(d);
    const name = rest.join(" ").replace(/\s+/g, " ").trim().slice(0, 80) || null;
    items.push({ phone10: d, name });
  }
  return { items, invalid, duplicates };
}

export class OutreachStore {
  constructor(file) {
    this.file = file;
    this.data = readJson(file, { seq: 0, campaigns: {} });
    this.data.campaigns ||= {};
  }
  persist() { writeJson(this.file, this.data); }
  list() { return Object.values(this.data.campaigns).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(c => structuredClone(c)); }
  get(id) { const c = this.data.campaigns[id]; return c ? structuredClone(c) : null; }
  active() { return Object.values(this.data.campaigns).filter(c => c.status === "active"); }

  create({ name, perHour, items, by = null, invalid = [], duplicates = 0, now = new Date() }) {
    if (!Array.isArray(items) || !items.length) throw new Error("La lista no tiene números válidos");
    if (items.length > OUTREACH_MAX_ITEMS) throw new Error(`Máximo ${OUTREACH_MAX_ITEMS} números por lista`);
    const rate = Math.round(Number(perHour));
    if (!Number.isFinite(rate) || rate < 1 || rate > 200) throw new Error("El ritmo debe ser de 1 a 200 por hora");
    this.data.seq += 1;
    const id = `ENV-${String(this.data.seq).padStart(4, "0")}`;
    this.data.campaigns[id] = {
      id, name: String(name || "").trim().slice(0, 80) || `Envío ${this.data.seq}`, per_hour: rate, status: "active",
      created_at: iso(now), created_by: by, template: OUTREACH_TEMPLATE.name, invalid: invalid.slice(0, 200), duplicates,
      items: items.map(i => ({ phone10: i.phone10, name: i.name || null, status: "pending", conversation_id: null, at: null, error: null })),
    };
    this.persist();
    return this.get(id);
  }

  setStatus(id, status) {
    const c = this.data.campaigns[id];
    if (!c) throw new Error("Envío no encontrado");
    if (c.status === "cancelled") throw new Error("El envío ya está cancelado");
    if (!["active", "paused", "cancelled"].includes(status)) throw new Error("Acción no válida");
    if (status === "active" && c.status === "done") throw new Error("El envío ya terminó");
    c.status = status;
    if (status === "active") c.last_error = null;
    this.persist();
    return this.get(id);
  }

  // Se pausa solo cuando algo falla de fondo (plantilla no sincronizada, Chatwoot caído): así no se crean
  // conversaciones sin plantilla para toda la lista. Admin lo reanuda cuando se corrige.
  pauseWithError(id, error) {
    const c = this.data.campaigns[id];
    if (!c || c.status !== "active") return;
    c.status = "paused";
    c.last_error = String(error || "").slice(0, 300);
    this.persist();
  }

  updateItem(id, index, patch) {
    const c = this.data.campaigns[id];
    if (!c?.items?.[index]) return;
    Object.assign(c.items[index], patch);
    if (c.status === "active" && !c.items.some(i => i.status === "pending")) c.status = "done";
    this.persist();
  }

  // Por número: si el cliente escribió después del envío, cuándo y su primer mensaje (eventos del Inspector).
  replies(c, { inspectorEvents = null } = {}) {
    return c.items.map(i => {
      if (i.status !== "sent" || !i.conversation_id || !inspectorEvents?.get) return { replied: false };
      const sentAt = Date.parse(i.at || "");
      const first = (inspectorEvents.get(i.conversation_id) || [])
        .filter(e => e.details?.customer_text || e.details?.customer_at)
        .map(e => ({ at: Date.parse(e.details?.customer_at || e.timestamp), text: String(e.details?.customer_text || "") }))
        .filter(e => Number.isFinite(e.at) && e.at >= sentAt)
        .sort((a, b) => a.at - b.at)[0];
      return first ? { replied: true, replied_at: new Date(first.at).toISOString(), reply_text: first.text.slice(0, 160) } : { replied: false };
    });
  }

  // Cuántos van en cada estado. "Respondieron": mensaje del cliente después del envío.
  summary(c, { inspectorEvents = null } = {}) {
    const count = s => c.items.filter(i => i.status === s).length;
    const replied = this.replies(c, { inspectorEvents }).filter(r => r.replied).length;
    return { total: c.items.length, pending: count("pending"), sent: count("sent"), existing: count("existing"), failed: count("failed"), replied, invalid: (c.invalid || []).length, duplicates: c.duplicates || 0 };
  }
}

export class OutreachService {
  constructor({ store, chatwoot, templates, memories, inboxId, miaAgentId, mxPrefix = null, logger = null }) {
    Object.assign(this, { store, chatwoot, templates, memories, inboxId: Number(inboxId), miaAgentId: Number(miaAgentId) || null, logger });
    this.fixedPrefix = mxPrefix ? String(mxPrefix) : null;
    this.prefixCache = null;
    this.running = false;
  }

  inWindow(now = new Date()) { const h = mxHour(now); return h >= WINDOW.from && h < WINDOW.to; }

  // Formato de los celulares de México en este Chatwoot (+52 o +521): el de los contactos que ya existen, para
  // que la respuesta del cliente llegue a la misma conversación.
  async prefix(now = new Date()) {
    if (this.fixedPrefix) return this.fixedPrefix;
    if (this.prefixCache && now.getTime() - this.prefixCache.at < 6 * HOUR) return this.prefixCache.value;
    let with1 = 0, without1 = 0;
    try {
      const r = await this.chatwoot.listConversations({ inboxId: this.inboxId, status: "all" });
      const list = r?.data?.payload || r?.payload || [];
      for (const conv of list) {
        const d = digits(conv?.meta?.sender?.phone_number);
        if (d.length === 13 && d.startsWith("521")) with1 += 1;
        else if (d.length === 12 && d.startsWith("52")) without1 += 1;
      }
    } catch { /* sin muestra: +52 */ }
    const value = with1 > without1 ? "+521" : "+52";
    this.prefixCache = { at: now.getTime(), value, sample: with1 + without1 };
    return value;
  }

  async findContact(phone10) {
    const r = await this.chatwoot.searchContacts(phone10);
    const list = Array.isArray(r?.payload) ? r.payload : [];
    return list.find(c => digits(c?.phone_number).endsWith(phone10)) || null;
  }

  async sendOne(item, now) {
    const existing = await this.findContact(item.phone10);
    let contact = existing; let sourceId = null;
    if (existing) {
      const convs = await this.chatwoot.contactConversations(existing.id);
      const list = Array.isArray(convs?.payload) ? convs.payload : [];
      if (list.length) return { status: "existing", conversation_id: Number(list[0].id) || null };
      sourceId = (existing.contact_inboxes || []).find(ci => Number(ci?.inbox?.id) === this.inboxId)?.source_id || null;
      if (!sourceId) sourceId = (await this.chatwoot.createContactInbox(existing.id, { inbox_id: this.inboxId }))?.source_id || null;
    } else {
      const phone = `${await this.prefix(now)}${item.phone10}`;
      const created = await this.chatwoot.createContact({ inbox_id: this.inboxId, name: item.name || phone, phone_number: phone });
      contact = created?.payload?.contact || created?.payload || created;
      sourceId = (contact?.contact_inboxes || []).find(ci => Number(ci?.inbox?.id) === this.inboxId)?.source_id || null;
    }
    if (!contact?.id || !sourceId) return { status: "failed", error: "No se pudo crear el contacto en Chatwoot" };
    const conv = await this.chatwoot.createConversation({ source_id: sourceId, inbox_id: this.inboxId, contact_id: contact.id, assignee_id: this.miaAgentId, status: "open" });
    const conversationId = Number(conv?.id) || null;
    if (!conversationId) return { status: "failed", error: "No se pudo crear la conversación en Chatwoot" };
    const sent = await this.templates.sendNamed(conversationId, OUTREACH_TEMPLATE.name);
    if (!sent?.sent) return { status: "failed", conversation_id: conversationId, error: `Plantilla no enviada: ${sent?.reason || "error"}${sent?.error ? ` (${sent.error})` : ""}` };
    return { status: "sent", conversation_id: conversationId };
  }

  async tick(now = new Date()) {
    if (this.running || !this.inWindow(now)) return;
    this.running = true;
    try {
      for (const campaign of this.store.active()) {
        const since = now.getTime() - HOUR;
        const lastHour = campaign.items.filter(i => i.status === "sent" && Date.parse(i.at || "") > since).length;
        let quota = Math.min(PER_TICK, campaign.per_hour - lastHour);
        let failures = 0;
        for (let index = 0; index < campaign.items.length && quota > 0; index++) {
          const item = campaign.items[index];
          if (item.status !== "pending") continue;
          let result;
          try { result = await this.sendOne(item, now); }
          catch (error) { result = { status: "failed", error: String(error?.message || error).slice(0, 200) }; }
          this.store.updateItem(campaign.id, index, { ...result, at: iso(now) });
          if (result.status === "failed") {
            failures += 1;
            const fatal = /template_not_synced|catalog_error|no está disponible|Chatwoot 5\d\d|Chatwoot 401|Chatwoot 403/.test(result.error || "");
            if (fatal || failures >= 3) { this.store.pauseWithError(campaign.id, `Se pausó solo: ${result.error}`); break; }
            continue;
          }
          failures = 0;
          if (result.status === "sent") {
            quota -= 1;
            try { await this.memories?.merge?.(result.conversation_id, { outreach: { campaign_id: campaign.id, sent_at: iso(now), template: OUTREACH_TEMPLATE.name } }); } catch { /* la memoria no detiene el envío */ }
          }
        }
      }
    } finally { this.running = false; }
  }

  start(intervalMs = 60_000) {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(error => this.logger?.error?.("outreach_tick_error", { error: String(error?.message || error) })), intervalMs);
    this.timer.unref?.();
  }
}
