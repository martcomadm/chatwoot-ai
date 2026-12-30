export class ChatwootApi {
  constructor(config) { this.config = config; }
  async request(path, options = {}) {
    const response = await fetch(this.config.baseUrl + path, {
      signal: AbortSignal.timeout(20000),
      ...options,
      headers: { "Content-Type": "application/json", api_access_token: this.config.token, ...(options.headers || {}) },
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) throw new Error(`Chatwoot ${response.status}: ${JSON.stringify(data)}`);
    return data;
  }
  getConversation(id) { return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}`); }
  getLabels(id) { return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/labels`); }
  setLabels(id, labels) { return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/labels`, { method: "POST", body: JSON.stringify({ labels }) }); }
  sendMessage(id, content, isPrivate = false) {
    return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/messages`, {
      method: "POST", body: JSON.stringify({ content, message_type: "outgoing", private: isPrivate }),
    });
  }
  listConversations(page = 1) {
    const query = new URLSearchParams({ inbox_id: this.config.inboxId, status: "all", assignee_type: "all", sort_by: "last_activity_at_desc", page });
    return this.request(`/api/v1/accounts/${this.config.accountId}/conversations?${query}`);
  }
  listMessages(id, before = null) {
    return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/messages${before ? `?before=${Number(before)}` : ""}`);
  }
  listAgents() { return this.request(`/api/v1/accounts/${this.config.accountId}/agents`); }
  // Deja solo a estas personas como participantes; con [] los quita a todos.
  setParticipants(id, userIds) {
    return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/participants`, { method: "PATCH", body: JSON.stringify({ user_ids: userIds }) });
  }
  assignConversation(id, assigneeId) {
    return this.request(`/api/v1/accounts/${this.config.accountId}/conversations/${id}/assignments`, {
      method: "POST", body: JSON.stringify({ assignee_id: Number(assigneeId) }),
    });
  }
}
