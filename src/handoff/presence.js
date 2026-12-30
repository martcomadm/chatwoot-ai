// Estado de cada asesor en Chatwoot: online (Disponible), busy (Ocupado) u offline (Desconectado).
const CACHE_MS = 15 * 1000;

export class AdvisorPresence {
  constructor({ chatwoot, enabled = () => true, now = Date.now }) {
    Object.assign(this, { chatwoot, enabled, now, cache: null });
  }

  // Lista de usuarios de Chatwoot, o null si no se pudo leer.
  directory() {
    if (this.cache && this.now() - this.cache.at < CACHE_MS) return this.cache.promise;
    const promise = Promise.resolve().then(() => this.chatwoot.listAgents())
      .then(list => { if (!Array.isArray(list)) throw new Error("respuesta inesperada"); return list; })
      .catch(error => { this.cache = null; console.warn(`No se pudo leer la disponibilidad en Chatwoot: ${error.message}`); return null; });
    this.cache = { at: this.now(), promise };
    return promise;
  }

  // Ids disponibles. null = no filtrar (está apagado o Chatwoot no respondió): es mejor asignar que perder el chat.
  async available() {
    if (!this.enabled()) return null;
    const list = await this.directory();
    if (!list || !list.some(user => user.availability_status)) return null;
    return new Set(list.filter(user => user.availability_status === "online").map(user => Number(user.id)));
  }
}
