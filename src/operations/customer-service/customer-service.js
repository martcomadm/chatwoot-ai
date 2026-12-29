import { CASE_KIND_LABELS, CASE_STATUSES, OPEN_STATUSES } from "./case-store.js";

// Rotación y vida de los casos de Atención a Clientes.
// - Entran: venta completada (pago validado), casos que Mia canaliza y clientes con su trámite
//   completado que vuelven a escribir (estos, de preferencia, con quien los atendió la última vez).
// - Se asignan por turnos entre las personas activas del área "Atención a Clientes" (Admin las da de
//   alta con su ID de Chatwoot); la conversación también se les asigna en Chatwoot.
// - Fuera del horario de atención el caso espera y se asigna al abrir.
// 9-dic: llamadas agendadas en Atención a Clientes. La fecha y hora se capturan en hora de la Ciudad de México.
export const CALL_TZ = "America/Mexico_City";
export const CALL_MORNING_HOUR = 9;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function tzParts(ms, timeZone = CALL_TZ) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
// "2026-12-10" + "11:30" en CDMX → instante UTC.
export function localDateTimeToUtc(date, time, timeZone = CALL_TZ) {
  const [y, m, d] = String(date).split("-").map(Number);
  const [h, mi] = String(time).split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const p = tzParts(guess, timeZone);
  const [py, pm, pd] = p.date.split("-").map(Number);
  const offset = Date.UTC(py, pm - 1, pd, p.hour, p.minute) - guess;
  return new Date(guess - offset);
}
export const callLabel = call => `${Number(call.date.slice(8, 10))}-${MONTHS[Number(call.date.slice(5, 7)) - 1]} ${call.time}`;
const callActive = c => c.scheduled_call && !c.scheduled_call.done && c.status !== "resolved";

// 9-dic: un caso que sigue en "Nuevo" (nadie lo ha tomado) más de 10 minutos genera alerta; se repite cada 30 min.
export const UNATTENDED_MINUTES = 10;
export const UNATTENDED_REPEAT_MINUTES = 30;
const clip = (t, n = 140) => { const v = String(t || "").replace(/\s+/g, " ").trim(); return v.length > n ? `${v.slice(0, n - 1)}…` : v; };

export class CustomerService {
  // autoCases (7-dic): en producción va en false: los casos solo entran con el botón "Enviar a Atención a Clientes".
  // 10-dic: unattendedAlerts apagado por defecto (se pidió desactivar la alarma de casos sin atender); el filtro
  // "Sin atender +10 min" y su etiqueta siguen en la lista.
  constructor({ store, users, chatwoot = null, notifier = null, isOpen = () => true, logger = console, autoCases = true, unattendedAlerts = false }) {
    this.autoCases = autoCases;
    this.unattendedAlerts = unattendedAlerts;
    this.store = store;
    this.users = users;
    this.chatwoot = chatwoot;
    this.notifier = notifier;
    this.isOpen = isOpen;
    this.logger = logger;
    this.lastPing = new Map();
  }

  agents() {
    return (this.users?.list?.() || []).filter(u => u.active && (u.areas || []).includes("atencion")).sort((a, b) => a.username.localeCompare(b.username));
  }

  // Siguiente persona en la rotación (o la preferida si sigue activa en el área).
  nextAgent(prefer = null) {
    const agents = this.agents();
    if (!agents.length) return null;
    if (prefer) { const p = agents.find(a => a.username === prefer); if (p) return p; }
    const last = this.store.rotationLast();
    const index = agents.findIndex(a => a.username === last);
    const next = agents[(index + 1) % agents.length];
    this.store.setRotationLast(next.username);
    return next;
  }

  // assignTo: agente de Chatwoot que ya tiene la conversación (rotación de atención humana o asignación hecha a
  // mano en Chatwoot, 6-nov). Si es una persona del área se le asigna a ella; si no, el caso muestra su nombre
  // y cualquiera de Atención lo puede tomar. No se le quita la conversación.
  async openCase({ conversation_id, kind, reason = null, sale = null, customer = {}, prefer = null, assignTo = null, silent = false }) {
    const existing = conversation_id ? this.store.openForConversation(conversation_id) : null;
    if (existing) {
      // Ya hay un caso abierto: no se duplica; se anota el nuevo motivo.
      return this.store.update(existing.case_id, {}, "case.note", { note: `${CASE_KIND_LABELS[kind] || kind}${reason ? `: ${clip(reason, 200)}` : ""}` });
    }
    const created = this.store.create({
      conversation_id, kind, reason,
      sale_id: sale?.sale_id || null,
      customer: { nombre: sale?.customer?.nombre || customer.nombre || null, telefono: sale?.customer?.telefono || customer.telefono || null, plan: sale?.sale?.plan || customer.plan || null },
    });
    if (assignTo?.id) {
      const user = this.agents().find(a => Number(a.chatwoot_agent_id) === Number(assignTo.id));
      if (user) return this.assign({ ...created, chatwoot_assignee_id: Number(assignTo.id) }, { username: user.username, silent });
      const assignee = { username: null, name: assignTo.name || `Agente ${assignTo.id}`, chatwoot_agent_id: Number(assignTo.id), assigned_at: new Date().toISOString(), external: true };
      return this.store.update(created.case_id, { assignee, pending_assignment: false }, "case.assigned", { to: null, to_name: assignee.name, chatwoot: true, by_rotation: false, external: true });
    }
    return this.assign(created, { prefer, silent });
  }

