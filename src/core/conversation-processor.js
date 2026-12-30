import { extractFast } from "../memory/fast-extractor.js";
import { CORE_VERSION } from "../version.js";
import { analyzeSales, planNext, answered } from "../sales/sales-engine.js";
import { checkReply } from "../ai/quality-checker.js";
import { mergeMemory } from "../ai/services.js";
import { isAudioAttachment } from "../ai/audio.js";
import { isDocumentAttachment } from "../ai/documents.js";
import { fallbackDecision } from "./fallback.js";
import { MIA_INTRO, MIA_NAME, advisorNote, ageFrom, birthDateFromCurp, looksLikeBrokenCurp, missingData, timesAsked } from "./capture.js";
import { contactPhone, phoneInText } from "./phone.js";
import { asksForAdvisor, asksForCall, isUpset, reportsPayment } from "./immediate-handoff.js";
import { arrays, hasAttachments, isContact, isIncoming, messagesOf } from "../utils/conversation.js";
import { stopLabels } from "../chatwoot/labels.js";
import { classifyIntent } from "../intent/intent-engine.js";
import { analyzeReliability } from "../semantic/reliability.js";
import { resolveNegationScope } from "../semantic/negation-scope-resolver.js";
import { orchestrateConversation } from "../orchestrator/conversation-orchestrator.js";
import { extractConversationFacts } from "../orchestrator/fact-extractor.js";
import { analyzeJudgment } from "../orchestrator/conversational-judgment.js";
import { analyzePatience } from "../semantic/conversational-patience.js";

const NSS_WAIT_MS = 10 * 60 * 1000;          // sin respuesta al NSS: se asigna con lo que hay
const RETRY_MS = 5 * 60 * 1000;              // reintento cuando Chatwoot falló al asignar
const NO_ADVISOR = { no_agents_configured: "No hay asesores activos para hoy", no_agents_available: "Ningún asesor está Disponible en Chatwoot" };
const SWEEP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const DOC_LABEL = { ine: "INE", curp: "CURP", nss: "NSS", comprobante_pago: "comprobante de pago", constancia_fiscal: "constancia fiscal", otro: "imagen" };

// Mensaje al cliente cuando pasa con un asesor, según el motivo.
function goodbye(kind, memory, advisor) {
  const name = memory.primer_nombre ? `, ${memory.primer_nombre}` : "";
  const who = advisor || "un asesor";
  const when = advisor ? "por este mismo chat" : "por este mismo chat en cuanto esté disponible";
  if (kind === "pide_asesor") return `Claro${name}. Te va a atender ${who} ${when}.`;
  if (kind === "pago") return `Gracias por avisar${name}. Tu pago lo va a revisar ${who} y te contesta ${when}.`;
  if (kind === "molestia") return `Lamento la molestia${name}. Te va a atender ${who} ${when}.`;
  if (kind === "sin_respuesta") return `Para no dejarte esperando${name}, te va a atender ${who} ${when}.`;
  if (kind === "datos") return `Gracias${name}. Con estos datos ya te puede atender ${who} ${when}.`;
  return `Gracias${name}. Tu caso lo va a revisar ${who} y te contesta ${when}.`;
}

function removeSignature(reply) {
  return String(reply || "").trim().replace(/(?:^|\n)[ \t]*(?:atentamente[,.:;-]?[ \t]*|saludos[,.:;-]?[ \t]*|[-–—][ \t]*)?m[ií]a[ \t]*[.!]?$/i, "").trim();
}

function withIntro(text) {
  const rest = String(text || "").trim()
    .replace(/^¡?hola[^\s,.!]*[,.!]*\s*/i, "")
    .replace(/^soy m[ií]a[^.!?\n]*[.!\n]\s*/i, "");
  return `${MIA_INTRO} ${rest ? rest[0].toLocaleUpperCase("es-MX") + rest.slice(1) : "¿En qué te puedo ayudar?"}`;
}

