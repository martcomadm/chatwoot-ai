import test from "node:test";
import assert from "node:assert/strict";
import { detectDeferral, deferralDecision, detectClosing } from "../src/sales/customer-deferral.js";
import { confirmsStart } from "../src/sales/start-confirmation.js";
import { callRequest } from "../src/core/human-request.js";
import { existingClient } from "../src/core/agent-ownership.js";
import { detectDirectRequest } from "../src/orchestrator/conversation-orchestrator.js";
import { reactivationReplyDecision } from "../src/sales/reactivation.js";
import { buildOnboardingDecision } from "../src/operations/onboarding-service.js";
import { overviewChoiceText } from "../src/sales/need-menu.js";
import { ReactivationService } from "../src/operations/reactivation-service.js";

// Export del 27 al 30-nov. Datos de clientes ficticios.
const PITCH = { ultima_respuesta_agente: "Claro. El Plan 1 incluye servicio médico del IMSS… ¿Quieres que iniciemos tu trámite?", sales_cycle: { recommended_plan: "plan_1", pitched_plans: ["plan_1"] } };

test("#11846 #11073 #12417 #12421 #12496 #12527: quien ya no quiere recibe despedida, no otra oferta", () => {
  for (const t of [
    "Una disculpa ya adquirió el seguro en otra",
    "Gracias nada de esto tiene ningún caso....",
    "No..pues no tiene caso..yo tengo trabajo y si tengo seguro..pues ni modos mejor me espero..muchas gracias..",
    "Cómo quieres que inicie si no tienes certesa estás mal gracias no loco",
    "Perdone.pero ya no me interesa ya lo eche al holbido...",
    "Olvídalo. Bye",
    "No quiero saber más.",
    "Gracias pero x el momento no necesito nada\nBuena tarde\nGracias",
  ]) {
    const d = deferralDecision(PITCH, t);
    assert.equal(d?.deferral, "declined", t);
    assert.match(d.reply, /gracias por tu tiempo/, t);
    assert.doesNotMatch(d.reply, /CURP|domingo|\?/, t);
  }
  // Lo contrario: pospone con fecha o pide algo, no es rechazo.
  assert.notEqual(deferralDecision(PITCH, "Ahorita no tengo el NSS pero mañana te lo mando")?.deferral, "declined");
  assert.equal(deferralDecision(PITCH, "No me interesa el Infonavit, ¿el Plan 1 qué incluye?"), null);
});

test("#12486 #12503: un 'no' pelón a '¿iniciamos?' o a la llamada es rechazo; a '¿te explico?' no", () => {
  const start = { ...PITCH, ultima_respuesta_agente: "El Plan 1 te permite seguir cotizando… ¿Deseas comenzar con tu trámite de afiliación?" };
  for (const t of ["Nooo", "No y muchas", "No"]) assert.equal(deferralDecision(start, t)?.deferral, "declined", t);
  const call = { ...PITCH, ultima_respuesta_agente: "¿Prefieres que un asesor te llame unos minutos y te explique el Plan 2 con calma? Dime sí y a qué hora te queda bien, y te marcamos a este número." };
  assert.equal(deferralDecision(call, "Nooooo")?.deferral, "declined");
  const explain = { ...PITCH, ultima_respuesta_agente: "Entiendo. Si tu prioridad es continuar cotizando semanas, el Plan 1 puede ajustarse. ¿Quieres que te explique cómo funciona?" };
  assert.notEqual(deferralDecision(explain, "No")?.deferral, "declined");
});

test("#12503 #12460 #12420: lo va a consultar o es para un familiar: pospone sin volver a ofrecer", () => {
  for (const t of ["Les informaré a mis hijos ya que es para ellos, si les interesa les comparte el número gracias", "Creo que no me entendió se los compartiré a mis hijos y que ellos decidan", "Deje y le comento AH ver k me dice el."]) {
    assert.equal(detectDeferral(t), "later", t);
  }
  const d = deferralDecision(PITCH, "Hola mire no es para mi es para un tío que quiere pagar su imss pero por el momento anda fuera y le voy a pasar su número");
  assert.doesNotMatch(d?.reply || "", /qué es lo que buscas/);
  assert.match(d?.reply || "", /tío|familiar|escribirnos/);
});

test("#12501: 'hasta luego' después de despedirse es cortesía", () => {
  assert.equal(detectClosing("Bien buenas tardes hasta luego", { lastReply: "Con gusto. Quedo al pendiente; cuando quieras continuar, escríbeme por aquí." }), true);
  assert.equal(deferralDecision({ ...PITCH, ultima_respuesta_agente: "Con gusto. Quedo al pendiente; cuando quieras continuar, escríbeme por aquí." }, "Bien buenas tardes hasta luego")?.reply, "");
});

