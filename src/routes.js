import express from "express";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { CORE_VERSION, INSPECTOR_VERSION } from "./version.js";
import { inspectorPage } from "./inspector/page.js";
import { buildAlerts, dashboardStats, explainDecision, filterConversations, summarizeConversation, uniqueFilterOptions } from "./inspector/inspector-service.js";
import { buildDiagnostics } from "./inspector/diagnostics-service.js";
import { conversationProgress, handoffMetrics, rotationOverview, slotStates } from "./inspector/operations-service.js";
import { conversationIdOf, inboxIdOf, isContact, isIncoming, messageOf, messagesOf } from "./utils/conversation.js";
import { createPanelRouter } from "./panel/router.js";
import { assigneeChanged } from "./handoff/participants.js";
import { buildAnalytics } from "./inspector/analytics-service.js";

export function createRouter({ config, memories, buffer, inspectorEvents, advisors, chatwoot, audit, stats, users, presence, presenceLog, participants }) {
  const router = express.Router();
  const inspectorPublicPath = fileURLToPath(new URL("./inspector/public/", import.meta.url));
  router.use("/inspector/assets", express.static(inspectorPublicPath, {
    fallthrough: false,
    maxAge: "5m",
    etag: true,
  }));


  // Comparación en tiempo constante para no filtrar el token por diferencias de tiempo.
  function safeEqual(received, expected) {
    if (typeof received !== "string" || !expected) return false;
    const a = Buffer.from(received);
    const b = Buffer.from(String(expected));
    return a.length === b.length && timingSafeEqual(a, b);
  }
  // Solo por header: ?token= en la URL queda guardado en logs del proxy y del historial.
  function inspectorAuthorized(req) {
    if (!config.inspector.token) return false;
    return safeEqual(req.get("x-inspector-token"), config.inspector.token);
  }
  function inspectorAdminAuthorized(req) {
    if (!config.inspector.adminToken) return false;
    return safeEqual(req.get("x-inspector-admin-token"), config.inspector.adminToken);
  }

  router.get("/inspector", (_req, res) => res.type("html").send(inspectorPage()));
  router.get("/inspector/api/health", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    const diagnostics = buildDiagnostics({ config, memories, inspectorEvents });
    res.json({ status: "ok", overall: diagnostics.overall, version: CORE_VERSION, inspectorVersion: INSPECTOR_VERSION, architecture: "modular", lastEventAt: inspectorEvents.stats?.().lastEventAt || null, autoHandoff: config.handoff.enabled, diagnostics });
  });
  router.get("/inspector/api/dashboard", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    const all = (typeof memories.list === "function" ? memories.list() : Object.entries(memories.data || {}).map(([id]) => ({ id: Number(id), ...memories.get(Number(id)) })))
      .filter(memory => Number.isFinite(Number(memory.id)))
      .map(memory => summarizeConversation(memory, inspectorEvents.get(Number(memory.id)), memory.id));
    const events = typeof inspectorEvents.listAll === "function" ? inspectorEvents.listAll() : [];
    const filtered = filterConversations(all, req.query, config.ai.timezone);
    const ids = new Set(filtered.map(item=>Number(item.id)));
    const filteredEvents = events.filter(event=>ids.has(Number(event.conversationId)));
    res.json({ stats: dashboardStats(filtered, filteredEvents), filters: uniqueFilterOptions(all), handoffs: handoffMetrics(filtered), rotations: rotationOverview(advisors, config.ai.timezone), range:{from:req.query.from||null,to:req.query.to||null} });
  });
  router.get("/inspector/api/diagnostics", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    res.json(buildDiagnostics({ config, memories, inspectorEvents }));
  });
  router.get("/inspector/api/conversations", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    const allMemories = typeof memories.list === "function"
      ? memories.list()
      : Object.entries(memories.data || {}).map(([id]) => ({ id: Number(id), ...memories.get(Number(id)) }));
    const items = allMemories
      .filter(memory => Number.isFinite(Number(memory.id)))
      .map(memory => summarizeConversation(memory, inspectorEvents.get(Number(memory.id)), memory.id));
    res.json({ items: filterConversations(items, req.query, config.ai.timezone) });
  });
  router.get("/inspector/api/conversations/:conversationId", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    const id = Number(req.params.conversationId);
    if (!id) return res.status(400).json({ error: "conversation_id inválido" });
    const memory = memories.get(id);
    const timeline = inspectorEvents.get(id);
    res.json({
      conversationId: id,
      memory,
      timeline,
      alerts: buildAlerts(memory, timeline),
      explanation: explainDecision(memory, timeline),
      diagnostics: buildDiagnostics({ config, memories, inspectorEvents }),
      progress: conversationProgress(memory),
      slots: slotStates(memory),
      rotations: rotationOverview(advisors, config.ai.timezone),
    });
  });


  router.get("/inspector/api/analytics", (req,res)=>{
    if(!inspectorAuthorized(req)) return res.status(401).json({error:"Token del Inspector inválido"});
    try{
      return res.json(buildAnalytics({
        memories:typeof memories.list==="function"?memories.list():[],
        events:inspectorEvents?.list?inspectorEvents.list():[],
        from:req.query.from||null,to:req.query.to||null,timezone:config.ai.timezone
      }));
    }catch(error){
      console.error("Analytics error:",error);
      return res.status(500).json({error:"No se pudo generar Analytics",detail:error.message});
    }
  });

  router.use("/panel", createPanelRouter({ config, audit, stats, advisors, presence, presenceLog, users }));

  router.get("/", (_req, res) => res.json({
    service: "martcom-ai-sales-intelligence",
    version: CORE_VERSION,
    status: "ok",
    architecture: "modular",
    memory_file: config.storage.memoryFile,
    advisors_file: config.storage.advisorsFile,
    auto_handoff: config.handoff.enabled,
    message_buffer_ms: config.ai.bufferMs,
    schedule: `${config.ai.startHour}:00-${config.ai.endHour}:00 ${config.ai.timezone}`,
    inbox_id: config.chatwoot.inboxId,
    agent_id: config.chatwoot.agentId,
  }));

  router.get("/health", (_req, res) => res.json({ status: "ok", version: CORE_VERSION, timestamp: new Date().toISOString() }));
  // La memoria contiene datos personales (nombre, CURP): exige token del Inspector.
  router.get("/memory/:conversationId", (req, res) => {
    if (!inspectorAuthorized(req)) return res.status(401).json({ error: "Token del Inspector inválido" });
    const id = Number(req.params.conversationId);
    if (!id) return res.status(400).json({ error: "conversation_id inválido" });
    res.json(memories.get(id));
  });
  router.delete("/memory/:conversationId", async (req, res) => {
    // Antes, sin WEBHOOK_SECRET configurado cualquiera podía borrar memoria.
    const secretOk = Boolean(config.webhookSecret) && req.query.secret === config.webhookSecret;
    if (!secretOk && !inspectorAdminAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    const id = Number(req.params.conversationId);
    if (!id) return res.status(400).json({ error: "conversation_id inválido" });
    await memories.clear(id);
    res.json({ deleted: true, conversationId: id });
  });

  router.post("/webhook/chatwoot", (req, res) => {
    if (config.webhookSecret && req.query.secret !== config.webhookSecret) return res.status(401).json({ error: "unauthorized" });
    res.status(200).json({ received: true });
    const event = String(req.body?.event || "");
    const id = conversationIdOf(req.body);
    if (!id) return;

    if (event === "message_created") {
      const message = messageOf(req.body);
      if (!message?.id || inboxIdOf(req.body) !== config.chatwoot.inboxId || !isIncoming(message) || message.private === true || !isContact(message)) return;
      buffer.enqueue(id, message, "message_created", req.body);
    } else if (event === "conversation_updated") {
      const conversation = req.body?.conversation || req.body;
      const inbox = Number(conversation?.inbox_id || conversation?.inbox?.id || inboxIdOf(req.body));
      const agent = Number(conversation?.meta?.assignee?.id || conversation?.assignee?.id || req.body?.assignee?.id);
      if (inbox && inbox !== config.chatwoot.inboxId) return;
      if (inbox && assigneeChanged(req.body)) participants?.later(id);
      if (agent && agent !== config.chatwoot.agentId) return;
      const messages = messagesOf(conversation);
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index];
        if (message && isIncoming(message) && !message.private && isContact(message)) {
          buffer.enqueue(id, message, "conversation_updated", req.body);
          return;
        }
      }
      console.log(`Actualización ${id} recibida sin mensaje entrante utilizable; no se consulta Chatwoot.`);
    }
  });

  return router;
}
