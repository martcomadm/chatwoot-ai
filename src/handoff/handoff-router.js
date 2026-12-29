import { DAY_NAMES } from "./advisor-store.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayOfWeek(date, timezone) {
  return WEEKDAYS.indexOf(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(date));
}

export class HandoffRouter {
  constructor({ config, store, chatwoot }) {
    this.config = config;
    this.store = store;
    this.chatwoot = chatwoot;
  }

  async route({ conversationId, date = new Date() }) {
    if (!this.config.handoff.enabled) return { status: "skipped", reason: "auto_handoff_disabled" };
    const day = dayOfWeek(date, this.config.ai.timezone);
    const result = await this.store.assign({
      conversationId, day,
      assignFn: async advisor => {
        const response = await this.chatwoot.assignConversation(conversationId, advisor.id);
        const responseId = Number(response?.id);
        if (Number.isFinite(responseId) && responseId !== advisor.id) throw new Error(`Chatwoot asignó a otro usuario (${responseId})`);
      },
    });
    return { ...result, group: DAY_NAMES[day] };
  }
}