function batchFrom(conversation, snapshot, memories, conversationId) {
  const allMessages = messagesOf(conversation);
  const requested = new Set(snapshot.ids);
  const webhookMessages = [...snapshot.webhookMessages.values()];
  let batch = allMessages.filter(message => message?.id && requested.has(String(message.id)) && isIncoming(message) && message?.private !== true && isContact(message));
  if (!batch.length) batch = webhookMessages.filter(message => message?.id && requested.has(String(message.id)) && isIncoming(message) && message?.private !== true && isContact(message));
  if (!batch.length && webhookMessages.length) batch = webhookMessages.filter(message => isIncoming(message) && message?.private !== true && isContact(message));
  if (!batch.length) {
    for (let index = allMessages.length - 1; index >= 0; index -= 1) {
      const message = allMessages[index];
      if (message && isIncoming(message) && message?.private !== true && isContact(message)) { batch = [message]; break; }
    }
  }
  return [...new Map(batch.filter(message => message?.id).map(message => [String(message.id), message])).values()]
    .filter(message => !memories.hasProcessed(conversationId, message.id))
    .sort((a, b) => Number(a.created_at || 0) - Number(b.created_at || 0));
}

export class ConversationProcessor {
  constructor({ config, chatwoot, labels, memories, ai, inspectorEvents, handoffRouter, settings = () => ({ espera: 20 }) }) {
    Object.assign(this, { config, chatwoot, labels, memories, ai, inspectorEvents, handoffRouter, settings });
    this.conversationCache = new Map();
    this.locks = new Map();
  }

