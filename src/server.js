import { installWebChannel } from "./chatwoot/web-channel.js";
import { NotificationInbox } from "./operations/notifications/notification-inbox.js";
import { HotLeadAlerts } from "./operations/hot-lead-alerts.js";
import { WeeklyReviewService } from "./knowledge/weekly-review.js";
import { parseOffDays } from "./core/team-days.js";
import { CaptureReviewRouter } from "./operations/capture-review.js";
import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import { loadConfig } from "./config.js";
import { ChatwootApi } from "./chatwoot/api.js";
import { LabelService } from "./chatwoot/labels.js";
import { MemoryStore } from "./memory/memory-store.js";
import { AgentRotationStore } from "./memory/agent-rotation-store.js";
import { AiServices } from "./ai/services.js";
import { ConversationProcessor } from "./core/conversation-processor.js";
import { MessageBuffer } from "./core/message-buffer.js";
import { createRouter } from "./routes.js";
import { InspectorEventStore, flushInspectorEventStores } from "./inspector/event-store.js";
import { HandoffRotationStore, HandoffRouter, OperationsConfigStore } from "./handoff/index.js";
import { SaleStore } from "./operations/sale-store.js";
import { SaleWorkflowEngine } from "./operations/workflow-engine.js";
import { createOperationsRouter } from "./operations/operations-router.js";
import { PushStore } from "./operations/notifications/push-store.js";
import { OpsNotifier } from "./operations/notifications/ops-notifier.js";
import { ColdLeadAlerts } from "./operations/cold-lead-alerts.js";
import { ReactivationService } from "./operations/reactivation-service.js";
import { OutreachStore, OutreachService } from "./operations/outreach/outreach-service.js";
import { TeamAnswerStore } from "./knowledge/team-answers.js";
import { LearningInbox } from "./knowledge/learning-inbox.js";
import { ReplyFeedbackStore } from "./knowledge/reply-feedback.js";
import { ExperimentStore, CLOSE_CURP_B, OPENING_VOICE_B, PRICE_VOICE_B, FOLLOWUP_VOICE_B } from "./knowledge/experiments.js";
import { AlertEscalation } from "./operations/alert-escalation.js";
import { migrateOpenAiConfig, withModelFallback } from "./ai/model-migration.js";
import { AD_OPENING_PENSION_B, AD_OPENING_NO_IMSS_B } from "./sales/ad-openings.js";
import { OPENING_PRICE_B } from "./sales/progressive-disclosure.js";
import { FOLLOWUP_PAY_AFTER_B } from "./core/follow-up.js";
import { CaseStore } from "./operations/customer-service/case-store.js";
import { CustomerService } from "./operations/customer-service/customer-service.js";
import { ChatwootWorkflowBridge } from "./operations/chatwoot-workflow-bridge.js";
import { webhookEventAllowedForAgent } from "./utils/webhook-isolation.js";
import { UserStore } from "./operations/access/user-store.js";
import { SessionStore } from "./operations/access/session-store.js";
import { OpsSettingsStore } from "./operations/access/settings-store.js";
import { OpsAuditStore } from "./operations/access/audit-store.js";
import { TurnLock } from "./core/turn-lock.js";
import { AfterHoursQueue, startAfterHoursResume } from "./core/after-hours-queue.js";
import { FollowUpStore, FollowUpService } from "./core/follow-up.js";
import { SelfSenders } from "./core/self-senders.js";
import { PendingSweep } from "./core/pending-sweep.js";
import { MiaConsole } from "./inspector/mia-console.js";
import { outOfScheduleMessage, parseSchedule } from "./core/business-hours.js";
import path from "node:path";
import { WhatsAppTemplates } from "./chatwoot/whatsapp-templates.js";
import { notifyBillingAssignee, checkUpcomingPayments, captureAgentFor } from "./operations/client-billing-service.js";

// Última barrera: una promesa rechazada sin manejar se registra en vez de tumbar el
// servicio (Node termina el proceso por defecto y se perderían los mensajes en espera).
process.on("unhandledRejection", reason => {
  console.error("NEXT: promesa rechazada sin manejar:", reason?.stack || reason?.message || reason);
});