test("#12114 #12393: 10 dígitos cuando Mia pidió el NSS no es 'llámame': se pide revisar el NSS", () => {
  const ask = "Gracias, recibí tu archivo, pero no alcanzo a leer ahí tu número de seguridad social (NSS). ¿Me lo puedes escribir por aquí? Son 11 dígitos.";
  assert.equal(callRequest("4179510131\nEste", ask), false);
  assert.equal(callRequest("1273562100", "Gracias. Ahora compárteme por favor el número de seguridad social (NSS) del titular."), false);
  assert.equal(callRequest("5512345678", "¿A qué número y en qué horario te queda mejor que te marquemos?"), true, "sin pedir NSS sigue siendo su teléfono");
  const mem = { sales_cycle: { authorized: true, selected_plan: "plan_2" }, operations: { sale_id: "s", onboarding_next: "nss", documents_missing: ["nss", "ine"] }, ultima_respuesta_agente: ask };
  assert.match(buildOnboardingDecision(mem, "4179510131\nEste")?.reply || "", /11 dígitos y el que me enviaste tiene 10/);
});

test("#12425: '2' (con 'Okey') al resumen de planes elige el Plan 2", () => {
  const overview = "Te lo resumo para que elijas: el Plan 1 ($1,100 MXN mensuales) incluye…; el Plan 2 ($1,500 MXN mensuales) incluye… ¿Cuál te interesa más, el Plan 1 o el Plan 2?";
  assert.equal(overviewChoiceText(overview, "Okey 2"), "Me interesa el Plan 2");
  assert.equal(overviewChoiceText(overview, "Va el 1"), "Me interesa el Plan 1");
});

test("#12514 #12508: aceptar con 'me gustaría empezar con el trámite'; 'ok, una duda' no acepta", () => {
  const asked = { ultima_respuesta_agente: "Sí, el pago es mensual: el Plan 1 cuesta $1,100 MXN al mes. ¿Tienes alguna duda sobre el Plan 1 o quieres que iniciemos tu trámite?", sales_cycle: { recommended_plan: "plan_1" } };
  assert.equal(confirmsStart("No tengo ninguna pues le agradezco mucho su fina atención pues me gustaría empezar con el tramite", asked), true);
  assert.equal(confirmsStart("ok\nuna duda", asked), false);
  assert.equal(confirmsStart("ok", asked), true);
});

test("#12504 #12516: 'no estoy trabajando' / 'no cotizo' no recibe 'mientras trabajes…'", () => {
  for (const t of ["buen dia pregunta cmo puedo hacer para seguir con mi cotización si no estoy trabajando ni tengo seguro pero empece a laborar en 2001 con seguro social pero actualmente no estoy trabajando me despidieron", "Buenas noches, tengo 58 años y tiene tiempo que no cotizo en el IMSS"]) {
    assert.notEqual(detectDirectRequest(t)?.answerKey, "employed", t);
  }
  assert.equal(detectDirectRequest("Actualmente estoy trabajando y tengo seguro")?.answerKey, "employed");
});

test("#12501 #12521: precio con 'cuánto cobrarían' y ubicación con faltas", () => {
  assert.equal(detectDirectRequest("Ustedes podrían ayudarme ycomo cuánto cobrarían por esos trámites k necesito")?.answerKey, "price");
  assert.equal(detectDirectRequest("Dime rndonde estas uvicada")?.answerKey, "location");
});

test("#12527: quien ya paga a MARTCOM es cliente, no prospecto", () => {
  for (const t of ["Pensé que me tenían en cuenta como cliente activo", "Pensando que ustedes me tenían en sus afiliados, con lo que aporto a ustedes"]) assert.equal(existingClient(t), true, t);
  assert.equal(existingClient("¿Cómo me doy de alta con ustedes?"), false);
});

test("#12338: 'Pos si necesito asesoría' a la plantilla de reactivación es interés", () => {
  const s4 = { reactivation: { awaiting_reply: true, sent: [{ template: "seguimiento4" }] }, sales_cycle: {} };
  assert.match(reactivationReplyDecision(s4, "Pos si nesito asoria")?.reply || "", /^Con gusto te ayudo|^¡Qué gusto!/);
});