  inSchedule() {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: this.config.ai.timezone, hour: "2-digit", hour12: false }).formatToParts(new Date());
    const hour = Number(parts.find(part => part.type === "hour")?.value || 0);
    return hour >= this.config.ai.startHour && hour < this.config.ai.endHour;
  }

  // Un solo proceso a la vez por conversación (mensajes nuevos y repaso periódico).
  exclusive(id, fn) {
    const task = (this.locks.get(id) || Promise.resolve()).catch(() => {}).then(fn);
    this.locks.set(id, task);
    return task.finally(() => { if (this.locks.get(id) === task) this.locks.delete(id); });
  }

  async record(conversationId, type, details = {}) {
    try { await this.inspectorEvents?.record(conversationId, type, details); }
    catch (error) { console.warn(`Inspector no pudo registrar ${type}: ${error.message}`); }
  }

  // Lo que falle aquí se registra, pero no detiene lo demás.
  async attempt(id, label, fn) {
    try { return await fn(); }
    catch (error) {
      console.warn(`Aviso ${label} ${id}: ${error.message}`);
      await this.record(id, "chatwoot_write_error", { action: label, error: error.message });
      return null;
    }
  }

  async say(id, memory, text) {
    const reply = memory.presentacion_realizada ? text : withIntro(text);
    await this.chatwoot.sendMessage(id, reply);
    await this.memories.merge(id, { presentacion_realizada: true, asesor_presentacion: memory.presentacion_realizada ? memory.asesor_presentacion : MIA_NAME, ultima_respuesta_agente: reply, esperando_desde: new Date().toISOString() });
    return reply;
  }

  // Chat nuevo: se decide si va por turno o por porcentaje. Devuelve true si quedó asignado sin que Mía escriba.
  async arrive(id) {
    const memory = this.memories.get(id);
    if (memory.reparto !== undefined || memory.ultima_respuesta_agente || memory.handoff.status) return false;
    let advisor = null, result = null;
    try {
      advisor = await this.handoffRouter.arrive({ conversationId: id });
      if (advisor?.directo) result = await this.handoffRouter.route({ conversationId: id, reserved: advisor.id, only: true });
    } catch (error) { result = { status: "failed", error: error.message }; }
    if (result?.status !== "completed") {
      // Si no se pudo asignar directo, Mía lo atiende y sigue por turno.
      await this.memories.merge(id, { reparto: result ? 0 : advisor?.id || 0 });
      if (result) await this.record(id, "handoff_assignment_failed", { kind: "directo", error: result.error || result.reason });
      return false;
    }
    await this.memories.merge(id, {
      reparto: advisor.id,
      handoff: { status: "completed", completed: true, kind: "directo", reason: `Asignación directa: le toca ${advisor.percent}% de los chats.`, agent_id: advisor.id, agent_name: advisor.name, group: result.group || null, assigned_at: result.assigned_at, last_error: null, notified: true },
    });
    await this.record(id, "handoff_assignment_completed", { kind: "directo", agent: result.agent });
    console.log(JSON.stringify({ event: "handoff", version: CORE_VERSION, conversationId: id, kind: "directo", advisor: advisor.id }));
    return true;
  }

  // Pasa el chat al asesor que sigue. Si no hay nadie disponible, el chat no se pierde: se reintenta solo.
  async handoff(id, conversation, memory, kind, reason) {
    const previous = memory.handoff || {};
    const attemptedAt = new Date().toISOString();
    let result;
    try { result = await this.handoffRouter.route({ conversationId: id, reserved: memory.reparto || 0 }); }
    catch (error) { result = { status: "failed", error: error.message }; }
    const manual = result.reason === "auto_handoff_disabled";

    if (result.status === "completed" || manual) {
      const advisor = result.agent || null;
      await this.memories.merge(id, {
        ultima_pregunta: null,
        flujo: { fase: "transferencia", siguiente_paso: null },
        handoff: { status: manual ? "manual" : "completed", completed: !manual, kind, reason, agent_id: advisor?.id || null, agent_name: advisor?.name || null, group: result.group || null, assigned_at: result.assigned_at || null, last_error: null, last_attempt_at: attemptedAt, notified: true },
      });
      await this.record(id, manual ? "handoff_assignment_skipped" : "handoff_assignment_completed", { kind, reason, agent: advisor, skipped: result.skipped || [] });
      await this.attempt(id, "nota para el asesor", () => this.chatwoot.sendMessage(id, advisorNote({ ...memory, handoff: { kind } }, reason, contactPhone(conversation)), true));
      await this.attempt(id, "aviso al cliente", () => this.say(id, memory, goodbye(kind, memory, advisor?.name)));
      await this.labels.mergeSafe(id, [this.config.ai.validationLabel, ...(kind === "proveedor" ? ["proveedor"] : [])], [], conversation);
      console.log(JSON.stringify({ event: "handoff", version: CORE_VERSION, conversationId: id, kind, advisor: advisor?.id || null }));
      return result;
    }

    const error = NO_ADVISOR[result.reason] || result.error || "Error desconocido";
    await this.memories.merge(id, { ultima_pregunta: null, handoff: { status: "pending", completed: false, kind, reason, last_error: error, last_attempt_at: attemptedAt, notified: true } });
    await this.record(id, "handoff_assignment_failed", { kind, reason, error });
    console.warn(`Asignación pendiente ${id}: ${error}`);
    if (!(previous.status === "pending" && previous.notified)) {
      await this.attempt(id, "nota de pendiente", () => this.chatwoot.sendMessage(id, `⚠️ Este chat está listo para un asesor, pero no se pudo asignar: ${error}. Mía lo asigna en cuanto se pueda.`, true));
      await this.attempt(id, "aviso al cliente", () => this.say(id, memory, goodbye(kind, memory, null)));
    }
    return result;
  }

  // Audios → texto. Fotos y PDF → qué documento es y qué datos trae.
  async readMedia(id, batch) {
    const out = { documentos: [], audioFailed: false, unreadable: false };
    const files = [];
    for (const message of batch.filter(hasAttachments)) {
      const spoken = [];
      for (const attachment of message.attachments) {
        if (isAudioAttachment(attachment)) {
          let result;
          try { result = await this.ai.transcribeAudio(attachment); }
          catch (error) { result = { ok: false, reason: error.message }; }
          await this.record(id, result.ok ? "audio_transcribed" : "audio_transcription_failed", { reason: result.reason || null, error: result.error || null });
          if (result.ok) spoken.push(result.text); else out.audioFailed = true;
        } else if (isDocumentAttachment(attachment)) files.push(attachment);
        else out.unreadable = true;
      }
      if (spoken.length) {
        message.content = [message.content, ...spoken].filter(Boolean).join("\n");
        await this.attempt(id, "transcripción", () => this.chatwoot.sendMessage(id, `🎤 Audio del cliente:\n«${spoken.join(" ")}»`, true));
      }
    }
    if (files.length) {
      try {
        const result = await this.ai.readDocuments(files);
        out.documentos = result.documentos;
        if (result.fallos || result.documentos.some(doc => !doc.legible)) out.unreadable = true;
        await this.record(id, "documents_read", { tipos: result.documentos.map(doc => doc.tipo), fallos: result.fallos });
      } catch (error) {
        out.unreadable = true;
        await this.record(id, "openai_error", { stage: "readDocuments", error: error.message });
      }
    }
    return out;
  }

  applyDocuments(memory, documentos) {
    for (const doc of documentos) {
      memory.documentos_recibidos = arrays(memory.documentos_recibidos, [DOC_LABEL[doc.tipo]]);
      if (doc.tipo === "comprobante_pago") continue; // el nombre del comprobante puede ser de otra persona
      if (doc.nombre && !memory.nombre) { memory.nombre = doc.nombre; memory.primer_nombre = doc.nombre.split(" ")[0]; }
      if (doc.curp && !memory.curp_valor) { memory.curp_recibida = true; memory.curp_valor = doc.curp; }
      if (doc.nss && !memory.nss_valor) { memory.nss_recibido = true; memory.nss_valor = doc.nss; }
      const age = ageFrom(doc.fecha_nacimiento);
      if (age && !memory.edad) memory.edad = age;
    }
    if (!memory.edad && memory.curp_valor) memory.edad = ageFrom(birthDateFromCurp(memory.curp_valor));
    if (memory.curp_recibida) memory.curp_invalida = null;
  }

  belongsToMia(conversation) {
    const inbox = Number(conversation?.inbox_id || conversation?.inbox?.id);
    const agent = Number(conversation?.meta?.assignee?.id || conversation?.assignee?.id);
    const status = String(conversation?.status || "").toLowerCase();
    return inbox === this.config.chatwoot.inboxId && agent === this.config.chatwoot.agentId && !["resolved", "closed"].includes(status);
  }

  // Repaso periódico: reintenta asignaciones pendientes y asigna a quien dejó de contestarle a Mía.
  async sweep(now = Date.now()) {
    if (!this.inSchedule()) return;
    const minutes = this.settings().espera, someone = await this.handoffRouter.hasAdvisor();
    // Chats con Mía sin respuesta del cliente. Los anteriores a esta versión no tienen `esperando_desde`.
    const idle = memory => Boolean(memory.esperando_desde) && now - Date.parse(memory.esperando_desde) >= minutes * 60 * 1000;
    const due = id => {
      const memory = this.memories.get(id);
      const age = now - Date.parse(memory.actualizado_en || "");
      if (!(age < SWEEP_MAX_AGE_MS)) return null;
      if (memory.handoff.status === "pending") {
        // Faltaba asesor: se asigna en cuanto alguien esté disponible. Otros errores se reintentan cada 5 minutos.
        if (Object.values(NO_ADVISOR).includes(memory.handoff.last_error)) return someone ? memory : null;
        return now - Date.parse(memory.handoff.last_attempt_at || 0) >= RETRY_MS ? memory : null;
      }
      if (memory.handoff.status) return null;
      if (idle(memory)) return memory;
      if (age < NSS_WAIT_MS || !timesAsked(memory, "nss")) return null;
      return planNext(memory).action === "transferir" ? memory : null;
    };
    for (const id of Object.keys(this.memories.data).map(Number)) {
      if (this.locks.has(id) || !due(id)) continue;
      try {
        await this.exclusive(id, async () => {
          const memory = due(id);
          if (!memory) return;
          const conversation = await this.chatwoot.getConversation(id);
          const { payload: labels = [] } = await this.chatwoot.getLabels(id) || {};
          if (!this.belongsToMia(conversation) || labels.some(label => stopLabels.has(label))) {
            await this.memories.merge(id, { handoff: { status: "external", last_error: null } });
            return;
          }
          const pending = memory.handoff.status === "pending";
          const complete = !missingData(memory).length;
          const [kind, reason] = pending ? [memory.handoff.kind, memory.handoff.reason]
            : complete ? ["datos", "Datos completos; el cliente ya no contestó."]
              : ["sin_respuesta", `El cliente dejó de contestar por ${minutes} min. Faltó: ${missingData(memory).join(", ")}.`];
          await this.handoff(id, conversation, memory, kind, reason);
        });
      } catch (error) { console.warn(`Aviso repaso ${id}: ${error.message}`); }
    }
  }

  process(conversationId, snapshot) {
    return this.exclusive(conversationId, () => this.processNow(conversationId, snapshot));
  }

  async processNow(conversationId, snapshot) {
    await this.record(conversationId, "buffer_flush", { messageIds: snapshot.ids, sources: snapshot.sources });
    if (!this.inSchedule()) {
      console.log(`Fuera de horario. Conversación ${conversationId}`);
      await this.record(conversationId, "ignored_out_of_schedule");
      // Al abrir el horario, el repaso lo pasa a un asesor para que no se pierda.
      await this.memories.merge(conversationId, { esperando_desde: new Date().toISOString() });
      // Los asesores con asignación directa reciben su parte a cualquier hora.
      const incoming = await this.attempt(conversationId, "lectura fuera de horario", () => this.chatwoot.getConversation(conversationId));
      if (incoming && this.belongsToMia(incoming)) {
        const { payload: labels = [] } = await this.attempt(conversationId, "etiquetas fuera de horario", () => this.chatwoot.getLabels(conversationId)) || {};
        if (!labels.some(label => stopLabels.has(label))) await this.arrive(conversationId);
      }
      return;
    }

    let conversation;
    try {
      conversation = await this.chatwoot.getConversation(conversationId);
      this.conversationCache.set(conversationId, conversation);
    } catch (error) {
      const cached = snapshot.payload || this.conversationCache.get(conversationId);
      const fallback = cached?.conversation || cached?.message?.conversation || cached;
      if (!fallback) throw error;
      conversation = fallback;
      console.warn(`Aviso lectura ${conversationId}: ${error.message}. Se usará el contenido del webhook.`);
      await this.record(conversationId, "chatwoot_read_fallback", { error: error.message });
    }

    if (!this.belongsToMia(conversation)) return;

    const currentLabels = await this.labels.mergeSafe(conversationId, [this.config.ai.assignedLabel], [this.config.ai.unattendedLabel], conversation);
    if (currentLabels.some(label => stopLabels.has(label))) return;

    if (await this.arrive(conversationId)) return;

    const batch = batchFrom(conversation, snapshot, this.memories, conversationId);
    if (!batch.length) { await this.record(conversationId, "ignored_no_usable_messages"); return; }
    const messageIds = batch.map(message => String(message.id));
    const media = await this.readMedia(conversationId, batch);
    const combinedText = batch.map(message => String(message.content || "").trim()).filter(Boolean).join("\n");

    // Se anota desde ahora: si algo falla más adelante, el repaso igual lo pasa a un asesor.
    await this.memories.merge(conversationId, { esperando_desde: new Date().toISOString() });
    let memory = this.memories.get(conversationId);
    // Un asesor devolvió el chat a Mía: la entrega anterior ya no cuenta.
    if (["completed", "manual", "external"].includes(memory.handoff.status)) {
      memory.handoff = { ...memory.handoff, status: null, completed: false, notified: false };
      memory.experiencia = { frustration_score: 0, frustration_events: [] };
      memory.pide_llamada = false; memory.telefono_dado = null;
      memory.judgment = { ...memory.judgment, price_requests: 0 };
      memory.intent = { ...memory.intent, id: null, confidence: 0 };
    }
    const intent = classifyIntent(combinedText, memory.intent);
    const memoryWithIntent = { ...memory, intent };
    const fastPatch = extractFast(combinedText, memoryWithIntent);
    const facts = extractConversationFacts(combinedText, memoryWithIntent);
    const reliability = analyzeReliability(combinedText, memoryWithIntent, { ...fastPatch, ...facts.patch, intereses: { ...(fastPatch.intereses || {}), ...(facts.patch.intereses || {}) }, slots: { ...(fastPatch.slots || {}), ...(facts.patch.slots || {}) } });
    const orchestration = orchestrateConversation(combinedText, memoryWithIntent);
    const negationScope = resolveNegationScope(combinedText);
    const judgment = analyzeJudgment(combinedText, memoryWithIntent);
    const patience = analyzePatience(combinedText, memoryWithIntent);
    if (negationScope.status === "ambiguous") {
      judgment.shouldHandoff = false;
      judgment.handoffReason = null;
      judgment.directAnswer = negationScope.clarification;
      judgment.question = { type:"clarify_interest", answerKey:null };
      judgment.objection = { type:"ambiguous_negation", severity:"high" };
      judgment.interrupt = { active:true,type:"ambiguous_negation",priority:"high",resume_planner:false };
      judgment.patch = judgment.patch || {};
      judgment.patch.judgment = {
        ...(judgment.patch.judgment || {}),
        ambiguous_negation:true,
        clarification_pending:true,
        clarification_type:"service_interest"
      };
      await this.record(conversationId, "negation_scope_ambiguous", {
        text: combinedText,
        reason: negationScope.reason,
        confidence: negationScope.confidence
      });
    }

    for (const event of reliability.answerEvents) await this.record(conversationId, "answer_resolved", event);
    for (const event of reliability.semanticEvents) await this.record(conversationId, "semantic_normalized", event);
    for (const event of reliability.conflictEvents) await this.record(conversationId, event.type === "conflict" ? "semantic_conflict_detected" : "semantic_equivalent", event);
    for (const event of reliability.slotEvents || []) await this.record(conversationId, event.type || "slot_governed", event);
    for (const event of facts.events) await this.record(conversationId, "fact_extracted", event);
    for (const event of orchestration.events) await this.record(conversationId, event.type, event);
    for (const event of judgment.events) await this.record(conversationId, event.type, event);
    for (const event of patience.events) await this.record(conversationId, event.type, event);

    let llmPatch = {};
    if (combinedText) {
      try { llmPatch = await this.ai.extractAmbiguous(memoryWithIntent, combinedText, conversation); }
      catch (error) { await this.record(conversationId, "openai_error", { stage: "extractAmbiguous", error: error.message }); }
    }
    llmPatch.contradicciones = [];
    // CURP y NSS solo cuentan si se leyó el dato completo, no porque la IA diga que llegó.
    delete llmPatch.curp_recibida; delete llmPatch.nss_recibido; delete llmPatch.curp_valor; delete llmPatch.nss_valor;
    memory = mergeMemory(memoryWithIntent, llmPatch, reliability.patch, judgment.patch, patience.patch, { orchestration: { direct_request: judgment.question || orchestration.directRequest } });
    memory.orchestration.direct_answer = judgment.directAnswer || orchestration.directAnswer || null;
    memory.intent = intent;
    memory.contradicciones = reliability.contradictions;
    this.applyDocuments(memory, media.documentos);
    memory.pide_llamada = Boolean(memoryWithIntent.pide_llamada) || asksForCall(combinedText);
    memory.telefono_dado = (memory.pide_llamada && phoneInText(combinedText)) || memoryWithIntent.telefono_dado || null;

    const lastAsked = memoryWithIntent.ultima_pregunta;
    const slotState = memory.slots?.[`${lastAsked}_estado`];
    if (["curp", "nss"].includes(lastAsked) && slotState && slotState !== memoryWithIntent.slots?.[`${lastAsked}_estado`]) {
      memory.data_collection = { ...memory.data_collection, last_state_at: new Date().toISOString() };
    }
    if (intent.id === "RETIRO_AFORE_FALLECIMIENTO" && lastAsked === "afiliado_imss_al_fallecer") memory.tiene_imss = memoryWithIntent.tiene_imss;
    // Segunda vez que contesta algo que no encaja: se toma tal cual en lugar de insistir.
    const plainAnswer = combinedText && combinedText.length <= 120 && !judgment.question && !/[?¿]/.test(combinedText);
    if (plainAnswer && timesAsked(memory, lastAsked) >= 2) {
      if (lastAsked === "necesidad_principal" && !memory.necesidad_principal) memory.necesidad_principal = combinedText;
      if (lastAsked === "nombre" && !memory.nombre && /^(?!si$|sí$|no$|ok$)[\p{L}'-]{3,}$/iu.test(combinedText)) { memory.nombre = combinedText; memory.primer_nombre = combinedText; }
    }

    if (reliability.frustration.detected) {
      memory.experiencia = {
        ...memory.experiencia,
        frustration_score: Number(memoryWithIntent.experiencia?.frustration_score || 0) + reliability.frustration.score,
        frustration_events: arrays(memory.experiencia?.frustration_events, reliability.frustration.evidence),
      };
      await this.record(conversationId, "frustration_detected", { ...reliability.frustration, total: memory.experiencia.frustration_score });
    }
    await this.record(conversationId, "intent_classified", { intent, messageIds });

    memory.archivos_fallidos = media.audioFailed && !combinedText ? Number(memory.archivos_fallidos || 0) + 1 : 0;
    const sales = analyzeSales(memory);
    memory.ventas = sales;
    const finish = async event => {
      await this.memories.markProcessedMany(conversationId, messageIds);
      console.log(JSON.stringify({ event, version: CORE_VERSION, conversationId, messageIds }));
    };

    // 1. Casos que pasan de inmediato con un asesor.
    const immediate = this.immediateReason({ memory, media, combinedText, judgment, orchestration, patience });
    if (immediate) {
      await this.memories.set(conversationId, memory);
      await this.handoff(conversationId, conversation, memory, immediate.kind, immediate.reason);
      return finish("handoff_immediate");
    }

    // 2. Ya estaba listo y seguía sin haber asesor.
    if (memory.handoff.status === "pending") {
      await this.memories.set(conversationId, memory);
      const result = await this.handoff(conversationId, conversation, memory, memory.handoff.kind, memory.handoff.reason);
      const waiting = memory.orchestration.direct_answer || "Tu caso ya está listo. En cuanto se desocupe un asesor te escribe por aquí.";
      if (result.status !== "completed" && memory.ultima_respuesta_agente !== waiting) await this.say(conversationId, memory, waiting);
      return finish("handoff_pending");
    }

    let planner = planNext(memory);
    const received = lastAsked === "curp" ? memory.curp_recibida : lastAsked === "nss" ? memory.nss_recibido : false;

    // 3. "Déjame buscarla", "mañana te la mando": se respeta la pausa. El NSS no detiene la asignación.
    const later = patience.waitRequest || (lastAsked === "curp" && slotState === "ask_later");
    const postponedNss = lastAsked === "nss" && patience.state === "promised_later";
    if (later && !received && !postponedNss && !(combinedText && judgment.question)) {
      await this.memories.set(conversationId, memory);
      await this.say(conversationId, memory, "Claro, tómate tu tiempo. Cuando lo tengas a la mano me lo mandas por aquí.");
      await this.record(conversationId, "conversation_patience_pause", { slot: patience.slot, state: patience.state || slotState });
      return finish("conversation_patience_pause");
    }

    const directRequest = judgment.question || orchestration.directRequest;
    if (directRequest) {
      planner = { ...planner, direct_answer_first: true, direct_request: directRequest.type };
      // Si duda de la empresa o no sabe qué es la CURP, primero se le contesta sin volver a pedirla.
      if (["trust", "explain_curp"].includes(directRequest.type) && planner.question_key === "curp") planner = { ...planner, action: "responder_pregunta_cliente", question_key: null };
    }
    await this.record(conversationId, "decision_state", { sales, planner });
    memory.flujo = { fase: planner.action.startsWith("transferir") ? "transferencia" : planner.specialized ? "orientacion_especializada" : "datos", siguiente_paso: planner.question_key };

    // 4. Datos completos: se asigna.
    if (planner.action.startsWith("transferir")) {
      await this.memories.set(conversationId, memory);
      await this.handoff(conversationId, conversation, memory, planner.specialized ? "especial" : "datos", planner.specialized ? `Caso especial: ${intent.label}.` : "Datos completos.");
      return finish("handoff_complete");
    }

    // 5. Siguiente pregunta.
    const broken = lastAsked === "curp" && !memory.curp_recibida ? looksLikeBrokenCurp(combinedText) : null;
    let decision;
    if (broken) {
      memory.curp_invalida = broken;
      decision = { reply: "Creo que a esa CURP le falta o le sobra algún carácter; deben ser 18. ¿Me la mandas otra vez o en una foto?", question_key: "curp" };
    } else if (!combinedText || (media.audioFailed || media.unreadable)) {
      const notice = media.audioFailed ? "No pude escuchar tu audio. ¿Me lo puedes escribir?"
        : media.unreadable ? "No alcancé a leer bien el archivo que mandaste." : "Gracias, ya lo recibí.";
      if (media.audioFailed && !combinedText) decision = { reply: notice, question_key: null };
      else {
        const next = fallbackDecision({ ...memory, ultima_respuesta_agente: "-" }, planner);
        decision = { ...next, reply: `${notice} ${next.reply}` };
      }
    } else {
      decision = await this.composeReply(conversationId, conversation, memory, planner, combinedText);
      const kind = { pide_asesor: "El cliente pidió que lo atienda un asesor.", pago: "El cliente reportó un pago.", molestia: "El cliente está molesto." }[decision.handoff];
      if (kind) {
        await this.memories.set(conversationId, memory);
        await this.handoff(conversationId, conversation, memory, decision.handoff, kind);
        return finish("handoff_immediate");
      }
      if (Array.isArray(decision.add_labels) && decision.add_labels.includes("no_quiere_el_servicio")) await this.labels.mergeSafe(conversationId, ["no_quiere_el_servicio"], [], conversation);
    }

    await this.memories.set(conversationId, memory);
    const reply = await this.say(conversationId, memory, decision.reply);
    const key = decision.question_key || null;
    await this.memories.merge(conversationId, {
      // Si solo se pidió repetir el audio, sigue pendiente la misma pregunta.
      ultima_pregunta: key || (media.audioFailed && !combinedText ? lastAsked : null),
      preguntas_realizadas: arrays(memory.preguntas_realizadas, key ? [key] : []),
      intentos: key ? { ...memory.intentos, [key]: timesAsked(memory, key) + 1 } : memory.intentos,
    });
    await this.record(conversationId, "ai_reply_sent", { reply, questionKey: key, planner });
    return finish("processed");
  }

  immediateReason({ memory, media, combinedText, judgment, orchestration, patience }) {
    if (media.documentos.some(doc => doc.tipo === "comprobante_pago") || reportsPayment(combinedText)) return { kind: "pago", reason: "El cliente reportó un pago o mandó un comprobante." };
    if (isUpset(combinedText) || patience.pressure || memory.intent?.id === "QUEJA" || Number(memory.experiencia?.frustration_score || 0) >= 2) return { kind: "molestia", reason: "El cliente está molesto o tiene una queja." };
    if (judgment.humanPreference || asksForAdvisor(combinedText)) return { kind: "pide_asesor", reason: memory.pide_llamada ? "El cliente pidió que le llamen." : "El cliente pidió que lo atienda un asesor." };
    if (orchestration.shouldHandoffB2B || memory.intent?.id === "PROVEEDOR") return { kind: "proveedor", reason: "Quiere vender afiliaciones o ser proveedor." };
    if (judgment.shouldHandoff) return { kind: "pide_asesor", reason: judgment.handoffReason };
    if (memory.archivos_fallidos >= 2) return { kind: "otro", reason: "El cliente manda audios que no se pudieron escuchar." };
    return null;
  }

  async composeReply(id, conversation, memory, planner, text) {
    const maxChars = this.config.ai.maxReplyChars;
    const review = decision => {
      const reply = removeSignature(decision?.reply);
      const quality = checkReply(reply, { memory, questionKey: planner.question_key, maxChars });
      return { decision: { ...decision, reply, question_key: planner.question_key }, quality };
    };
    try {
      let current = review(await this.ai.generateDecision(conversation, memory, planner, text));
      if (current.decision.handoff) return current.decision;
      if (!current.quality.ok) {
        await this.record(id, "quality_repair", { reasons: current.quality.reasons });
        current = review(await this.ai.repairDecision(conversation, memory, planner, text, current.decision, current.quality.reasons));
      }
      // Si tocaba pedir un dato, la respuesta tiene que traer la pregunta.
      if (current.quality.ok && (!planner.question_key || current.decision.reply.includes("?")) && !(planner.question_key && answered(memory, planner.question_key))) return current.decision;
      await this.record(id, "quality_fallback", { reasons: current.quality.reasons, planner });
    } catch (error) {
      console.warn(`Aviso IA ${id}: ${error.message}`);
      await this.record(id, "openai_error", { stage: "generateDecision", error: error.message });
    }
    return fallbackDecision(memory, planner);
  }
}
