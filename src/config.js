import path from "node:path";
import { DEFAULT_SCHEDULE, parseSchedule } from "./core/business-hours.js";
import { parseFollowUpMinutes } from "./core/follow-up.js";

// Falla al arrancar si AI_SCHEDULE está mal escrito, en vez de atender en un horario equivocado.
function validSchedule(text) { parseSchedule(text); return text; }

function parseBool(value, fallback = false) {
  if (value == null || value === "") return fallback;
  return ["1","true","yes","on","si","sí"].includes(String(value).trim().toLowerCase());
}

function parseAgents(value) {
  return String(value || "").split(",").map(item => item.trim()).filter(Boolean).map(item => {
    const [idPart, ...nameParts] = item.split(":"); const id = Number(idPart.trim());
    if (!Number.isFinite(id) || id <= 0) return null;
    return { id, name: nameParts.join(":").trim() || `Agente ${id}` };
  }).filter(Boolean);
}
function parseIds(value) { return String(value || "").split(",").map(v => Number(v.trim())).filter(v => Number.isFinite(v) && v > 0); }

const required = ["CHATWOOT_BASE_URL","CHATWOOT_ACCOUNT_ID","CHATWOOT_INBOX_ID","CHATWOOT_AI_AGENT_ID","CHATWOOT_ACCESS_TOKEN","OPENAI_API_KEY","OPENAI_MODEL","APP_ENV","ALLOWED_INBOX_IDS"];

export function validateNextIsolation(config) {
  if (String(config.appEnv || "").toLowerCase() !== "next") throw new Error("MARTCOM AI Next requiere APP_ENV=next");
  if (!Array.isArray(config.allowedInboxIds) || !config.allowedInboxIds.length) throw new Error("ALLOWED_INBOX_IDS debe contener al menos un inbox autorizado");
  if (!config.allowedInboxIds.includes(Number(config.chatwoot?.inboxId))) throw new Error(`CHATWOOT_INBOX_ID ${config.chatwoot?.inboxId} no está autorizado en ALLOWED_INBOX_IDS`);
  const agentId = Number(config.chatwoot?.agentId);
  if (!Number.isFinite(agentId) || agentId <= 0) throw new Error("CHATWOOT_AI_AGENT_ID debe identificar al usuario exclusivo de NEXT");
  if (agentId === 12) throw new Error("El agente 12 pertenece a AXEL IA de producción y está prohibido para NEXT");
  // 21-dic: buzones del sitio web que también atiende Mia; cada uno debe estar autorizado y no ser el compartido 6.
  for (const id of config.chatwoot?.webInboxIds || []) {
    if (!config.allowedInboxIds.includes(Number(id))) throw new Error(`CHATWOOT_WEB_INBOX_IDS: el inbox ${id} no está autorizado en ALLOWED_INBOX_IDS`);
    if (Number(id) === 6) throw new Error("CHATWOOT_WEB_INBOX_IDS no puede incluir el inbox 6 compartido");
  }
  if (Number(config.chatwoot?.inboxId) === 6 && agentId !== 53) throw new Error("Inbox 6 compartido solo está autorizado para el usuario LAB 53");
  const root = path.resolve(config.storage?.dataDir || "");
  if (!root || root === "/" || root === "/app/data") throw new Error("NEXT_DATA_DIR debe ser un directorio independiente y no puede ser /app/data");
  for (const [key, file] of Object.entries(config.storage || {})) {
    if (key === "dataDir") continue;
    const resolved = path.resolve(String(file || ""));
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`${key} debe permanecer dentro de NEXT_DATA_DIR (${root})`);
  }
  return true;
}

// Mismos asesores toda la semana (oct-2026).
// 21-oct-2026: Tonatiuh Ramirez (31) sustituye a Adriana Rangel (24), que cambió de puesto.
export const DEFAULT_HANDOFF_AGENTS = "26:Pamela Montiel,31:Tonatiuh Ramirez,20:Jonathan Nuñez,40:Alberto Gonzalez";

// 23-oct-2026: los casos que piden atención humana (no las llamadas) van a esta rotación.
// Las solicitudes de llamada siguen con la rotación de asesores de arriba.
export const DEFAULT_HUMAN_HANDOFF_AGENTS = "62:Jaqueline Juárez,58:Erika Balanzario,59:Brenda Torres";

