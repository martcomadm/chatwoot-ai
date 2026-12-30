import express from "express";
import { fileURLToPath } from "node:url";
import { DAY_NAMES } from "../handoff/advisor-store.js";
import { dayOfWeek } from "../handoff/handoff-router.js";
import { panelPage } from "./page.js";

function dayKey(value, timezone) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

// Medianoche local de una fecha AAAA-MM-DD.
export function dayStart(date, timezone) {
  let time = Date.parse(`${date}T00:00:00Z`) - 14 * 60 * 60 * 1000;
  while (dayKey(time, timezone) < date) time += 15 * 60 * 1000;
  return time;
}

// Periodo a consultar. Las dos fechas se incluyen completas.
export function auditRange({ desde, hasta } = {}, timezone, now = Date.now()) {
  const today = dayKey(now, timezone);
  const from = desde || today, to = hasta || (from > today ? from : today);
  for (const date of [from, to]) {
    const time = Date.parse(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) throw Object.assign(new Error("Revisa las fechas"), { status: 400 });
  }
  if (from > to) throw Object.assign(new Error("La fecha inicial es posterior a la final"), { status: 400 });
  const next = new Date(Date.parse(`${to}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { from: dayStart(from, timezone), until: dayStart(next, timezone) };
}

export function createPanelRouter({ config, audit, stats, advisors, presence, presenceLog, users }) {
  const router = express.Router();
  const timezone = config.ai.timezone;
  router.use("/assets", express.static(fileURLToPath(new URL("./public/", import.meta.url)), { fallthrough: false, maxAge: "5m" }));
  router.get("/", (_req, res) => res.type("html").send(panelPage()));

  const COOKIE = "mia_sesion";
  const tokenOf = req => new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})(?:;|$)`).exec(req.get("cookie") || "")?.[1] || "";
  const setCookie = (req, res, token, maxAge) => {
    const secure = req.secure || (req.get("x-forwarded-proto") || "").split(",")[0].trim() === "https";
    res.append("Set-Cookie", `${COOKIE}=${token}; Path=/panel; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`);
  };
  // El último dato lo agrega el proxy de EasyPanel; los anteriores los puede inventar quien llama.
  const ipOf = req => (req.get("x-forwarded-for") || "").split(",").at(-1).trim() || req.socket.remoteAddress || "";
  const send = fn => async (req, res) => {
    try { res.json(await fn(req, res) ?? { ok: true }); }
    catch (error) {
      if (!error.status) console.error("Panel:", error);
      res.status(error.status || 500).json({ error: error.status ? error.message : "No se pudo guardar. Intenta de nuevo." });
    }
  };

  router.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    // Otra página no puede mandar cambios en nombre de quien tiene la sesión abierta.
    if (req.method !== "GET" && req.get("x-mia-panel") !== "1") return res.status(403).json({ error: "Solicitud no permitida." });
    next();
  }, express.json());
  router.post("/api/login", send(async (req, res) => {
    if (!users.users.length && !users.masterKey) throw Object.assign(new Error("Falta configurar INSPECTOR_ADMIN_TOKEN en el servidor."), { status: 401 });
    const { token, maxAge, user } = await users.login({ usuario: req.body?.usuario, clave: req.body?.clave, ip: ipOf(req) });
    setCookie(req, res, token, maxAge);
    return { user };
  }));
  router.post("/api/logout", send((req, res) => { users.close(tokenOf(req)); setCookie(req, res, "", 0); }));

  router.use("/api", (req, res, next) => {
    req.panelUser = users.session(tokenOf(req));
    if (!req.panelUser) return res.status(401).json({ error: "Tu sesión terminó. Entra de nuevo." });
    next();
  });
  router.get("/api/me", (req, res) => res.json({ user: req.panelUser, hayUsuarios: users.users.length > 0 }));
  router.put("/api/me/password", send(async req => {
    if (req.panelUser.maestra) throw Object.assign(new Error("La clave maestra se cambia en EasyPanel"), { status: 400 });
    await users.changePassword(req.panelUser.id, req.body || {}, tokenOf(req));
  }));
  // Con contraseña temporal solo se puede cambiarla.
  router.use("/api", (req, res, next) => req.panelUser.temporal ? res.status(403).json({ error: "Primero cambia tu contraseña temporal." }) : next());
  const need = view => (req, res, next) => req.panelUser.vistas.includes(view) ? next() : res.status(403).json({ error: "Tu acceso no permite ver esto." });
  router.use("/api/advisors", need("advisors"));
  router.use("/api/audit", need("audit"));
  router.use("/api/stats", need("stats"));
  router.use("/api/performance", need("team"));
  router.use("/api/users", need("users"));

  router.get("/api/users", (_req, res) => res.json({ items: users.list() }));
  router.post("/api/users", send(req => users.create(req.body || {})));
  router.put("/api/users/:id", send(req => ({ user: users.update(req.params.id, { rol: req.body?.rol, activo: req.body?.activo }, req.panelUser.id) })));
  router.post("/api/users/:id/reset", send(req => {
    if (req.params.id === req.panelUser.id) throw Object.assign(new Error("Cambia tu contraseña desde tu nombre, arriba a la derecha"), { status: 400 });
    return users.reset(req.params.id);
  }));
  router.delete("/api/users/:id", send(req => { users.remove(req.params.id, req.panelUser.id); }));

  router.get("/api/advisors", async (_req, res) => {
    const now = new Date();
    const today = dayOfWeek(now, timezone);
    const counts = {};
    const todayKey = dayKey(now, timezone);
    for (const item of advisors.assignmentsSince(new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString())) {
      if (dayKey(item.at, timezone) === todayKey) counts[item.agent_id] = (counts[item.agent_id] || 0) + 1;
    }
    const [directory, available] = await Promise.all([presence.directory(), presence.available()]);
    const saved = advisors.list();
    const byId = new Map(saved.map(advisor => [advisor.id, { ...advisor, missing: Array.isArray(directory) }]));
    for (const user of Array.isArray(directory) ? directory : []) {
      const id = Number(user.id);
      if (!id || id === config.chatwoot.agentId) continue;
      const name = user.available_name || user.name || `Agente ${id}`;
      byId.set(id, { id, active: false, days: [], ...byId.get(id), name, missing: false, estado: user.availability_status || null });
    }
    const items = [...byId.values()]
      .map(advisor => ({ id: advisor.id, name: advisor.name, active: advisor.active, days: advisor.days, missing: advisor.missing, estado: advisor.estado || null, hidden: Boolean(advisor.hidden), percent: advisor.percent || 0, directo: Boolean(advisor.directo), fijo: Boolean(advisor.fijo), today: counts[advisor.id] || 0 }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es"));
    res.json({
      today, todayName: DAY_NAMES[today], enabled: config.handoff.enabled, directoryOk: Array.isArray(directory),
      advisors: items,
      scheduled: advisors.queueFor(today).length, onlyAvailable: Boolean(available),
      totalToday: Object.values(counts).reduce((sum, count) => sum + count, 0),
      queue: (advisors.poolFor(today).length ? advisors.poolFor(today) : advisors.queueFor(today)).filter(advisor => !available || available.has(advisor.id) || advisor.fijo).map(advisor => byId.get(advisor.id)?.name || advisor.name),
      uncovered: advisors.uncoveredDays().map(day => DAY_NAMES[day]),
    });
  });

  router.get("/api/advisors/connections", (req, res) => {
    try {
      const { from, until } = auditRange(req.query, timezone);
      if (until - from > 32 * 24 * 60 * 60 * 1000) throw Object.assign(new Error("Elige un periodo de 31 días o menos"), { status: 400 });
      const days = [];
      for (let start = from; start < until;) {
        const middle = start + 12 * 60 * 60 * 1000, fecha = dayKey(middle, timezone), end = dayStart(dayKey(middle + 24 * 60 * 60 * 1000, timezone), timezone);
        days.push({ fecha, dia: dayOfWeek(new Date(middle), timezone), desde: start, hasta: end });
        start = end;
      }
      const list = advisors.list(), active = new Map(list.filter(item => item.active).map(item => [item.id, item]));
      res.json({
        inicio: presenceLog.startedAt(), dias: days,
        items: presenceLog.report(days, { names: new Map(list.map(item => [item.id, item.name])), hidden: new Set(list.filter(item => item.hidden).map(item => item.id)), expected: (id, day) => Boolean(active.get(id)?.days.includes(day)) }),
      });
    } catch (error) {
      if (!error.status) console.error("Conexiones:", error);
      res.status(error.status || 500).json({ error: error.status ? error.message : "No se pudo leer el registro." });
    }
  });

  router.put("/api/advisors/:id", express.json(), async (req, res) => {
    try { res.json({ ok: true, advisor: await advisors.save({ id: req.params.id, name: req.body?.name, active: req.body?.active === true, days: req.body?.days, percent: req.body?.percent, directo: req.body?.directo, fijo: req.body?.fijo }) }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });

  router.delete("/api/advisors/:id", express.json(), async (req, res) => {
    try { await advisors.remove({ id: req.params.id, name: req.body?.name }); res.json({ ok: true }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });

  const handle = fn => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (error) {
      console.warn(`Auditoría: ${error.message}`);
      res.status(error.status || 502).json({ error: error.status ? error.message : "Chatwoot no respondió. Intenta de nuevo en un momento." });
    }
  };
  router.get("/api/audit", handle(async req => {
    const { from, until } = auditRange(req.query, timezone);
    return audit.list(from, until, { entrada: "creado", actividad: "actividad" }[req.query.por] || "asignado");
  }));
  router.get("/api/stats", handle(req => {
    const { from, until } = auditRange(req.query, timezone);
    return stats.get(from, until, req.query.horario === "1");
  }));
  router.get("/api/performance", handle(req => {
    const { from, until } = auditRange(req.query, timezone);
    return stats.performance(from, until, req.query.horario !== "0");
  }));
  router.put("/api/stats/settings", express.json(), (req, res) => {
    try { res.json({ ok: true, settings: stats.setSettings(req.body) }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });
  router.get("/api/audit/:id(\\d+)", handle(req => audit.detail(Number(req.params.id))));
  router.put("/api/audit/:id(\\d+)/review", express.json(), (req, res) => {
    try { res.json({ ok: true, revision: audit.reviews.set(req.params.id, { result: req.body?.result ?? null, note: req.body?.note, activityAt: req.body?.activityAt, by: req.panelUser.nombre }) }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });
  return router;
}
