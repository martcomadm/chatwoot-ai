import test from "node:test";
import assert from "node:assert/strict";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { FACT_LOCKED_TYPES } from "../src/core/deterministic-decision-policy.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { explicitHumanRequest } from "../src/core/human-request.js";
import { detectPlanPreference } from "../src/sales/next-sales-engine.js";
import { deriveCommercialNeed } from "../src/sales/need-before-recommendation.js";

// Export del 14 al 15-dic. Frases reales de clientes (sin datos personales).

function harness({ memory = {}, texts = [] } = {}) {
  const sent = []; const events = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: ms }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: ms }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "«LLM»" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record(_i, type, data) { events.push({ type, data }); } },
  });
  return p.process(80, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }).then(() => ({ reply: sent.join(" ‖ "), events, mem, source: events.find(e => e.type === "ai_reply_sent")?.data?.decision_source }));
}

const PRICES = "El Plan 1 tiene un costo de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales. Ambos manejan un salario diario registrado de $480 MXN; el Plan 2 además contempla AFORE e INFONAVIT. ¿Qué te interesa más?";

test("'No quiero más que servicio médico' = solo servicio médico → Plan 1; no es 'no quiero servicio médico' (#13135)", async () => {
  const P2 = "Sí. Para eso tenemos el Plan 2, que además del servicio médico y continuación de semanas contempla aportaciones a AFORE y acumulación de puntos para INFONAVIT. Tiene un costo de $1,500 MXN mensuales. ¿Quieres que te explique cómo funciona?";
  const r = await harness({ memory: { ultima_respuesta_agente: P2, sales_cycle: { recommended_plan: "plan_2" } }, texts: ["No quiero más que servicio médico", "Es el plan 1?", "No tiene más que dos opciones?"] });
  assert.match(r.reply, /Plan 1/);
  assert.match(r.reply, /\$1,100/);
  assert.match(r.reply, /dos planes/);
  assert.doesNotMatch(r.reply, /es justamente para seguir sumando semanas/);
  assert.equal(r.mem.sales_cycle.recommended_plan, "plan_1");
});

test("'Solo quiero cotizar semanas, no quiero el servicio del IMSS' no es un rechazo (#13120)", async () => {
  const r = await harness({ memory: { ultima_respuesta_agente: PRICES }, texts: ["Solo quiero cotizar semanas No quiero el servicio del IMMS"] });
  assert.doesNotMatch(r.reply, /gracias por tu tiempo/);
  assert.match(r.reply, /Plan 1/);
  assert.match(r.reply, /servicio médico del IMSS viene incluido/);
});

test("trabaja con IMSS y pregunta si le pueden ayudar a jubilarse → caso especializado (#13129)", () => {
  const h = specializedAdviceHandoff("No tengo que pagar TANTO dinero porque tengo trabajo y tengo segurio lo que me interesa saber si ustedes con su conocimiento pueden ayudarme a jubilarme");
  assert.equal(h?.kind, "specialized_pension");
  // Una pregunta general de pensión sin estar trabajando sigue siendo de Mia.
  assert.equal(specializedAdviceHandoff("¿me pueden ayudar a pensionarme?"), null);
});

test("insultos a la IA por respuestas repetidas → pasa a una persona, no 'gracias por tu tiempo' (#13129)", () => {
  for (const t of [
    "Mendiga I.A. NO SIRBES PARA NADA SOLO PONER EL MISMO MENDIGO MENSA REPETITIBO BOY A BLOQUEAR A TODOS LOS supuestos asesores que son una mendiga plaga de frudulentos y no me conteste nada mendiga maquine estupida",
    "no sirves para nada",
    "eres una maquina estupida",
    "siempre me pones lo mismo, muy repetitivo",
  ]) assert.equal(explicitHumanRequest(t), true, t);
  for (const t of ["no me sirve el plan 2", "¿el plan 1 sirve para la pensión?"]) assert.equal(explicitHumanRequest(t), false, t);
});