export function loadConfig() {
  for (const key of required) if (!process.env[key]) throw new Error(`Falta la variable obligatoria ${key}`);
  const dataDir = path.resolve(process.env.NEXT_DATA_DIR || "/app/data-next");
  const config = {
    appEnv: String(process.env.APP_ENV || "").trim().toLowerCase(), allowedInboxIds: parseIds(process.env.ALLOWED_INBOX_IDS), port: Number(process.env.PORT || 3000),
    chatwoot: { baseUrl: process.env.CHATWOOT_BASE_URL.replace(/\/+$/, ""), accountId: Number(process.env.CHATWOOT_ACCOUNT_ID), inboxId: Number(process.env.CHATWOOT_INBOX_ID), agentId: Number(process.env.CHATWOOT_AI_AGENT_ID), token: process.env.CHATWOOT_ACCESS_TOKEN, webInboxIds: parseIds(process.env.CHATWOOT_WEB_INBOX_IDS) },
    openai: { apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL, strongModel: process.env.OPENAI_MODEL_STRONG || "", timeoutMs: Number(process.env.OPENAI_TIMEOUT_MS || 30000), transcribeModel: process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-transcribe", maxRetries: Number(process.env.OPENAI_MAX_RETRIES ?? 1) },
    ai: { timezone: process.env.AI_TIMEZONE || "America/Mexico_City", schedule: validSchedule(process.env.AI_SCHEDULE || DEFAULT_SCHEDULE), followUp: { enabled: parseBool(process.env.FOLLOWUP_ENABLED, true), minutes: parseFollowUpMinutes(process.env.FOLLOWUP_MINUTES) }, maxHistory: Number(process.env.AI_MAX_HISTORY_MESSAGES || 50), bufferMs: Number(process.env.AI_MESSAGE_BUFFER_MS || 3000), maxReplyChars: Number(process.env.AI_MAX_REPLY_CHARS || 850), assignedLabel: process.env.AI_ASSIGNED_LABEL || "asignado", unattendedLabel: process.env.AI_UNATTENDED_LABEL || "sin_atender", validationLabel: process.env.AI_VALIDATION_LABEL || "validacion", publicName: process.env.AI_PUBLIC_NAME || "Mia de MARTCOM", introAgents: String(process.env.AI_INTRO_AGENTS || "Mia de MARTCOM").split(",").map(v => v.trim()).filter(Boolean) },
    storage: { dataDir, memoryFile: process.env.MEMORY_FILE || path.join(dataDir,"conversation-memory.json"), rotationFile: process.env.AGENT_ROTATION_FILE || path.join(dataDir,"agent-rotation.json"), handoffRotationFile: process.env.HANDOFF_ROTATION_FILE || path.join(dataDir,"handoff-rotation.json"), humanHandoffRotationFile: process.env.HUMAN_HANDOFF_ROTATION_FILE || path.join(dataDir,"human-handoff-rotation.json"), inspectorEventsFile: process.env.INSPECTOR_EVENTS_FILE || path.join(dataDir,"inspector-events.json"), handoffConfigFile: process.env.HANDOFF_CONFIG_FILE || path.join(dataDir,"handoff-config.json"), salesFile: process.env.SALES_FILE || path.join(dataDir,"sales.json"), opsUsersFile: path.join(dataDir,"ops-users.json"), opsSessionsFile: path.join(dataDir,"ops-sessions.json"), opsAuditFile: path.join(dataDir,"ops-audit.json"), opsSettingsFile: path.join(dataDir,"ops-settings.json"), opsAccountsImageFile: path.join(dataDir,"ops-accounts-image.bin") },
    // 9-nov: el equipo trabaja completo sábados y domingos; por defecto no hay días sin equipo.
    team: { offDays: process.env.TEAM_OFF_DAYS ?? "" },
    handoff: { enabled: parseBool(process.env.AUTO_HANDOFF,true), sundayAgents: parseAgents(process.env.HANDOFF_SUNDAY_AGENTS || DEFAULT_HANDOFF_AGENTS), saturdayAgents: parseAgents(process.env.HANDOFF_SATURDAY_AGENTS || DEFAULT_HANDOFF_AGENTS), weekdayAgents: parseAgents(process.env.HANDOFF_WEEKDAY_AGENTS || DEFAULT_HANDOFF_AGENTS), humanAgents: parseAgents(process.env.HUMAN_HANDOFF_AGENTS || DEFAULT_HUMAN_HANDOFF_AGENTS) },
    // Plantillas aprobadas de WhatsApp. Vacío = desactivada.
    whatsappTemplates: { validity: process.env.TEMPLATE_VALIDITY ?? "vigencia1", referral: process.env.TEMPLATE_REFERRAL ?? "recomendacion2", followUp24h: process.env.TEMPLATE_FOLLOWUP_24H ?? "seguimiento3" },
    webhookSecret: process.env.WEBHOOK_SECRET || "",
    inspector: { token: process.env.INSPECTOR_TOKEN || "", maxEventsPerConversation: Number(process.env.INSPECTOR_MAX_EVENTS_PER_CONVERSATION || 200), adminToken: process.env.INSPECTOR_ADMIN_TOKEN || "", testConversations: parseIds(process.env.INSPECTOR_TEST_CONVERSATIONS) },
    operations: { token: process.env.OPERATIONS_TOKEN || process.env.INSPECTOR_ADMIN_TOKEN || "", customerServiceTeamId: Number(process.env.CUSTOMER_SERVICE_TEAM_ID || 0) },
  };
  validateNextIsolation(config); return config;
}
