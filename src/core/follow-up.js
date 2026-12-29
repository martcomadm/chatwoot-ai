import { isMiaInbox } from "../chatwoot/web-channel.js";
import { clarifyNss } from "./nss-wording.js";
import { localClock } from "./business-hours.js";

export const FOLLOW_UP_EARLIEST_HOUR = 9;
import { NEED_MENU_TEXT } from "../sales/need-menu.js";

const DOC_TIPS = {
  curp: "Si no la tienes a la mano, puedes consultarla gratis en gob.mx/curp con tu nombre y fecha de nacimiento, o mandarme una foto de tu INE.",
  nss: "Si no lo tienes, dime y lo localizamos con tu CURP.",
  ine: "Puede ser una foto de frente y otra de reverso, con buena luz y sin reflejos, donde se lean bien los datos.",
};
import fs from "node:fs";
import path from "node:path";
import { stopLabels } from "../chatwoot/labels.js";
import { onboardingLabel } from "../operations/onboarding-service.js";
import { SelfSenders } from "./self-senders.js";
import { effectivePlan, discussedPlan } from "../sales/progressive-disclosure.js";

// Seguimiento automático cuando el cliente deja de contestar.
//
// Después de cada respuesta de Mia se programa una serie de recordatorios (por defecto
// a los 20 min, 3 h y 20 h). Si el cliente escribe, la serie se cancela y se vuelve a
// programar con la siguiente respuesta de Mia. Todo ocurre dentro de la ventana de 24 h
// de WhatsApp (contada desde el último mensaje del cliente). Al cerrarse la ventana sin
// respuesta, Mia manda una vez la plantilla aprobada de seguimiento (seguimiento4), en
// horario de atención, pone la etiqueta "no_contesta" y deja de escribir.

export const DEFAULT_FOLLOW_UP_MINUTES = [20, 180, 1200];
const MINUTE = 60 * 1000;
const WINDOW_MS = 24 * 60 * MINUTE;
const WINDOW_SAFETY_MS = 15 * MINUTE;   // no apurar el último minuto de la ventana
const MIN_GAP_MS = 60 * MINUTE;         // separación mínima entre dos seguimientos
export const NO_RESPONSE_LABEL = "no_contesta";
export const PAUSE_LABEL = "pausar_mia";

export function parseFollowUpMinutes(text) {
  if (!text) return DEFAULT_FOLLOW_UP_MINUTES;
  const values = String(text).split(",").map(v => Number(v.trim()));
  if (!values.length || values.some(v => !Number.isFinite(v) || v <= 0) || values.some((v, i) => i && v <= values[i - 1])) {
    throw new Error(`FOLLOWUP_MINUTES inválido: "${text}" (ejemplo: 20,180,1200)`);
  }
  return values;
}

const TEMPLATE_GAP_MS = 12 * 60 * 60 * 1000;

export class FollowUpStore {
  constructor(file) {
    this.file = file;
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(file, "utf8")) || {}; }
    catch (error) { if (error.code !== "ENOENT") console.error("NEXT: no se pudo leer la cola de seguimientos:", error.message); }
  }

  persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get(id) { return this.data[String(id)] || null; }
  set(id, entry) { this.data[String(id)] = entry; this.persist(); }
  remove(id) { if (this.data[String(id)]) { delete this.data[String(id)]; this.persist(); } }
  list() { return Object.entries(this.data).map(([id, entry]) => ({ ...entry, conversationId: Number(id) })); }
}

function planLabel(plan) { return plan === "plan_2" ? "Plan 2" : plan === "plan_1" ? "Plan 1" : null; }

