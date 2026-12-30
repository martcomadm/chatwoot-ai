import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import { loadConfig } from "./config.js";
import { ChatwootApi } from "./chatwoot/api.js";
import { LabelService } from "./chatwoot/labels.js";
import { MemoryStore } from "./memory/memory-store.js";
import { migrateOpenAiConfig, withModelFallback } from "./ai/model-migration.js";
import { CORE_VERSION } from "./version.js";
import { AiServices } from "./ai/services.js";
import { ConversationProcessor } from "./core/conversation-processor.js";
import { MessageBuffer } from "./core/message-buffer.js";
import { createRouter } from "./routes.js";
import { InspectorEventStore } from "./inspector/event-store.js";
import { UserStore } from "./panel/user-store.js";
import { StatsService } from "./stats/stats-service.js";
import { AuditService } from "./audit/audit-service.js";
import { ReviewStore } from "./audit/review-store.js";
import { AdvisorPresence, AdvisorStore, AdvisorWatch, HandoffRouter, ParticipantCleaner, PresenceLog } from "./handoff/index.js";

try {
  const config = loadConfig();
  // Si EasyPanel tiene un modelo que OpenAI ya retiró, se usa su reemplazo.
  const migration = migrateOpenAiConfig(config.openai);
  config.openai = migration.config;
  if (migration.changes.length) console.log(`Modelos de OpenAI actualizados: ${migration.changes.join(", ")}`);
  const openai = withModelFallback(new OpenAI({ apiKey: config.openai.apiKey, timeout: 60000 }), new Map([...migration.previousOf, ["gpt-transcribe", "gpt-4o-mini-transcribe"]]));
  const chatwoot = new ChatwootApi(config.chatwoot);
  const labels = new LabelService(chatwoot);
  const memories = new MemoryStore(config.storage.memoryFile);
  const inspectorEvents = new InspectorEventStore(config.storage.inspectorEventsFile, config.inspector.maxEventsPerConversation);
  const advisors = new AdvisorStore(config.storage.advisorsFile, {
    legacyFile: config.storage.handoffConfigFile,
    defaults: { weekday: config.handoff.weekdayAgents, saturday: config.handoff.saturdayAgents, sunday: config.handoff.sundayAgents },
  });
  const audit = new AuditService({ config, chatwoot, memories, inspectorEvents, reviews: new ReviewStore(config.storage.reviewsFile), advisors });
  const stats = new StatsService({ config, chatwoot, memories, audit, filePath: config.storage.statsFile });
  const users = new UserStore(config.storage.usersFile, { masterKey: config.inspector.adminToken });
  const presence = new AdvisorPresence({ chatwoot, enabled: () => stats.settings.disponibles });
  const presenceLog = new PresenceLog(config.storage.presenceFile);
  const participants = new ParticipantCleaner({ chatwoot });
  const handoffRouter = new HandoffRouter({ config, store: advisors, chatwoot, presence, participants });
  const ai = new AiServices(openai, { ...config.openai, ...config.ai });
  const processor = new ConversationProcessor({ config, chatwoot, labels, memories, ai, inspectorEvents, handoffRouter, settings: () => stats.settings });
  const watch = new AdvisorWatch({ config, store: advisors, router: handoffRouter, chatwoot, memories, processor, audit, settings: () => stats.settings });
  const buffer = new MessageBuffer(config.ai.bufferMs, (id, snapshot) => processor.process(id, snapshot));

  // Registro de conexiones: aparte del repaso para que un chat lento no lo retrase.
  const trackPresence = async () => {
    try { const users = await presence.directory(); if (users) presenceLog.record(users.filter(user => Number(user.id) !== config.chatwoot.agentId)); }
    catch (error) { console.error("Registro de conexiones:", error.message); }
  };
  trackPresence();
  setInterval(trackPresence, 60 * 1000);

  let sweeping = false;
  setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try { await watch.run(); } catch (error) { console.error("Cambio de asesor:", error.message); }
    try { await processor.sweep(); } catch (error) { console.error("Repaso periódico:", error.message); }
    sweeping = false;
  }, 60 * 1000);

  const app = express();
  app.use(express.json({ limit: "4mb" }));
  app.use(createRouter({ config, memories, buffer, inspectorEvents, advisors, chatwoot, audit, stats, users, presence, presenceLog, participants }));

  app.listen(config.port, "0.0.0.0", () => {
    console.log(`MARTCOM AI V${CORE_VERSION} escuchando en puerto ${config.port}`);
    console.log(`Asignación automática: ${config.handoff.enabled ? "activa" : "desactivada"}`);
    console.log(`Panel de asesores: /panel ${config.inspector.adminToken ? "" : "(falta INSPECTOR_ADMIN_TOKEN)"}`);
    const names = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    const uncovered = advisors.uncoveredDays();
    if (uncovered.length) console.warn(`ATENCIÓN: nadie recibe chats en ${uncovered.map(day => names[day]).join(", ")}. Revisa /panel.`);
  });
} catch (error) {
  console.error("No se pudo iniciar MARTCOM AI:", error);
  process.exit(1);
}