  async assign(c, { prefer = null, username = null, by = null, silent = false } = {}) {
    if (!username && !this.isOpen()) return c; // espera a la apertura (tick)
    const agent = username ? this.agents().find(a => a.username === username) : this.nextAgent(prefer);
    if (!agent) {
      const updated = this.store.update(c.case_id, { pending_assignment: true }, "case.unassigned", { reason: "sin_personas_en_area" });
      await this.notify(updated, "Caso de Atención a Clientes sin responsable", "Agrega personas al área Atención a Clientes en Admin.", this.supervisors());
      return updated;
    }
    const assignee = { username: agent.username, name: agent.name, chatwoot_agent_id: agent.chatwoot_agent_id || null, assigned_at: new Date().toISOString() };
    let chatwootAssigned = false;
    const already = Number(c.assignee?.chatwoot_agent_id || 0) === Number(agent.chatwoot_agent_id || -1) || Number(c.chatwoot_assignee_id || 0) === Number(agent.chatwoot_agent_id || -1);
    if (c.conversation_id && agent.chatwoot_agent_id && this.chatwoot?.assignConversation && !already) {
      try { await this.chatwoot.assignConversation(c.conversation_id, agent.chatwoot_agent_id); chatwootAssigned = true; }
      catch (error) { this.logger.warn?.(`Atención a Clientes: no se pudo asignar en Chatwoot ${c.conversation_id}:`, error?.message || error); }
    }
    const updated = this.store.runAs(by, () => this.store.update(c.case_id, { assignee, pending_assignment: false }, "case.assigned", { to: agent.username, to_name: agent.name, chatwoot: chatwootAssigned, by_rotation: !username }));
    if (!silent && agent.username !== by?.username) await this.notify(updated, "Nuevo caso de Atención a Clientes", `${updated.customer?.nombre || "Cliente"} · ${CASE_KIND_LABELS[updated.kind] || updated.kind}${updated.reason ? ` · ${clip(updated.reason, 80)}` : ""}`, [agent.username]);
    return updated;
  }

  supervisors() { return (this.users?.list?.() || []).filter(u => u.active && (u.areas || []).includes("supervision")).map(u => u.username); }

  async notify(c, title, body, to) {
    if (!this.notifier || !to?.length) return;
    try { await this.notifier.notify({ kind: "service", to, title, body, url: `/operations?area=atencion&case=${encodeURIComponent(c.case_id)}`, sale_id: c.case_id }); } catch {}
  }

  // El cliente escribió. Con caso abierto: aviso a su responsable (máx. uno cada 10 min).
  // Sin caso abierto y con su trámite completado: se abre un caso con quien lo atendió antes.
  async customerWrote(conversationId, text, { sale = null } = {}, nowMs = Date.now()) {
    const open = this.store.openForConversation(conversationId);
    if (open) {
      const last = this.lastPing.get(open.case_id);
      if (last !== undefined && nowMs - last < 10 * 60 * 1000) return open;
      this.lastPing.set(open.case_id, nowMs);
      if (open.assignee?.username) await this.notify(open, `${open.customer?.nombre || "Cliente"} escribió por WhatsApp`, clip(text) || "(adjunto)", [open.assignee.username]);
      return open;
    }
    if (!this.autoCases) return null;
    const previous = this.store.forConversation(conversationId).at(-1) || null;
    // Solo clientes con su trámite completado (o que ya eran casos de Atención a Clientes por eso).
    // También los clientes cuya venta cerró Atención a Clientes (28-oct): Mia no les contesta, así que alguien debe saberlo.
    if (sale?.queue === "completed" || ["completed_sale", "returning"].includes(previous?.kind) || previous?.service_sale?.active) {
      return this.openCase({ conversation_id: conversationId, kind: "returning", reason: clip(text, 200) || null, sale, customer: previous?.customer || {}, prefer: previous?.assignee?.username || null });
    }
    return null;
  }