function currentPlan(memory = {}) {
  // Solo si ya se le habló de un plan: tras la apertura del anuncio de pensión ("¿hace cuánto dejaste
  // de cotizar?") salía "¿Te quedó alguna duda sobre el Plan 1?" sin haberle mencionado ningún plan
  // (casos reales 20 y 21-oct).
  const cycle = memory.sales_cycle || {};
  const mentioned = cycle.selected_plan || cycle.recommended_plan || cycle.last_plan || (cycle.pitched_plans || []).length || (cycle.explained_plans || []).length
    || /\bplan\s*[12]\b/i.test(String(memory.ultima_respuesta_agente || ""));
  if (!mentioned) return null;
  // 18-nov (#11896, #11933): si lo último fue "¿hace cuánto dejaste de cotizar…?" y aún no se le explicó ningún plan,
  // el seguimiento retoma esa pregunta (no "¿Te quedó alguna duda sobre el Plan 1?").
  const explained = (cycle.pitched_plans || []).length || (cycle.explained_plans || []).length || cycle.selected_plan;
  if (!explained && /dejaste de cotizar/i.test(String(memory.ultima_respuesta_agente || "")) && !/\bplan\s*[12]\b/i.test(String(memory.ultima_respuesta_agente || ""))) return null;
  // Mismo criterio que el resto de Mia: plan elegido > AFORE/INFONAVIT > recomendado > necesidad.
  return discussedPlan(memory) || (cycle.pitched_plans || []).at(-1) || null;
}

function pensionContext(memory = {}) {
  return Boolean(memory.commercial_need?.retirement) || /dejaste de cotizar|empezaste a cotizar|tu pensi[oó]n/i.test(String(memory.ultima_respuesta_agente || ""));
}

// Mensaje según dónde se quedó la conversación. null = no corresponde dar seguimiento.
export function followUpMessage(memory = {}, step = 0) {
  const authorized = Boolean(memory.sales_cycle?.authorized);
  if (authorized) {
    const ops = memory.operations || {};
    if (ops.documents_complete) return null; // ya lo atiende el equipo de Operaciones
    if (altaOnHold(memory)) return null; // alta agendada para otro día: no se le insiste mientras llega
    if (startDateOnHold(memory)) return null; // dijo "hasta el jueves": no se le piden documentos antes de ese día
    const key = ops.onboarding_next || ops.documents_missing?.[0] || null;
    const doc = key ? `tu ${onboardingLabel(key)}` : "la documentación pendiente";
    // 4-nov (punto 4): de 8 que aceptaron, 3 no completaron documentos. Los recordatorios dicen cómo
    // conseguir lo que falta y el último ofrece que un asesor le llame para ayudarle.
    const tip = DOC_TIPS[key] ? ` ${DOC_TIPS[key]}` : "";
    return [
      `¿Pudiste conseguir ${doc}?${tip} ${key === "nss" ? "Si ya lo tienes, envíamelo" : "Cuando la tengas, envíamela"} por aquí y seguimos con tu trámite.`,
      `Tu expediente sigue abierto y solo falta ${doc} para que podamos darte de alta.${tip} Si se te complica algo, dime y te ayudo.`,
      "¿Prefieres que un asesor te llame y te ayude a completar tu expediente? Dime sí y a qué hora te queda bien, y te marcamos a este número.",
    ][Math.min(step, 2)];
  }
  const plan = planLabel(currentPlan(memory));
  if (plan) {
    return [
      // 16-dic: guía de voz de Mia.
      `¿Te quedó alguna duda sobre el ${plan}? Aquí estoy para resolverla, sin prisa.`,
      `Hola de nuevo. ¿Te gustaría que iniciemos tu trámite con el ${plan}? Si tienes alguna duda, con gusto te la resuelvo.`,
      // 4-nov (punto 3): el último seguimiento ofrece una llamada; a mucha gente le es más fácil hablar que escribir.
      `¿Prefieres que un asesor te llame unos minutos y te explique el ${plan} con calma? Dime sí y a qué hora te queda bien, y te marcamos a este número.`,
    ][Math.min(step, 2)];
  }
  if (pensionContext(memory)) {
    return [
      "¿Sigues por aquí? Si me dices hace cuánto dejaste de cotizar y en qué año empezaste a cotizar, te explico cómo puedes seguir sumando semanas para tu pensión.",
      // 4-nov: el segundo seguimiento ofrece opciones numeradas (responder "2" es más fácil que contar su historial).
      NEED_MENU_TEXT,
      "¿Prefieres que un asesor te llame unos minutos y revise contigo cómo seguir sumando semanas para tu pensión? Dime sí y a qué hora te queda bien, y te marcamos a este número.",
    ][Math.min(step, 2)];
  }
  return [
    "¿Sigues por aquí? Con gusto te ayudo a revisar qué plan se ajusta mejor a lo que buscas.",
    NEED_MENU_TEXT,
    "¿Prefieres que un asesor te llame unos minutos y te explique las opciones con calma? Dime sí y a qué hora te queda bien, y te marcamos a este número.",
  ][Math.min(step, 2)];
}