test("'Si ya estoy cotizando ante el IMSS, ¿no me perjudica?' → respuesta del equipo, no despedida ni otra vez la CURP (#13106)", async () => {
  for (const t of ["Si ya estoy cotizando ante el imms ,no me perjudics", "ya tengo seguro por mi trabajo, no me afecta?", "si ya trabajo y cotizo no hay problema?"]) assert.equal(detectDirectRequest(t, {})?.answerKey, "already_insured_ok", t);
  assert.ok(FACT_LOCKED_TYPES.has("already_insured_ok"));
  const CURP = "Para continuar con tu expediente, compárteme por favor la CURP del titular. Si no la tienes a la mano, puedes enviarme una foto clara de la INE del titular como alternativa.";
  const r = await harness({ memory: { ultima_respuesta_agente: CURP, sales_cycle: { recommended_plan: "plan_1", start_confirmed: true } }, texts: ["Si ya estoy cotizando ante el imms ,no me perjudics"] });
  assert.match(r.reply, /no te perjudica/i);
  assert.match(r.reply, /se incrementa tu salario/);
  assert.doesNotMatch(r.reply, /felicidades|escríbeme por aquí/);
});

test("'¿aplica aquí en Huatulco? tengo que ver que sea serio' → ubicación y confianza (#13133)", () => {
  assert.equal(detectDirectRequest("Yo vivo en bahías d huatulco  oaxaca aplica aqui en esta bahías tengo q ver q sea serio todo no se como haría para saver", {})?.answerKey, "trust");
  assert.match(directAnswerText({ answerKey: "trust" }), /todo el país/);
});

test("'De dónde eres' pregunta la ubicación (#13179)", () => {
  for (const t of ["De dónde eres", "¿de donde son?"]) assert.equal(detectDirectRequest(t, {})?.answerKey, "location", t);
});

test("'El plan 2 me parece bien' elige el Plan 2 (#13133)", () => {
  for (const t of ["El plan 2 meparese bien", "el plan 1 me parece bien", "me parece bien el plan 2"]) assert.equal(detectPlanPreference(t), /2/.test(t) ? "plan_2" : "plan_1", t);
});

test("'tengo dos números de IMSS' → unificación de NSS (#13118)", () => {
  assert.equal(specializedAdviceHandoff("Si pero supuesta mente tengo dos números de imms")?.kind, "specialized_nss_unification");
});

test("'¿Cuántas semanas cotiza cada mes de pago?' → cuántas semanas suma un mes, no 'el pago es mensual' (#13177)", () => {
  for (const t of ["Cuántas semanas cotiza cada mes de pago", "cuantas semanas se suman al mes?", "con cada mes cuantas semanas me cuentan"]) assert.equal(detectDirectRequest(t, {})?.answerKey, "weeks_per_month", t);
  assert.ok(FACT_LOCKED_TYPES.has("weeks_per_month"));
  assert.match(directAnswerText({ answerKey: "weeks_per_month" }), /4\.3 semanas/);
});

test("'unos meses que dejé de aportar' es dejar de cotizar, no interés en AFORE (#13179)", () => {
  const need = deriveCommercialNeed("No tengo unos meses que deje de aportar");
  assert.notEqual(need.afore_infonavit, true);
  assert.equal(need.weeks, true);
  assert.equal(deriveCommercialNeed("quiero aportar a mi afore").afore_infonavit, true);
});

test("pensión en trámite: lo reconoce con 'resolución de pencion' y después no le recomienda plan (#13165)", async () => {
  assert.equal(detectDirectRequest("Aki sigo.pero estoy x juvilarme. Estoy esperando mi resolución de pencion", {})?.answerKey, "pension_in_process");
  const first = await harness({ memory: { ultima_respuesta_agente: "¿Sigues por aquí?" }, texts: ["Aki sigo.pero estoy x juvilarme. Estoy esperando mi resolución de pencion"] });
  assert.match(first.reply, /no te afilies/);
  const second = await harness({ memory: { ...first.mem }, texts: ["A eso vengo xke ya no sigo cotizando"] });
  assert.doesNotMatch(second.reply, /Plan 1 puede ajustarse|\$1,100/);
  assert.match(second.reply, /pensión/);
});

test("'¿Cuál es el servicio referente a semana cotizadas?' recomienda el Plan 1 (#13138)", () => {
  assert.equal(deriveCommercialNeed("Cual es el servicio referente a semana cotizadas??").weeks, true);
});

test("'Ok' después de 'cuando tengas tu CURP… arrancamos' no vuelve a ofrecer el plan (#13119)", async () => {
  const r = await harness({ memory: { ultima_respuesta_agente: "Perfecto. Cuando tengas a la mano tu CURP, número de seguridad social (NSS) e INE, envíamelos por aquí y arrancamos tu trámite con el Plan 2.", sales_cycle: { recommended_plan: "plan_2", deferral: "later" } }, texts: ["Ok"] });
  assert.doesNotMatch(r.reply, /Plan 2 es el que mejor|«LLM»/);
});

