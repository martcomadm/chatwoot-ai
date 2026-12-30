// Si el asesor no contesta un chat nuevo dentro de la meta, el chat pasa al siguiente.
// Solo cuenta el horario de atención y solo mira chats que asignó Mía desde esta versión.
import { compact, elapsed, localClock } from "../stats/service-stats.js";

const RETRY_MS = 2 * 60 * 1000, MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export class AdvisorWatch {
  constructor({ config, store, router, chatwoot, memories, processor, audit, settings }) {
    Object.assign(this, { config, store, router, chatwoot, memories, processor, audit, settings });
    this.clock = localClock(config.ai.timezone);
    this.retryAt = new Map();
  }

  isDue(item, now) {
    const settings = this.settings(), local = this.clock(now);
    if (!settings.rotar || !this.config.handoff.enabled) return false;
    if (!settings.days.includes(local.day) || local.hour < settings.from || local.hour >= settings.to) return false;
    if ((this.retryAt.get(item.conversation_id) || 0) > now) return false;
    return elapsed(Date.parse(item.at), now, settings, this.clock) >= settings.target * 60 * 1000;
  }

  async run(now = Date.now()) {
    for (const item of this.store.watched()) {
      const id = item.conversation_id;
      if (now - Date.parse(item.at) > MAX_AGE_MS) { await this.store.stopWatching(id); continue; }
      if (!this.isDue(item, now)) continue;
      try { await this.processor.exclusive(id, () => this.check(id, now)); }
      catch (error) { this.retryAt.set(id, now + 60 * 1000); console.warn(`Aviso reasignación ${id}: ${error.message}`); }
    }
  }

  async check(id, now) {
    const item = this.store.assignment(id);
    if (!item?.watch || !this.isDue({ ...item, conversation_id: id }, now)) return;
    if (this.store.list().find(advisor => advisor.id === item.agent_id)?.fijo) return this.stop(id);
    const conversation = await this.chatwoot.getConversation(id);
    const assignee = Number(conversation?.meta?.assignee?.id || conversation?.assignee?.id);
    // Lo cerraron, lo pospusieron o alguien lo movió a mano: se respeta.
    if (!["open", "pending"].includes(String(conversation?.status || "").toLowerCase()) || assignee !== item.agent_id) return this.stop(id);
    const since = Math.floor(Date.parse(item.at) / 1000) * 1000;
    const { messages } = await this.audit.messages(id, since);
    const answered = messages.map(message => compact(message, this.config.chatwoot.agentId)).some(message => message && message[1] === "a" && message[0] >= since);
    if (answered) return this.stop(id);

    const minutes = this.settings().target;
    const result = await this.router.next({ conversationId: id, date: new Date(now) });
    if (result.status !== "completed") {
      this.retryAt.set(id, now + RETRY_MS);
      await this.processor.record(id, "advisor_rotation_failed", { from: item.agent_name, reason: result.reason || result.error });
      if (!item.avisado) {
        await this.store.markNotified(id);
        await this.processor.attempt(id, "nota sin relevo", () => this.chatwoot.sendMessage(id, `⚠️ ${item.agent_name} no ha contestado en ${minutes} min y no hay otro asesor disponible. Se queda con ${item.agent_name} hasta que haya alguien más.`, true));
      }
      return;
    }
    this.retryAt.delete(id);
    const agent = result.agent;
    await this.memories.merge(id, { handoff: { agent_id: agent.id, agent_name: agent.name, assigned_at: result.assigned_at } });
    await this.processor.record(id, "advisor_rotated", { from: item.agent_name, to: agent.name, minutes });
    await this.processor.attempt(id, "nota de cambio de asesor", () => this.chatwoot.sendMessage(id, `⏱️ ${item.agent_name} no contestó en ${minutes} min. Ahora este chat le toca a ${agent.name}.`, true));
    await this.processor.attempt(id, "quitar participantes", () => this.chatwoot.setParticipants(id, [agent.id]));
    console.log(JSON.stringify({ event: "advisor_rotated", conversationId: id, from: item.agent_id, to: agent.id }));
  }

  async stop(id) { this.retryAt.delete(id); await this.store.stopWatching(id); }
}
