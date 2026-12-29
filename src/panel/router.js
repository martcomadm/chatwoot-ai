import express from "express";
import { fileURLToPath } from "node:url";
import { DAY_NAMES } from "../handoff/advisor-store.js";
import { dayOfWeek } from "../handoff/handoff-router.js";
import { hasNeed, missingData, needText } from "../core/capture.js";
import { panelPage } from "./page.js";

function dayKey(value, timezone) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function chatRow(memory, config) {
  const handoff = memory.handoff || {};
  const status = handoff.status === "completed" ? "asignado"
    : handoff.status === "pending" ? "sin_asesor"
      : ["manual", "external"].includes(handoff.status) ? "atendido" : "con_mia";
  return {
    id: memory.id,
    nombre: memory.nombre || null,
    necesidad: hasNeed(memory) ? needText(memory) : null,
    status,
    asesor: handoff.agent_name || null,
    motivo: handoff.reason || null,
    error: status === "sin_asesor" ? handoff.last_error : null,
    faltan: missingData(memory),
    hora: status === "asignado" ? handoff.assigned_at : memory.actualizado_en,
    url: `${config.chatwoot.baseUrl}/app/accounts/${config.chatwoot.accountId}/conversations/${memory.id}`,
  };
}

export function createPanelRouter({ config, memories, advisors, chatwoot, authorized }) {
  const router = express.Router();
  const timezone = config.ai.timezone;
  router.use("/assets", express.static(fileURLToPath(new URL("./public/", import.meta.url)), { fallthrough: false, maxAge: "5m" }));
  router.get("/", (_req, res) => res.type("html").send(panelPage()));

  router.use("/api", (req, res, next) => {
    if (!config.inspector.adminToken) return res.status(401).json({ error: "Falta configurar INSPECTOR_ADMIN_TOKEN en el servidor." });
    if (!authorized(req)) return res.status(401).json({ error: "Clave incorrecta." });
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/api/advisors", async (_req, res) => {
    const now = new Date();
    const today = dayOfWeek(now, timezone);
    const counts = {};
    const todayKey = dayKey(now, timezone);
    for (const item of advisors.assignmentsSince(new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString())) {
      if (dayKey(item.at, timezone) === todayKey) counts[item.agent_id] = (counts[item.agent_id] || 0) + 1;
    }
    let directory = null;
    try { directory = await chatwoot.listAgents(); }
    catch (error) { console.warn(`Panel: no se pudo leer la lista de usuarios de Chatwoot: ${error.message}`); }

    const saved = advisors.list();
    const byId = new Map(saved.map(advisor => [advisor.id, { ...advisor, missing: Array.isArray(directory) }]));
    for (const user of Array.isArray(directory) ? directory : []) {
      const id = Number(user.id);
      if (!id || id === config.chatwoot.agentId) continue;
      const name = user.available_name || user.name || `Agente ${id}`;
      byId.set(id, { id, active: false, days: [], ...byId.get(id), name, missing: false });
    }
    const items = [...byId.values()]
      .map(advisor => ({ id: advisor.id, name: advisor.name, active: advisor.active, days: advisor.days, missing: advisor.missing, hidden: Boolean(advisor.hidden), today: counts[advisor.id] || 0 }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es"));
    res.json({
      today, todayName: DAY_NAMES[today], enabled: config.handoff.enabled, directoryOk: Array.isArray(directory),
      advisors: items,
      queue: advisors.queueFor(today).map(advisor => byId.get(advisor.id)?.name || advisor.name),
      uncovered: advisors.uncoveredDays().map(day => DAY_NAMES[day]),
    });
  });

  router.put("/api/advisors/:id", express.json(), async (req, res) => {
    try { res.json({ ok: true, advisor: await advisors.save({ id: req.params.id, name: req.body?.name, active: req.body?.active === true, days: req.body?.days }) }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.delete("/api/advisors/:id", express.json(), async (req, res) => {
    try { await advisors.remove({ id: req.params.id, name: req.body?.name }); res.json({ ok: true }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.get("/api/chats", (req, res) => {
    const days = Math.min(31, Math.max(1, Number(req.query.days) || 1));
    const from = dayKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000, timezone);
    const items = memories.list()
      .filter(memory => (dayKey(memory.actualizado_en, timezone) || "") >= from)
      .map(memory => chatRow(memory, config));
    res.json({ items });
  });
  return router;
}