function labelNames(conversation) {
  const raw = conversation?.labels || conversation?.meta?.labels || [];
  return raw.map(label => (typeof label === "string" ? label : label?.title || label?.name)).filter(Boolean);
}

function publicMessages(conversation) {
  const list = Array.isArray(conversation?.messages) ? conversation.messages : [];
  return list.filter(m => m && m.private !== true && [0, 1, "incoming", "outgoing"].includes(m.message_type))
    .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
}

const isIncoming = m => m?.message_type === 0 || m?.message_type === "incoming";

export class FollowUpService {
  constructor({ store, chatwoot, labels, memories, config, inspectorEvents = null, isOpen = () => true, isMiaPaused = () => false, minutes = DEFAULT_FOLLOW_UP_MINUTES, sentTexts = new Set(), selfSenders = null, templates = null }) {
    this.templates = templates;
    this.store = store;
    this.chatwoot = chatwoot;
    this.labels = labels;
    this.memories = memories;
    this.config = config;
    this.inspectorEvents = inspectorEvents;
    this.isOpen = isOpen;
    this.isMiaPaused = isMiaPaused;
    this.offsets = minutes.map(m => m * MINUTE);
    this.selfSenders = selfSenders || new SelfSenders();
    this.sentTexts = sentTexts; // textos que manda Mia mientras espera (p.ej. aviso de horario)
    this.running = false;
  }
  // 7-dic (#12882): un cliente se quejó del seguimiento de las 7:00 a.m. en domingo (eran las 6:00 en su zona).
  // Los seguimientos automáticos salen dentro del horario y nunca antes de las 9:00 (hora del centro de México).
  canSendNow(now = new Date()) {
    if (!this.isOpen(now)) return false;
    return localClock(now, this.config?.ai?.timezone || "America/Mexico_City").hour >= FOLLOW_UP_EARLIEST_HOUR;
  }


  async record(id, type, data) {
    try { await this.inspectorEvents?.record?.(id, type, data); } catch {}
  }

  // Mia acaba de contestar: empieza (o reinicia) la serie de seguimientos.
  afterReply(conversationId, { customerAt = new Date(), now = new Date(), reply = "", notBefore = null } = {}) {
    const texts = reply ? [String(reply).replace(/\s+/g, " ").trim()] : [];
    this.store.set(conversationId, { mia_at: now.toISOString(), customer_at: new Date(customerAt).toISOString(), sent: 0, last_sent_at: null, texts, not_before: notBefore ? new Date(notBefore).toISOString() : null });
  }

  // El cliente escribió: se cancela lo pendiente.
  customerWrote(conversationId) { this.store.remove(conversationId); }

  // Cancelación explícita (rechazo, handoff, pausa por paciencia…).
  cancel(conversationId) { this.store.remove(conversationId); }

  dueAt(entry) {
    const step = Number(entry.sent || 0);
    if (step >= this.offsets.length) return null;
    const base = Date.parse(entry.mia_at) + this.offsets[step];
    const gap = entry.last_sent_at ? Date.parse(entry.last_sent_at) + MIN_GAP_MS : 0;
    // El cliente dijo cuándo ("el lunes", "mañana"): no se le escribe antes.
    return Math.max(base, gap, Date.parse(entry.not_before || "") || 0);
  }

  windowEnd(entry) { return Date.parse(entry.customer_at) + WINDOW_MS - WINDOW_SAFETY_MS; }