test("reactivación: no se le escribe si una persona del equipo le escribió después del cliente (#11761, #12107)", async () => {
  const day = 24 * 3600 * 1000;
  const now = new Date("2026-11-28T17:00:00Z");
  const memory = { id: 77, sales_cycle: { recommended_plan: "plan_1" } };
  const sent = [];
  const events = { get: () => [{ timestamp: new Date(now - 5 * day).toISOString(), details: { customer_text: "gracias" } }], async record(_i, t, d) { sent.push(["event", t, d?.reason || null]); } };
  const messages = [
    { id: 1, message_type: 0, content: "gracias", created_at: (now - 5 * day) / 1000 },
    { id: 2, message_type: 1, content: "Le agradezco que haya tomado mi llamada…", created_at: (now - 2 * day) / 1000, sender: { id: 88, type: "user" } },
  ];
  const svc = new ReactivationService({
    memories: { list: () => [memory], get: () => memory, async merge() {} }, inspectorEvents: events,
    templates: { async sendNamed(id, name) { sent.push(["template", name]); return { sent: true }; } },
    chatwoot: { async getConversation() { return { meta: { assignee: { id: 53 } }, labels: [] }; }, async getMessages() { return { payload: messages }; } },
    settings: { reactivation: () => ({ enabled: true, daily_cap: 10 }) }, miaAgentId: 53, selfSenders: { isOwn: m => Number(m.sender?.id) === 53 },
  });
  await svc.tick(now);
  assert.ok(!sent.some(s => s[0] === "template"), "no manda plantilla");
  // Si lo último fue de Mia, sí se manda.
  messages[1].sender.id = 53;
  await svc.tick(now);
  assert.ok(sent.some(s => s[0] === "template"));
});

test("#12426: un mensaje de hace días (el cliente le contestaba a una persona) ya no se contesta al retomarlo", async () => {
  const { ConversationProcessor } = await import("../src/core/conversation-processor.js");
  const now = Date.now() / 1000;
  const run = async createdAt => {
    const messages = [
      { id: 10, message_type: 1, content: "Intenté comunicarme vía llamada telefónica…", created_at: createdAt - 600, sender: { id: 88, type: "user" } },
      { id: 11, message_type: 0, content: "Me puedes dar más información del Plan 1", created_at: createdAt, sender: { type: "contact" }, sender_type: "Contact" },
    ];
    let memory = { id: 90, ultima_respuesta_agente: "Listo, tu expediente está completo.", sales_cycle: { recommended_plan: "plan_1" } };
    const sent = [], events = [];
    const p = new ConversationProcessor({
      config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
      chatwoot: { async getConversation() { return { id: 90, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [structuredClone(messages[1])] }; }, async getMessages() { return { payload: structuredClone(messages) }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); } },
      labels: { async mergeSafe() { return []; } },
      memories: { get: () => structuredClone(memory), async set(_i, n) { memory = n; }, async merge(_i, patch) { memory = { ...memory, ...patch }; }, hasProcessed: () => false, async markProcessedMany() {} },
      agentRotation: {}, handoffRouter: {}, workflow: null, followUps: { afterReply() {}, customerWrote() {} },
      ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "«LLM»" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
      inspectorEvents: { async record(_i, type, data) { events.push(type); } },
    });
    await p.process(90, { ids: ["11"], webhookMessages: new Map([["11", messages[1]]]) });
    return { sent, events };
  };
  const old = await run(now - 3 * 24 * 3600);
  assert.equal(old.sent.length, 0, "no se contesta un mensaje de hace 3 días");
  // Desde el 1-dic también lo frena la regla de "una persona le escribió" (aplica a prospectos).
  assert.ok(old.events.includes("stale_batch_skipped") || old.events.includes("person_answering_skip"));
});

test("#12400: retiro por desempleo — sí afecta y quita semanas (confirmado por Dirección, 30-nov)", async () => {
  const { orchestrateConversation } = await import("../src/orchestrator/conversation-orchestrator.js");
  const { FACT_LOCKED_TYPES } = await import("../src/core/deterministic-decision-policy.js");
  for (const t of [
    "¡Hola! Quiero más información, saber si afectan las semanas descontadas por desempleo, para mí pensión",
    "Soy ley 73 y ya estoy pagando salario topado al IMSS, pero debo 181 semanas por desempleo, mi pregunta es: si me afecta o no para mí pensión",
    "Si retiro por desempleo de mi afore me quitan semanas?",
  ]) {
    const o = orchestrateConversation(t, {});
    assert.equal(o.directRequest?.answerKey, "unemployment_withdrawal", t);
    assert.match(o.directAnswer, /^Sí afecta/);
  }
  assert.ok(FACT_LOCKED_TYPES.has ? FACT_LOCKED_TYPES.has("unemployment_withdrawal") : FACT_LOCKED_TYPES.includes("unemployment_withdrawal"));
  assert.notEqual(orchestrateConversation("Me despidieron y no tengo seguro", {}).directRequest?.answerKey, "unemployment_withdrawal");
});