try {
  const config = loadConfig();
  // Sin límite, el SDK espera hasta 10 minutos por intento y deja la conversación trabada.
  // 11-nov: OpenAI retira GPT-5 y o3 el 11-dic-2026; los nombres retirados se cambian solos por su reemplazo.
  const migration = migrateOpenAiConfig({ ...config.openai, transcribeModel: config.openai.transcribeModel });
  config.openai = migration.config;
  if (migration.changes.length) console.log(`NEXT: modelos actualizados por retiro de OpenAI: ${migration.changes.join(", ")}`);
  const previousOf = new Map([...migration.previousOf, ["gpt-transcribe", "gpt-4o-mini-transcribe"]]);
  const openai = withModelFallback(new OpenAI({ apiKey: config.openai.apiKey, timeout: config.openai.timeoutMs, maxRetries: config.openai.maxRetries }), previousOf);
  // Aprende con qué cuenta publica Mia para no confundir sus mensajes con los de una persona.
  const selfSenders = new SelfSenders(path.join(config.storage.dataDir, "self-senders.json"), [config.chatwoot.agentId]);
  const chatwoot = selfSenders.wrap(new ChatwootApi(config.chatwoot));
  const labels = new LabelService(chatwoot);
  const memories = new MemoryStore(config.storage.memoryFile);
  // 21-dic: conversaciones del sitio web (memoria channel "web"): textos sin "WhatsApp" y plantillas como texto.
  if ((config.chatwoot.webInboxIds || []).length) installWebChannel(chatwoot, { isWeb: id => memories.get(id)?.channel === "web" });
  const agentRotation = new AgentRotationStore(config.storage.rotationFile, config.ai.introAgents);
  const inspectorEvents = new InspectorEventStore(config.storage.inspectorEventsFile, config.inspector.maxEventsPerConversation);
  // 17-nov: los eventos se guardan agrupados; al apagar (redeploy) se escribe lo pendiente antes de salir.
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => { flushInspectorEventStores(); process.exit(0); });
  const handoffRotation = new HandoffRotationStore(config.storage.handoffRotationFile);
  const operationsConfig = new OperationsConfigStore(config.storage.handoffConfigFile, {
    weekday: config.handoff.weekdayAgents,
    saturday: config.handoff.saturdayAgents,
    sunday: config.handoff.sundayAgents,
  });
  const handoffRouter = new HandoffRouter({ config, store: handoffRotation, chatwoot, operationsConfig });
  // Atención humana (no llamadas): su propia rotación, la misma toda la semana.
  const humanAgents = config.handoff.humanAgents || [];
  const humanHandoffRouter = humanAgents.length ? new HandoffRouter({ config: { ...config, handoff: { ...config.handoff, weekdayAgents: humanAgents, saturdayAgents: humanAgents, sundayAgents: humanAgents } }, store: new HandoffRotationStore(config.storage.humanHandoffRotationFile), chatwoot }) : null;
  const saleStore = new SaleStore(config.storage.salesFile);
  const workflow = new SaleWorkflowEngine(saleStore);
  const opsUsers = new UserStore(config.storage.opsUsersFile);
  const opsSessions = new SessionStore(config.storage.opsSessionsFile);
  const opsSettings = new OpsSettingsStore(config.storage.opsSettingsFile, config.storage.opsAccountsImageFile);
  const opsAudit = new OpsAuditStore(config.storage.opsAuditFile);
  const templates = new WhatsAppTemplates({ chatwoot, inboxId: config.chatwoot.inboxId, names: config.whatsappTemplates });
  const workflowBridge = new ChatwootWorkflowBridge({ saleStore, chatwoot, labels, memories, inspectorEvents, customerServiceTeamId: config.operations.customerServiceTeamId, settings: opsSettings, templates, miaAgentId: config.chatwoot.agentId });
  workflowBridge.start();
  // Avisos para la gente de Operations (página + Web Push al celular o la computadora).
  const opsPush = new PushStore(path.join(config.storage.dataDir, "ops-push.json"), { publicKey: process.env.OPS_VAPID_PUBLIC_KEY || "", privateKey: process.env.OPS_VAPID_PRIVATE_KEY || "" });
  const opsNotifier = new OpsNotifier({ users: opsUsers, store: opsPush, settings: opsSettings, inbox: new NotificationInbox(path.join(config.storage.dataDir, "ops-notifications.json")), subject: process.env.OPS_VAPID_SUBJECT || "https://martcom-econtact.mx" });
  saleStore.on("sale", event => void opsNotifier.handleSaleEvent(event));
  opsNotifier.start(() => saleStore.list());
  // Si Chatwoot no responde al arrancar (502 de EasyPanel mientras se levanta), se reintenta cada 10 min, hasta 12 veces.
  {
    let tries = 0;
    const reconcile = async () => {
      tries++;
      let failed = 0;
      try { failed = await workflowBridge.reconcileCompletedSales(); }
      catch (error) { failed = 1; console.error("NEXT reconciliación de completados:", error?.message || error); }
      if (failed && tries < 12) { console.log(`NEXT reintentará la reconciliación de ${failed} expediente(s) completado(s) en 10 min.`); setTimeout(reconcile, 10 * 60 * 1000).unref?.(); }
    };
    void reconcile();
  }
  workflowBridge.retryPendingDeliveries().catch(error=>console.error("NEXT reintento de documentos pendientes:",error));
  setInterval(()=>workflowBridge.retryPendingDeliveries().catch(error=>console.error("NEXT reintento de documentos pendientes:",error)),15*60*1000).unref();
  const ai = new AiServices(openai, { ...config.openai, ...config.ai, usageFile: path.join(config.storage.dataDir, "mia-ai-usage.json") });
  // Respuestas de Mia editables por el equipo (Operations → Respuestas de Mia).
  const teamAnswers = new TeamAnswerStore(path.join(config.storage.dataDir, "mia-team-answers.json"));
  ai.teamAnswers = teamAnswers;
  const replyFeedback = new ReplyFeedbackStore(path.join(config.storage.dataDir, "mia-reply-feedback.json"));
  ai.replyFeedback = replyFeedback;
  const experiments = new ExperimentStore(path.join(config.storage.dataDir, "mia-experiments.json"));
  // 9-nov: prueba del cierre (A = "¿Quieres que iniciemos tu trámite?", B = pedir la CURP). Se ve y se termina
  // en Operations → Respuestas de Mia → Pruebas A/B.
  experiments.seed({ slot: "contextual_plan_explanation", name: "Cierre: pedir la CURP vs. ¿iniciamos?", bText: CLOSE_CURP_B });
  // 11-nov: aperturas de los dos anuncios que menos contestan y menos venden (ver ad-openings.js).
  experiments.seed({ slot: "ad_opening:pension", name: "Apertura pensión: corta con una sola pregunta", bText: AD_OPENING_PENSION_B });
  // 11-nov (confirmado por la dirección: el primer pago es hasta que el alta está vigente): se prueba en el primer
  // seguimiento, que es lo que lee quien se quedó callado después de ver el precio.
  experiments.seed({ slot: "followup:plan:0", name: "1er seguimiento: no pagas hasta comprobar tu alta", bText: FOLLOWUP_PAY_AFTER_B });
  // 2-dic (plan de diciembre, mejora 3): apertura general con precio y beneficio.
  // 4-dic: se apaga. Con precio en el primer mensaje contestó el 47% (21 de 45) contra 68% de la apertura normal.
  experiments.retire({ slot: "progressive_opening", bText: OPENING_PRICE_B, by: { username: "mia", name: "Mia (automática)" } });
  experiments.seed({ slot: "ad_opening:no_imss", name: "Apertura \"no cuento con IMSS\": menú numerado", bText: AD_OPENING_NO_IMSS_B });
  // 16-dic: guía de voz de Mia aprobada por el equipo. A = texto de antes, B = voz nueva (Operations → Respuestas de Mia
  // → Pruebas A/B). Si ya hay otra prueba activa en ese tipo de mensaje, esta no se inicia.
  experiments.seed({ slot: "progressive_opening", name: "Voz de Mia: presentación", bText: OPENING_VOICE_B });
  experiments.seed({ slot: "price_objection", name: "Voz de Mia: objeción de precio", bText: PRICE_VOICE_B });
  experiments.seed({ slot: "followup:plan:1", name: "Voz de Mia: 2º seguimiento", bText: FOLLOWUP_VOICE_B });
  const turnLock = new TurnLock(path.join(config.storage.dataDir, "turn-locks"));
  turnLock.prune();
  setInterval(() => turnLock.prune(), 6 * 60 * 60 * 1000).unref();
  const afterHours = new AfterHoursQueue(path.join(config.storage.dataDir, "after-hours-queue.json"));
  // Seguimientos automáticos cuando el cliente deja de contestar (20 min, 3 h, 20 h por defecto).
  const followUps = config.ai.followUp?.enabled ? new FollowUpService({
    store: new FollowUpStore(path.join(config.storage.dataDir, "follow-ups.json")),
    chatwoot, labels, memories, config, inspectorEvents,
    minutes: config.ai.followUp.minutes,
    isMiaPaused: () => opsSettings.miaPaused(),
    sentTexts: new Set([outOfScheduleMessage(parseSchedule(config.ai.schedule))]),
    selfSenders, templates,
  }) : null;
  if (followUps) followUps.experiments = experiments;
  const processor = new ConversationProcessor({ config, chatwoot, labels, memories, agentRotation, ai, inspectorEvents, handoffRouter, humanHandoffRouter, workflow, turnLock, isMiaPaused: () => opsSettings.miaPaused(), afterHours, followUps, selfSenders, templates, teamAnswers, experiments });
  const buffer = new MessageBuffer(config.ai.bufferMs, (id, snapshot) => processor.process(id, snapshot), {
    onError: (id, error, snapshot) => inspectorEvents.record(id, "processing_error", { error: String(error?.message || error).slice(0, 500), message_ids: (snapshot?.ids || []).map(String) }),
  });
  processor.requeue = (id, ids) => buffer.requeue(id, ids);
  processor.onValidityReply = id => workflowBridge.deliverAwaitingValidity(id);
  processor.onOperationsCustomerMessage = (sale, text) => opsNotifier.customerMessage(sale, text);
  // Atención a Clientes: casos con responsable por rotación (también asignados en Chatwoot).
  const caseStore = new CaseStore(path.join(config.storage.dataDir, "customer-service-cases.json"));
  // Cada pestaña abierta de Operations escucha estos tres (y se quita al cerrar): con 22 usuarios es normal
  // pasar de 10, que es el límite por defecto de Node y solo generaba avisos falsos de "memory leak" en los logs.
  for (const emitter of [saleStore, opsNotifier, caseStore]) emitter?.setMaxListeners?.(500);
  const customerService = new CustomerService({ store: caseStore, users: opsUsers, chatwoot, notifier: opsNotifier, isOpen: () => processor.inSchedule(), autoCases: false });
  customerService.start();
  // 7-dic: al validar el pago, en Chatwoot la conversación se asigna a quien inició la captura (o a su responsable de
  // Clientes si ya se cambió).
  // 8-dic: solo si sigue en Captura/Clientes; si no, la siguiente persona de Captura (ya no el equipo de Atención).
  workflowBridge.resolveCaptureAgent = sale => captureAgentFor(sale, opsUsers, () => processor.captureReview?.next()?.chatwoot_agent_id || 0);
  // 7-dic: a Atención a Clientes solo entran los casos que una persona manda con el botón. Los clientes completados
  // (pago validado) los sigue Captura en la pestaña Clientes.
  // Revisión de semanas: con los capturistas (2-nov).
  processor.captureReview = new CaptureReviewRouter({ users: opsUsers, chatwoot, notifier: opsNotifier, file: path.join(config.storage.dataDir, "capture-review-rotation.json") });
  // 7-dic: si es un cliente completado, también se avisa a su responsable de la pestaña Clientes (Captura).
  const billingPings = new Map();
  // 7-dic: aviso a la persona responsable 3 días antes de la fecha de pago (revisa cada hora, desde las 9:00).
  const upcomingTimer = setInterval(() => { checkUpcomingPayments({ saleStore, notifier: opsNotifier }).catch(error => console.error("NEXT Clientes (avisos de pago):", error?.message || error)); }, 60 * 60 * 1000);
  upcomingTimer.unref?.();
  setTimeout(() => { checkUpcomingPayments({ saleStore, notifier: opsNotifier }).catch(() => {}); }, 60_000).unref?.();
  processor.onCustomerServiceMessage = async (conversationId, text, sale) => {
    try { await notifyBillingAssignee(opsNotifier, sale ? saleStore.get(sale.sale_id) || sale : null, text, { cache: billingPings }); } catch {}
    return customerService.customerWrote(conversationId, text, { sale });
  };
  // Reactivación de prospectos con plantillas aprobadas (5-nov). Apagada hasta encenderla en Operations.
  const reactivation = new ReactivationService({ memories, inspectorEvents, templates, chatwoot, settings: opsSettings, miaAgentId: config.chatwoot.agentId, selfSenders, isOpen: now => processor.inSchedule(now) });
  reactivation.start();
  // 16-dic: Envíos a números nuevos (Admin → Envíos). OUTREACH_MX_PREFIX (+52 o +521) fija el formato si hace falta.
  const outreachStore = new OutreachStore(path.join(config.storage.dataDir, "outreach-campaigns.json"));
  const outreach = new OutreachService({ store: outreachStore, chatwoot, templates, memories, inboxId: config.chatwoot.inboxId, miaAgentId: config.chatwoot.agentId, mxPrefix: process.env.OUTREACH_MX_PREFIX || null, logger: { error: (code, data) => console.error("NEXT Envíos:", code, data?.error || "") } });
  outreach.start();
  // Al abrir, Mia retoma uno por uno los chats que escribieron fuera de horario.
  if (followUps) {
    followUps.isOpen = now => processor.inSchedule(now);
    followUps.start();
    // Cliente que vio el plan y lleva 2 h sin contestar: aviso a Captura (4-nov).
    const coldLeads = new ColdLeadAlerts({ followUpStore: followUps.store, memories, notifier: opsNotifier, inspectorEvents, isOpen: now => processor.inSchedule(now) });
    coldLeads.start();
    const hotLeads = new HotLeadAlerts({ memories, notifier: opsNotifier, inspectorEvents, offDays: parseOffDays(config.team.offDays) });
    processor.onHotLead = input => hotLeads.alert(input);
    hotLeads.start();
    // 11-nov: si un aviso lleva 15 min sin tomarse, se avisa a Supervisión.
    new AlertEscalation({ memories, notifier: opsNotifier, inspectorEvents, isOpen: now => processor.inSchedule(now), afterMinutes: Number(process.env.ALERT_ESCALATE_MINUTES || 15) }).start();
  }
  // Rescate: cada 15 min (y al arrancar) retoma chats que se quedaron solo con el aviso
  // de horario o con un mensaje del cliente que nunca se procesó.
  new PendingSweep({
    chatwoot, config, afterHours, memories, selfSenders, turnLock, inspectorEvents,
    wake: id => buffer.wake(id, "pending_sweep"),
    isOpen: now => processor.inSchedule(now),
    isMiaPaused: () => opsSettings.miaPaused(),
  }).start();
  startAfterHoursResume({ queue: afterHours, isOpen: () => processor.inSchedule() && !opsSettings.miaPaused(), wake: id => buffer.wake(id, "after_hours_resume") });

  const app = express();
  app.use(express.json({ limit: "16mb" }));

  // Segunda barrera de aislamiento para Inbox compartido.
  // Por defecto NEXT solo procesa message_created asignados al usuario LAB.
  // Excepción acotada: si existe un expediente de ESA conversación esperando pago,
  // permitimos el evento para que el comprobante pueda registrarse aunque Operaciones
  // haya cambiado la asignación del chat. El processor mantiene el resto de guardas.
  app.use(async (req, res, next) => {
    if (req.method !== "POST" || req.path !== "/webhook/chatwoot") return next();
    // Validar el secreto ANTES de consultar Chatwoot o el SaleStore: sin esto,
    // cualquiera podía provocar llamadas a la API de Chatwoot con webhooks falsos.
    if (config.webhookSecret && req.query.secret !== config.webhookSecret) return res.status(401).json({ error: "unauthorized" });
    if (String(req.body?.event || "") !== "message_created") return next();
    if (webhookEventAllowedForAgent(req.body, config.chatwoot.agentId)) return next();

    const conversationId = Number(
      req.body?.conversation?.id ||
      req.body?.message?.conversation_id ||
      req.body?.conversation_id ||
      0
    );
    const paymentSale = conversationId ? saleStore.findByConversationId(conversationId) : null;
    if (paymentSale?.validity?.awaiting_customer_reply) {
      console.log(`NEXT permitió message_created de ${conversationId}: respuesta a la plantilla de vigencia.`);
      return next();
    }
    if (paymentSale?.status === "payment_requested") {
      console.log(`NEXT permitió message_created de pago para conversación ${conversationId} aunque no esté asignada al usuario LAB.`);
      return next();
    }

    // Algunos canales (p. ej. WhatsApp) no incluyen assignee en message_created.
    // No descartamos esos eventos a ciegas: verificamos la asignación real en Chatwoot.
    // Esto mantiene el aislamiento de NEXT y permite que attachments lleguen al router.
    try {
      if (conversationId) {
        const freshConversation = await chatwoot.getConversation(conversationId);
        const freshAssigneeId = Number(
          freshConversation?.meta?.assignee?.id ||
          freshConversation?.assignee?.id ||
          0
        );
        if (freshAssigneeId === Number(config.chatwoot.agentId)) {
          console.log(`NEXT permitió message_created de conversación ${conversationId} tras verificar asignación LAB en Chatwoot.`);
          return next();
        }
        console.log(`NEXT ignoró message_created de conversación ${conversationId}: asignación real ${freshAssigneeId || "sin agente"}, esperada ${config.chatwoot.agentId}.`);
      } else {
        console.log("NEXT ignoró message_created sin conversation_id verificable.");
      }
    } catch (error) {
      console.error(`NEXT no pudo verificar asignación real de conversación ${conversationId || "desconocida"}:`, error?.message || error);
    }
    return res.status(200).json({ received: true, ignored: true, reason: "assignee_not_allowed" });
  });

  const miaConsole = new MiaConsole({ config, memories, inspectorEvents, afterHours, followUps, operationsConfig, chatwoot, selfSenders, saleStore, replyFeedback,
    testFile: path.join(config.storage.dataDir, "inspector-test-conversations.json"),
    isOpen: now => processor.inSchedule(now), isMiaPaused: () => opsSettings.miaPaused() });
  // Preguntas que Mia no supo: lo que contestó una persona en chats que pasaron al equipo.
  const learningInbox = new LearningInbox({ file: path.join(config.storage.dataDir, "mia-learning.json"), memories, chatwoot, selfSenders });
  learningInbox.start();
  // Aprendizaje semanal (9-nov): cada lunes 8:00 revisa la semana y propone respuestas a Supervisión.
  const weeklyReview = new WeeklyReviewService({ file: path.join(config.storage.dataDir, "mia-weekly-reviews.json"), memories, inspectorEvents, learningInbox, ai, experiments, notifier: opsNotifier });
  weeklyReview.start();
  app.use(createOperationsRouter({ outreach, outreachStore, config, saleStore, workflow, memories, inspectorEvents, buffer, users: opsUsers, sessions: opsSessions, settings: opsSettings, audit: opsAudit, notifier: opsNotifier, push: opsPush, chatwoot, selfSenders, customerService, miaConsole, templates, teamAnswers, learningInbox, replyFeedback, experiments, reactivation, weeklyReview, aiUsage: () => ai.usage() }));
  app.use(createRouter({ config, memories, buffer, inspectorEvents, handoffRotation, operationsConfig, chatwoot, miaConsole }));

  app.listen(config.port, "0.0.0.0", () => {
    console.log(`MARTCOM AI NEXT escuchando en puerto ${config.port}`);
    console.log(`Identidad pública: ${config.ai.publicName}`);
    console.log(`Memoria persistente: ${config.storage.memoryFile}`);
    console.log(`Expedientes de venta: ${config.storage.salesFile}`);
    console.log(`Operations: /operations · realtime SSE · ${opsUsers.count()} usuarios`);
    if (!opsUsers.count()) console.log(opsSettings && config.operations.token ? "Operations sin usuarios: entra a /operations y crea el primer administrador con OPERATIONS_TOKEN." : "Operations sin usuarios y sin OPERATIONS_TOKEN: configura OPERATIONS_TOKEN para crear el primer administrador.");
    console.log(`Chatwoot Workflow Bridge: activo`);
    console.log(`Inspector: /inspector`);
  });
} catch (error) {
  console.error("No se pudo iniciar MARTCOM AI NEXT:", error);
  process.exit(1);
}
