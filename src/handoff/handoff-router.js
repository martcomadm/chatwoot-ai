import { DAY_NAMES } from "./advisor-store.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayOfWeek(date, timezone) {
  return WEEKDAYS.indexOf(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(date));
}

export class HandoffRouter {
  constructor({ config, store, chatwoot, presence = null, participants = null }) {
    this.config = config;
    this.store = store;
    this.chatwoot = chatwoot;
    this.presence = presence;
    this.participants = participants;
  }

  available() { return this.presence ? this.presence.available() : null; }
  // ¿Hay alguien a quien asignarle ahora mismo?
  async hasAdvisor(date = new Date()) {
    const available = await this.available();
    const day = dayOfWeek(date, this.config.ai.timezone), pool = this.store.poolFor(day);
    return (pool.length ? pool : this.store.queueFor(day)).some(advisor => !available || available.has(advisor.id) || advisor.fijo);
  }

  // Chat nuevo: asesor con porcentaje al que le toca, o null si va por turno.
  async arrive({ conversationId, date = new Date() }) {
    if (!this.config.handoff.enabled || this.store.assignment(conversationId)) return null;
    return this.store.decide({ day: dayOfWeek(date, this.config.ai.timezone), available: await this.available() });
  }

  route(options) { return this.run("assign", options); }
  // Siguiente asesor cuando el actual no contestó.
  next(options) { return this.run("reassign", options); }

  async run(method, { conversationId, date = new Date(), ...rest }) {
    if (!this.config.handoff.enabled) return { status: "skipped", reason: "auto_handoff_disabled" };
    const day = dayOfWeek(date, this.config.ai.timezone);
    const result = await this.store[method]({
      ...rest, conversationId, day, available: await this.available(),
      assignFn: async advisor => {
        const response = await this.chatwoot.assignConversation(conversationId, advisor.id);
        const responseId = Number(response?.id);
        if (Number.isFinite(responseId) && responseId !== advisor.id) throw new Error(`Chatwoot asignó a otro usuario (${responseId})`);
      },
    });
    if (result.status === "completed") await this.participants?.assigned(conversationId);
    return { ...result, group: DAY_NAMES[day] };
  }
}