  // ¿Sigue siendo un chat que Mia debe atender? Devuelve el motivo si no.
  ineligible(conversation, entry) {
    if (!isMiaInbox(this.config, conversation?.inbox_id || conversation?.inbox?.id)) return "other_inbox";
    const assignee = Number(conversation?.meta?.assignee?.id || conversation?.assignee?.id || 0);
    if (assignee && assignee !== Number(this.config.chatwoot.agentId)) return "reassigned";
    if (["resolved", "closed"].includes(String(conversation?.status || "").toLowerCase())) return "closed";
    const labels = labelNames(conversation);
    if (labels.includes(PAUSE_LABEL)) return "paused_label";
    if (labels.some(label => stopLabels.has(label))) return "stop_label";
    const messages = publicMessages(conversation);
    const last = messages.at(-1);
    if (last && isIncoming(last)) return "customer_wrote";
    // Si lo último que recibió el cliente es el aviso de horario, el chat lo retoma la apertura, no un seguimiento.
    if (last && /^¡Gracias por escribir a MARTCOM! Nuestro horario de atención es/.test(String(last.content || "").trim())) return "after_hours_notice";
    const since = Date.parse(entry.mia_at) / 1000 - 5;
    const ignored = new Set([...this.sentTexts].map(t => String(t).replace(/\s+/g, " ").trim()));
    const humanReplied = messages.some(m => !isIncoming(m)
      && !this.selfSenders?.isOwn?.(m)
      && Number(m.created_at || 0) >= since
      && String(m.sender_type || m.sender?.type || "").toLowerCase() === "user"
      && (this.selfSenders?.tracking || Number(m.sender_id || m.sender?.id || 0) !== Number(this.config.chatwoot.agentId))
      && !ignored.has(String(m.content || "").replace(/\s+/g, " ").trim())
      && !(entry.texts || []).includes(String(m.content || "").replace(/\s+/g, " ").trim()));
    if (humanReplied) return "human_replied";
    // 3-dic (#12648): lo que el equipo escribe desde Operaciones sale con la cuenta de Mia y no cuenta arriba; se
    // reconoce por team_messages (la asesora ya le había llamado y escrito, y al día siguiente salió el seguimiento).
    const conversationId = entry.conversationId ?? conversation?.id;
    const teamAfter = (this.memories?.get?.(conversationId)?.team_messages || []).some(t => Date.parse(t.at || "") / 1000 >= since);
    if (teamAfter) return "human_replied";
    return null;
  }

