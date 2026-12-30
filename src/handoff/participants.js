// Chatwoot agrega como participante a cada asesor que recibe un chat y no lo quita al reasignar,
// así que a todos les siguen llegando avisos. El asesor asignado recibe los suyos por la asignación.
// Chatwoot lo agrega unos segundos después de asignar: por eso se limpia varias veces.
const DELAYS_MS = [3000, 20000];

export class ParticipantCleaner {
  constructor({ chatwoot, delays = DELAYS_MS }) {
    this.chatwoot = chatwoot;
    this.delays = delays;
    this.timers = new Map();
  }

  // Nunca lanza: no poder quitar participantes no debe afectar la asignación.
  async clear(id) {
    try { await this.chatwoot.setParticipants(id, []); return true; }
    catch (error) { console.warn(`Aviso quitar participantes ${id}: ${error.message}`); return false; }
  }

  later(id) {
    for (const timer of this.timers.get(id) || []) clearTimeout(timer);
    const last = this.delays.length - 1;
    this.timers.set(id, this.delays.map((delay, index) => {
      const timer = setTimeout(() => { if (index === last) this.timers.delete(id); void this.clear(id); }, delay);
      timer.unref?.();
      return timer;
    }));
  }

  // Al asignar: de inmediato, para que los avisos siguientes ya no lleguen a los anteriores, y después otra vez.
  async assigned(id) { this.later(id); await this.clear(id); }
}

// ¿Este aviso de Chatwoot dice que cambió el asesor? Cubre lo que se asigna a mano o por reglas de Chatwoot.
export function assigneeChanged(payload) {
  const changes = payload?.changed_attributes;
  return (Array.isArray(changes) ? changes : [changes]).some(change => change && typeof change === "object" && "assignee_id" in change);
}