  // Conversaciones que ya están con Atención en Chatwoot (equipo de Atención o una persona del área / de la
  // rotación de atención humana) y no tienen caso: se abre uno (6-nov, "que todos los casos que se van a
  // Atención se vean"). Solo las que tuvieron movimiento en los últimos días; si el caso anterior ya se
  // atendió, solo se abre otro cuando el cliente vuelve a escribir.
  async syncFromChatwoot({ teamId = 0, inboxId = null, miaAgentId = null, extraAgentIds = [], maxPages = 8, sinceDays = 7, cap = 30, now = Date.now() } = {}) {
    if (!this.autoCases || !this.chatwoot?.listConversations || this.syncing) return { created: 0 };
    this.syncing = true;
    let created = 0;
    try {
      const people = new Set([...this.agents().map(a => Number(a.chatwoot_agent_id)), ...extraAgentIds.map(Number)].filter(id => id > 0 && id !== Number(miaAgentId)));
      for (let page = 1; page <= maxPages && created < cap; page++) {
        const response = await this.chatwoot.listConversations({ inboxId, page });
        const items = Array.isArray(response?.data?.payload) ? response.data.payload : Array.isArray(response?.payload) ? response.payload : Array.isArray(response) ? response : [];
        for (const c of items) {
          if (created >= cap) break;
          const id = Number(c?.id || 0);
          if (!id || (inboxId && c.inbox_id != null && Number(c.inbox_id) !== Number(inboxId))) continue;
          const team = Number(c?.meta?.team?.id || c?.team_id || 0);
          const assigneeId = Number(c?.meta?.assignee?.id || c?.assignee_id || 0);
          const byTeam = Number(teamId) > 0 && team === Number(teamId);
          const byPerson = people.has(assigneeId);
          if (!byTeam && !byPerson) continue;
          const lastMs = Number(c?.last_activity_at || c?.timestamp || 0) * 1000;
          if (lastMs && now - lastMs > sinceDays * 864e5) continue;
          if (this.store.openForConversation(id)) continue;
          const previous = this.store.forConversation(id).at(-1);
          if (previous?.resolved_at) {
            const last = c?.last_non_activity_message;
            const customerAt = Number(last?.created_at || 0) * 1000;
            if (!(Number(last?.message_type) === 0 && customerAt > Date.parse(previous.resolved_at))) continue;
          }
          const name = c?.meta?.assignee?.name || null;
          const otherAgent = assigneeId && assigneeId !== Number(miaAgentId) ? { id: assigneeId, name } : null;
          await this.openCase({
            conversation_id: id, kind: "chatwoot",
            reason: byTeam ? "Está en el equipo de Atención a Clientes en Chatwoot" : `Asignado en Chatwoot a ${name || `agente ${assigneeId}`}`,
            customer: { nombre: c?.meta?.sender?.name || null },
            assignTo: otherAgent, silent: Boolean(otherAgent),
          });
          created++;
        }
        if (items.length < 25) break;
      }
    } catch (error) { this.logger.warn?.("Atención a Clientes (sincronizar con Chatwoot):", error?.message || error); }
    finally { this.syncing = false; }
    return { created };
  }

  startChatwootSync(options = {}, intervalMs = 10 * 60 * 1000) {
    const run = () => void this.syncFromChatwoot(options).catch(e => this.logger.error?.("Atención a Clientes:", e?.message || e));
    setTimeout(run, 30_000).unref?.();
    const timer = setInterval(run, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  // Casos que llegaron fuera de horario o sin personas: se asignan al abrir.
  async tick() {
    if (!this.isOpen()) return 0;
    let n = 0;
    for (const c of this.store.list({ status: "open" })) {
      if (!c.pending_assignment || c.assignee) continue;
      await this.assign(c);
      n++;
    }
    return n;
  }

  // Llamada agendada (9-dic): fecha AAAA-MM-DD y hora HH:MM de CDMX. Reemplaza la anterior si había otra.
  scheduleCall(caseId, { date, time, note = "", by = null, now = new Date() } = {}) {
    const c = this.store.get(caseId);
    if (!c) throw new Error("Caso no encontrado");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) || !/^\d{1,2}:\d{2}$/.test(String(time || ""))) throw new Error("Indica la fecha y hora de la llamada");
    const hhmm = String(time).padStart(5, "0");
    const when = localDateTimeToUtc(date, hhmm);
    if (Number.isNaN(when.getTime())) throw new Error("Indica la fecha y hora de la llamada");
    if (when.getTime() < now.getTime() - 60_000) throw new Error("Esa fecha y hora ya pasó");
    const call = { date, time: hhmm, at: when.toISOString(), note: String(note || "").trim().slice(0, 300) || null, by: by?.name || by?.username || null, by_username: by?.username || null, scheduled_at: now.toISOString(), morning_alerted: false, due_alerted: false, done: false };
    return this.store.runAs(by, () => this.store.update(caseId, { scheduled_call: call, call_history: [...(c.call_history || []), call].slice(-20) }, "case.call_scheduled", { note: `${callLabel(call)}${call.note ? ` · ${call.note}` : ""}` }));
  }