  async tick(now = new Date()) {
    if (this.running || this.isMiaPaused()) return { sent: 0 };
    this.running = true;
    let sent = 0;
    try {
      for (const entry of this.store.list()) {
        const id = entry.conversationId;
        // Antes del día que dijo el cliente no sale nada, ni la plantilla (caso real 22-oct: dijo "el lunes"
        // y a los 20 minutos recibió "¿Pudiste conseguir tu CURP?").
        if (entry.not_before && now.getTime() < Date.parse(entry.not_before)) continue;
        // Pidió que no le escribamos (5-nov): se cancela la serie.
        if (this.memories.get(id)?.no_contact) { this.store.remove(id); await this.record(id, "followup_cancelled", { reason: "no_contact" }); continue; }
        // Omitido desde Chats de Mia (11-nov): no se le escribe más.
        if (this.memories.get(id)?.mia_omitted?.active) { this.store.remove(id); await this.record(id, "followup_cancelled", { reason: "omitted" }); continue; }
        const windowClosed = now.getTime() > this.windowEnd(entry);
        const due = this.dueAt(entry);
        if (!windowClosed && (due === null || now.getTime() < due || !this.canSendNow(now))) continue;
        // La plantilla de 24 h se manda en horario de atención; mientras tanto se espera.
        const useTemplate = windowClosed && this.templates?.enabled?.("followUp24h");
        if (useTemplate && !this.canSendNow(now)) continue;
        // La plantilla no sale pegada al último seguimiento (casos 19 y 20-oct: seguimiento a las
        // 7:00 y plantilla a las 7:50): espera al menos 12 h desde el último mensaje de Mia.
        const lastTouch = Math.max(Date.parse(entry.last_sent_at || "") || 0, Date.parse(entry.mia_at || "") || 0);
        if (useTemplate && lastTouch && now.getTime() - lastTouch < TEMPLATE_GAP_MS) continue;

        let conversation;
        try { conversation = await this.chatwoot.getConversation(id); }
        catch (error) { await this.record(id, "followup_error", { error: String(error?.message || error).slice(0, 300) }); continue; }
        const reason = this.ineligible(conversation, entry);
        if (reason) { this.store.remove(id); await this.record(id, "followup_cancelled", { reason }); continue; }

        if (windowClosed) {
          // Se cerró la ventana de 24 h sin respuesta: etiqueta y fin de la serie.
          this.store.remove(id);
          let template = null;
          // Solo si aún tiene sentido insistir (p. ej. no a quien ya entregó todo).
          // Una sola plantilla de 24 h por día, la mande el seguimiento o Mia al contestar fuera de la ventana.
          const memoryNow = this.memories.get(id) || {};
          const templateRecently = now.getTime() - (Date.parse(memoryNow.reengage_template_at || "") || 0) < 24 * 60 * 60 * 1000;
          if (useTemplate && !templateRecently && followUpMessage(memoryNow, 0) !== null) {
            template = await this.templates.send(id, "followUp24h");
            await this.record(id, template.sent ? "followup_template_sent" : "followup_template_failed", template);
            if (template.sent) await this.memories.set(id, { ...memoryNow, reengage_template_at: now.toISOString() });
          }
          if (Number(entry.sent || 0) > 0 || template?.sent) {
            await this.labels.mergeSafe(id, [NO_RESPONSE_LABEL], [], conversation);
            await this.record(id, "followup_no_response", { sent: entry.sent, template: Boolean(template?.sent) });
          }
          continue;
        }

        const memory = this.memories.get(id);
        // El cliente ya pospuso, se despidió o dijo "no gracias" después de programarse la serie:
        // no se le vuelve a escribir (caso real: Silvia, 16-oct).
        const deferredAt = Date.parse(memory?.sales_cycle?.deferral_at || "");
        if (Number.isFinite(deferredAt) && deferredAt >= Date.parse(entry.mia_at) - 1000) {
          this.store.remove(id); await this.record(id, "followup_cancelled", { reason: "customer_deferred" }); continue;
        }
        // No repetir un seguimiento que el cliente ya recibió en esta conversación.
        const used = new Set(memory.followups_sent || []);
        let text = null;
        for (let k = Number(entry.sent || 0); k < 3 && !text; k++) {
          const candidate = followUpMessage(memory, k);
          if (candidate === null) break;
          // 16-dic: el 1er seguimiento cambió de redacción; quien ya recibió la anterior no lo recibe otra vez.
          const legacy = candidate.replace("Aquí estoy para resolverla, sin prisa.", "Con gusto te la resuelvo.");
          if (!used.has(candidate) && !used.has(legacy)) text = candidate;
        }
        if (!text) { this.store.remove(id); await this.record(id, "followup_cancelled", { reason: "not_applicable" }); continue; }
        // Pruebas A/B del menú del segundo seguimiento (4-nov).
        const original = text;
        // 9-nov: también los seguimientos a quien ya vio el plan (followup:plan:0/1/2).
        let slot = "followup:menu";
        let hit = this.experiments?.apply?.(slot, id, text);
        for (let k = 0; !hit && k < 3; k++) { slot = `followup:plan:${k}`; hit = this.experiments?.apply?.(slot, id, text, { nombre: memory.primer_nombre || memory.nombre || "" }); }
        if (hit) text = hit.text;
        const experiments = hit?.experiment ? { ...(memory.experiments || {}), [hit.experiment]: memory.experiments?.[hit.experiment] || { variant: hit.variant, at: now.toISOString(), slot } } : memory.experiments;
        await this.chatwoot.sendMessage(id, clarifyNss(text));
        await this.memories.set(id, { ...memory, ...(experiments ? { experiments } : {}), ultima_respuesta_agente: text, ultima_pregunta: null, followups_sent: [...new Set([...used, original, text])] });
        const { conversationId: _omit, ...stored } = entry;
        this.store.set(id, { ...stored, sent: Number(entry.sent || 0) + 1, last_sent_at: now.toISOString(), texts: [...(entry.texts || []), text.replace(/\s+/g, " ").trim()] });
        await this.record(id, "followup_sent", { step: Number(entry.sent || 0) + 1, text });
        sent++;
      }
    } finally { this.running = false; }
    return { sent };
  }