test("familiar de una persona que falleció → caso especializado a Captura (#13115, decisión del equipo 15-dic)", () => {
  for (const t of [
    "Y cuando la persona falleció yo como mamá q puedo aser",
    "OKy gracias pero si c puede seguir aportando en su lugar",
    "mi esposo murió, que me toca de su afore?",
    "se puede seguir cotizando a nombre de mi hijo que falleció",
  ]) assert.equal(specializedAdviceHandoff(t)?.kind, "specialized_deceased", t);
  for (const t of ["quiero el plan 1 para mí", "¿puedo pagar por transferencia?", "Lo q c pueda lograr"]) assert.equal(specializedAdviceHandoff(t), null, t);
});

test("'no tengo salario, solo el apoyo del gobierno' tras ofrecer programar el alta es falta de dinero, no 'hoy es domingo, mándame tu CURP' (MART-20261213-00147)", async () => {
  const { detectDeferral, aiIntentDeferral } = await import("../src/sales/customer-deferral.js");
  const t = "Por el momento no tengo salario,solo del apoyo que da el gobierno y es cada 2 meses🥺";
  for (const x of [t, "ahorita no tengo sueldo", "vivo de la pension del bienestar nada mas", "por el momento no tengo ingresos"]) assert.equal(detectDeferral(x), "no_money", x);
  for (const x of ["por el momento no tengo trabajo", "por el momento no cuento con IMSS"]) assert.notEqual(detectDeferral(x), "no_money", x);
  for (const x of []) assert.equal(detectDeferral(x), "no_money", x);
  const memory = {
    nombre: "Socorro Prueba",
    ultima_respuesta_agente: "Entiendo, no te preocupes. Para iniciar hoy no pagas nada: el primer pago se hace hasta que tu alta ya aparece vigente. Si te ayuda, dejamos tu trámite listo y programamos tu alta para cuando tengas el pago (por ejemplo, tu próxima quincena). ¿Para qué fecha te acomoda?",
    sales_cycle: { recommended_plan: "plan_1", schedule_offered: true },
  };
  const teamOff = { today: "domingo", next: "mañana lunes" };
  const d = aiIntentDeferral(memory, t, { intencion: "pospone", intencion_confianza: 0.9 }, { teamOff });
  assert.doesNotMatch(d.reply, /domingo|te aparto un lugar|CURP/);
  assert.match(d.reply, /no te preocupes/);
  // Otra respuesta a "¿para qué fecha te acomoda?" que la IA entiende como "pospone" y habla de cuándo tendrá el dinero.
  const d2 = aiIntentDeferral(memory, "hasta que me depositen", { intencion: "pospone", intencion_confianza: 0.9 }, { teamOff });
  assert.doesNotMatch(d2.reply, /domingo|te aparto un lugar/);
});

test("tono de 'lugar apartado' y 'si prefieres pensarlo con calma' en las respuestas de posponer (pedido del equipo 15-dic)", async () => {
  const { deferralDecision } = await import("../src/sales/customer-deferral.js");
  const PLAN = { nombre: "Rosa Prueba", sales_cycle: { recommended_plan: "plan_1", explained_plans: ["plan_1"] } };
  const later = deferralDecision(PLAN, "lo pienso y le aviso").reply;
  assert.match(later, /te dejo tu lugar apartado/);
  assert.match(later, /sea de los primeros en arrancar/);
  assert.match(later, /no pagas nada hasta que compruebes tu alta en el IMSS/);
  assert.match(later, /Si prefieres pensarlo con calma, escríbeme por aquí cuando quieras\.$/);
  assert.doesNotMatch(later, /CURP|documentos/, "a quien lo va a pensar no se le piden documentos");
  const money = deferralDecision({ ...PLAN, sales_cycle: { ...PLAN.sales_cycle, schedule_offered: true } }, "no tengo dinero").reply;
  assert.match(money, /lugar apartado.*de los primeros en arrancar.*Si prefieres pensarlo con calma/);
  assert.doesNotMatch(money, /CURP|documentos|\$/);
  const offer = deferralDecision(PLAN, "no tengo dinero").reply;
  assert.match(offer, /te aparto tu lugar/);
  const papers = deferralDecision(PLAN, "mañana te mando mis papeles").reply;
  assert.match(papers, /Te dejo tu lugar apartado para que tu trámite sea de los primeros en arrancar/);
  const which = deferralDecision(PLAN, "déjame pensar qué plan me conviene y le aviso").reply;
  assert.match(which, /te aparto tu lugar/);
});