  completeCall(caseId, { note = "", by = null } = {}) {
    const c = this.store.get(caseId);
    if (!c?.scheduled_call || c.scheduled_call.done) throw new Error("Este caso no tiene una llamada agendada");
    const done = { ...c.scheduled_call, done: true, done_at: new Date().toISOString(), done_by: by?.name || by?.username || null, done_note: String(note || "").trim() || null };
    return this.store.runAs(by, () => this.store.update(caseId, { scheduled_call: done }, "case.call_done", { note: `${callLabel(done)}${done.done_note ? ` · ${done.done_note}` : ""}` }));
  }

  // Avisos de llamadas agendadas: ese día a las 9:00 (si se agendó antes de esa hora) y a la hora de la llamada.
  async checkScheduledCalls(now = new Date()) {
    const nowMs = now.getTime();
    const today = tzParts(nowMs);
    let n = 0;
    for (const c of this.store.list()) {
      if (!callActive(c)) continue;
      const call = c.scheduled_call;
      const callMs = Date.parse(call.at);
      const morningMs = localDateTimeToUtc(call.date, `${String(CALL_MORNING_HOUR).padStart(2, "0")}:00`).getTime();
      const to = c.assignee?.username && !c.assignee.external ? [c.assignee.username] : this.agents().map(a => a.username);
      const who = c.customer?.nombre || "un cliente";
      if (!call.due_alerted && nowMs >= callMs) {
        await this.notify(c, "Es hora de la llamada agendada", `Llamada con ${who} a las ${call.time}${call.note ? ` · ${call.note}` : ""}`, to);
        this.store.update(c.case_id, { scheduled_call: { ...call, due_alerted: true, morning_alerted: true } }, "case.call_alert", { kind: "due" });
        n++;
      } else if (!call.morning_alerted && today.date === call.date && nowMs >= morningMs && nowMs < callMs && Date.parse(call.scheduled_at) < morningMs) {
        await this.notify(c, "Hoy tienes una llamada agendada", `Con ${who} a las ${call.time}${call.note ? ` · ${call.note}` : ""}`, to);
        this.store.update(c.case_id, { scheduled_call: { ...call, morning_alerted: true } }, "case.call_alert", { kind: "morning" });
        n++;
      }
    }
    return n;
  }

  // Alertas de casos sin atender (9-dic): al responsable y a Supervisión; sin responsable, a todo Atención y a
  // Supervisión. Solo en horario de atención.
  async checkUnattended(nowMs = Date.now()) {
    if (!this.unattendedAlerts || !this.isOpen()) return 0;
    let n = 0;
    for (const c of this.store.list({ status: "new" })) {
      const since = Date.parse(c.assignee?.assigned_at || c.created_at || 0);
      const minutes = Math.floor((nowMs - since) / 60000);
      if (!since || minutes < UNATTENDED_MINUTES) continue;
      const last = Date.parse(c.unattended_alert_at || 0);
      if (last && nowMs - last < UNATTENDED_REPEAT_MINUTES * 60000) continue;
      const owner = c.assignee?.username && !c.assignee.external ? [c.assignee.username] : this.agents().map(a => a.username);
      const to = [...new Set([...owner, ...this.supervisors()])];
      const who = c.assignee?.name ? ` · Responsable: ${c.assignee.name}` : " · Sin responsable";
      await this.notify(c, "Caso de Atención a Clientes sin atender", `${c.customer?.nombre || "Cliente"} lleva ${minutes} min sin atender${who}`, to);
      this.store.update(c.case_id, { unattended_alert_at: new Date(nowMs).toISOString(), unattended_alerts: Number(c.unattended_alerts || 0) + 1 }, "case.unattended_alert", { minutes, to });
      n++;
    }
    return n;
  }

  setStatus(caseId, status, { note = "", by = null } = {}) {
    const c = this.store.get(caseId);
    if (!c) throw new Error("Caso no encontrado");
    if (!Object.values(CASE_STATUSES).includes(status)) throw new Error("Estado inválido");
    if (status === CASE_STATUSES.RESOLVED && !String(note || "").trim()) throw new Error("Escribe qué se resolvió");
    const patch = { status, ...(status === CASE_STATUSES.RESOLVED ? { resolved_at: new Date().toISOString() } : { resolved_at: null }) };
    return this.store.runAs(by, () => this.store.update(caseId, patch, `case.${status}`, { note: String(note || "").trim() || null }));
  }

  start(intervalMs = 60_000) {
    const timer = setInterval(() => void this.tick().then(() => this.checkUnattended()).then(() => this.checkScheduledCalls()).catch(e => this.logger.error?.("Atención a Clientes:", e?.message || e)), intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }
}

export { OPEN_STATUSES };