  start(intervalMs = 60_000) {
    const timer = setInterval(() => void this.tick().catch(error => console.error("NEXT seguimientos:", error?.message || error)), intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }
}

// Cuándo dijo el cliente que retoma: "mañana", "el lunes", "en dos horas", "al rato". null si no lo dijo.
// Hora del centro de México (UTC-6, sin horario de verano); los días se retoman a las 9:00.
const DAYS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
export function customerResumeAt(text = "", now = new Date()) {
  const v = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
  const OFFSET = -6 * 3600 * 1000;
  const localNow = new Date(now.getTime() + OFFSET);
  const atNine = daysAhead => { const d = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + daysAhead, 9, 0)); return new Date(d.getTime() - OFFSET); };
  const hours = v.match(/\ben (una|dos|tres|cuatro|\d+) horas?\b/);
  if (hours) { const n = { una: 1, dos: 2, tres: 3, cuatro: 4 }[hours[1]] || Number(hours[1]); return new Date(now.getTime() + Math.min(n, 12) * 3600 * 1000); }
  if (/\bpasado manana\b/.test(v)) return atNine(2);
  if (/\bmanana\b/.test(v)) return atNine(1);
  const day = v.match(/\b(?:el|este|el proximo|el siguiente)\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/);
  if (day) { let diff = (DAYS[day[1]] - localNow.getUTCDay() + 7) % 7; if (diff === 0) diff = 7; return atNine(diff); }
  if (/\b(?:la (?:proxima|otra|siguiente) semana)\b/.test(v)) return atNine(((8 - localNow.getUTCDay()) % 7) || 7);
  if (/\b(?:al rato|en un rato|mas tarde|en la tarde|en la noche|hoy voy a buscar|voy hoy a buscar|llegando a (?:la )?casa|cuando llegue)\b/.test(v)) return new Date(now.getTime() + 3 * 3600 * 1000);
  return null;
}

// Alta agendada por Captura para un día que aún no llega (11-nov).
export function altaOnHold(memory = {}, now = new Date()) {
  const date = memory?.operations?.scheduled_alta;
  const start = date ? Date.parse(`${date}T00:00:00-06:00`) : NaN;
  return Number.isFinite(start) && now.getTime() < start;
}

// El cliente aceptó con fecha ("sería hasta el jueves para asegurar el dinero", 10-nov: aceptó y el mismo día
// recibió dos recordatorios de su CURP). Hasta ese día no se le insiste; si la fecha no se puede calcular
// ("en la quincena"), se esperan 48 horas.
export function startDateOnHold(memory = {}, now = new Date()) {
  const s = memory?.sales_cycle?.scheduled_start;
  const at = Date.parse(s?.at || "");
  if (!s || !Number.isFinite(at)) return false;
  const resume = customerResumeAt(`${s.text || ""} ${s.when || ""}`, new Date(at));
  const until = resume && resume.getTime() - at > 12 * 3600 * 1000 ? resume.getTime() : at + 48 * 3600 * 1000;
  return now.getTime() < until;
}

// Versión B del primer seguimiento (A/B desde el 11-nov): quita el miedo a pagar por adelantado.
export const FOLLOWUP_PAY_AFTER_B = "¿Te quedó alguna duda sobre el {plan}? Recuerda que para iniciar no pagas nada: tu primer pago es hasta que tú mismo compruebas en el IMSS que tu alta ya está vigente.";
