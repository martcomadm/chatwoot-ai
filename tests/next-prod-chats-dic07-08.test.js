import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { fixCommonTypos } from "../src/semantic/typos.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { acceptsAdvisorOffer } from "../src/core/human-request.js";
import { isChainSpam } from "../src/semantic/auto-reply.js";
import { deriveCommercialNeed } from "../src/sales/need-before-recommendation.js";
import { FACT_LOCKED_TYPES } from "../src/core/deterministic-decision-policy.js";
import { givenName, addressName } from "../src/semantic/name-validator.js";
import { deferralDecision } from "../src/sales/customer-deferral.js";
import { personAnsweredLast } from "../src/core/agent-ownership.js";
import { parseCaseData } from "../src/sales/case-diagnosis.js";
import { ConversationProcessor } from "../src/core/conversation-processor.js";

// Export del 7 al 8-dic. Frases reales de clientes (sin datos personales); nombres y números ficticios.
const key = text => detectDirectRequest(fixCommonTypos(text), {})?.answerKey;

test("typos: 'citizando' y 'saver' (export 7 al 8-dic)", () => {
  // #12908: ya cotiza; preguntaba de qué era el costo y recibió otra vez los precios.
  assert.equal(key("Estoy citizando actualmente mi derechos estan activos , no entiendo de que es el costo que me comentas"), "employed");
  // #12951: la primera vez que pregunta sus semanas se le hace el diagnóstico (regla del 2-nov).
  assert.equal(key("Quiero saver cuantas semanas cotizadas tengo"), "weeks_review");
});

test("semanas extraviadas o que no aparecen → aclaración en el IMSS, no 'misma empresa' (export 7 al 8-dic)", () => {
  for (const t of [
    "Me faltan como ocho semanas  pero x ahi estan estraviafas x k cuando yo empece a trabajar fue en 1972 no abias compus puro papelito las.altas y bajas",
    "Desde el 85 tengo trabajando y esa semana no me aparecen.",
    "No encuentro mis semanas cotizadas de 1972 a 1978 tu me puedes ayudar a encontrarlas",
  ]) assert.equal(key(t), "missing_weeks", t);
  // Lo de la empresa sigue igual.
  assert.equal(key("¿Cada mes se da de baja y vuelve a incorporar?"), "same_company");
});

test("'¿cuánto se pagaría?' es pregunta de precio (#12924, se quedó sin respuesta)", () => {
  assert.equal(key("Y eso como seria   cuanto se pagaría"), "price");
});

test("'no tengo afore ni infonavit' → no es requisito; se explican los dos planes (#12924)", () => {
  for (const t of ["Pero yo no tengo afore ni infonabit", "no tengo infonavit ni afore"]) assert.equal(key(t), "no_afore_needed", t);
  assert.ok(FACT_LOCKED_TYPES.has("no_afore_needed"));
  const reply = directAnswerText({ answerKey: "no_afore_needed" });
  assert.match(reply, /No es requisito tener AFORE ni INFONAVIT/);
  assert.match(reply, /\$1,100/);
  assert.match(reply, /\$1,500/);
  assert.notEqual(key("¿Cómo sé si tengo afore?"), "no_afore_needed");
});

test("pensión negada por no poder comprobar semanas → la revisa una persona (#12943)", () => {
  const r = specializedAdviceHandoff("No me di de baja hace un año para mi jubilación y como no puedo comprobar cotizacion antes de 1997 no me la aceptaron por eso necesito de su ayuda");
  assert.equal(r?.kind, "specialized_pension");
  assert.equal(specializedAdviceHandoff("quiero pensionarme el próximo año"), null);
});

test("'si te paso mi NSS e INE, ¿puedes investigar eso?' → verificación por una persona (#12900)", () => {
  assert.equal(specializedAdviceHandoff("Si te paso el número del seguro social y una copia de mi INE, ¿puedes investigar eso?")?.kind, "specialized_verification");
});

test("'Ok' a '¿Quieres que te comunique con uno?' acepta al asesor (#12302: recibió la recomendación del plan)", () => {
  const last = "Para revisar bien tu caso y resolver lo que me comentas, lo mejor es que lo vea un asesor. ¿Quieres que te comunique con uno?";
  for (const t of ["Ok", "Si", "Sí por favor"]) assert.equal(acceptsAdvisorOffer(t, last), true, t);
  assert.equal(acceptsAdvisorOffer("No gracias", last), false);
  assert.equal(acceptsAdvisorOffer("Ok", "¿Quieres que te explique cómo funciona?"), false);
});

test("cadenas con enlaces de tiendas (Temu) no se contestan (#12940)", () => {
  assert.equal(isChainSpam("🤏😫 Me falta literalmente UN toque https://temu.com/s/AbCdEf123"), true);
  assert.equal(isChainSpam("Hola, quiero información del IMSS https://temu.com/s/AbCdEf123"), false);
  assert.equal(isChainSpam("Mira mi pago https://www.bbva.mx/x"), false);
});

test("retirar dinero de la AFORE no es interés en el Plan 2 (#12900, #12911)", () => {
  for (const t of ["Lo que quiero es pensionarme o retirar lo máximo posible de mi Afore.", "No ya no voy a cotizar y como me sacaron 3 num de seguro quiero ver que me toca de mi afore"]) {
    assert.equal(deriveCommercialNeed(t, {}).afore_infonavit, false, t);
    assert.equal(detectDirectRequest(t, {})?.answerKey, "afore_withdrawal", t);
  }
  // "ya no voy a cotizar" quita el interés en semanas aunque antes lo hubiera dicho.
  assert.equal(deriveCommercialNeed("No ya no voy a cotizar", { weeks: true }).weeks, false);
  assert.equal(deriveCommercialNeed("Servicio medico y Aforé Infonavit", {}).afore_infonavit, true);
  assert.equal(deriveCommercialNeed("quiero aportar a mi afore", {}).afore_infonavit, true);
});

test("nombre del expediente en formato CURP: se usa el nombre de pila, no el apellido (#12348: 'Claro, Cuevas')", () => {
  assert.equal(givenName("LOPEZ RUIZ MARTA ELENA"), "MARTA");
  assert.equal(givenName("DE LA ROSA PEREZ JUAN"), "JUAN");
  assert.equal(givenName("Marta Elena López Ruiz"), "Marta");
  assert.equal(addressName({ nombre: "LOPEZ RUIZ MARTA ELENA", primer_nombre: "LOPEZ" }), "MARTA");
  const d = deferralDecision({ nombre: "LOPEZ RUIZ MARTA ELENA", primer_nombre: "LOPEZ", ultima_respuesta_agente: "¿Te quedó alguna duda sobre el Plan 1?" }, "lo pienso y te aviso");
  assert.match(d?.reply || "", /Marta/);
  assert.doesNotMatch(d?.reply || "", /Lopez|López/);
});

test("el equipo llevaba el chat (3 mensajes seguidos) y la clienta contesta 2 días después → Mia no responde (#12348)", () => {
  const now = Math.floor(Date.now() / 1000);
  const day = 24 * 3600;
  const team = (id, at, content) => ({ id, message_type: 1, content, created_at: at, sender_type: "User", sender: { id: 77, type: "user", name: "Asesor" } });
  const messages = [
    { id: 1, message_type: 1, content: "Tu proceso de validación fue aprobado…", created_at: now - 7 * day, sender_type: "User", sender: { id: 53, type: "user" } },
    team(2, now - 4 * day, "Le informo que ya cuenta con vigencia."),
    team(3, now - 3 * day, "Le recuerdo que hoy corresponde su fecha de pago."),
    team(4, now - 2 * day, "¿Tuvo algún inconveniente para realizar su pago?"),
    { id: 5, message_type: 0, content: "Salí de la ciudad, cancelo todo", created_at: now - 60, sender_type: "Contact", sender: { type: "contact" } },
  ];
  assert.ok(personAnsweredLast({ messages }, ["5"], { miaAgentId: 53 }));
  // Con un solo mensaje del equipo de hace dos días se mantiene la ventana de 24 h.
  const one = [messages[0], { ...messages[3] }, messages[4]];
  assert.equal(personAnsweredLast({ messages: one }, ["5"], { miaAgentId: 53 }), null);
});

test("'Empecé 1994… tengo como 25 sin cotizar' es Ley 73 desde 1994, no 2025 (#11350)", () => {
  const data = parseCaseData("Empecé 1994 trabajé como 5 años y tengo como 25 sin cotizar", { askedStartYear: true });
  assert.equal(data.startYear, 1994);
  assert.equal(data.ley, 73);
  assert.equal(parseCaseData("empecé a cotizar en 1985").startYear, 1985);
  assert.equal(parseCaseData("me dieron de alta en el 90").startYear, 1990);
});

function harness({ memory, history = [], texts }) {
  const sent = []; let mem = structuredClone({ presentacion_realizada: true, ...memory });
  const hist = history.map((t, i) => ({ id: 900 + i, message_type: 1, content: t, private: false, attachments: [], sender: { type: "user", id: 53 }, sender_type: "User", sender_id: 53, created_at: 1000 + i }));
  const ms = texts.map((t, i) => ({ id: 990 + i, message_type: 0, content: t, private: false, attachments: [], sender: { type: "contact" }, sender_type: "Contact", created_at: 2000 + i }));
  const p = new ConversationProcessor({
    config: { chatwoot: { inboxId: 7, agentId: 53 }, ai: { validationLabel: "validacion", publicName: "Mia de MARTCOM", maxReplyChars: 850 }, operations: {} },
    chatwoot: { async getConversation() { return { id: 80, inbox_id: 7, meta: { assignee: { id: 53 } }, labels: [], messages: [...hist, ...ms] }; }, async sendMessage(_i, t, priv) { if (!priv) sent.push(t); }, async getMessages() { return { payload: [...hist, ...ms] }; } },
    labels: { async mergeSafe() { return []; } },
    memories: { get: () => structuredClone(mem), async set(_i, next) { mem = next; }, async merge() {}, hasProcessed: () => false, async markProcessedMany() {} },
    agentRotation: {}, handoffRouter: {}, workflow: null,
    ai: { extractAmbiguous: async () => ({}), generateDecision: async () => ({ reply: "" }), repairDecision: async () => ({ reply: "" }), handoffSummary: async () => "" },
    inspectorEvents: { async record() {} },
  });
  return { run: async () => { await p.process(80, { ids: ms.map(m => String(m.id)), webhookMessages: new Map(ms.map(m => [String(m.id), m])) }); return sent; } };
}

test("la respuesta fija de pensión no sale dos veces aunque cambie la pregunta del final (#12946)", async () => {
  const pension = "Eso depende de tu caso: principalmente de si empezaste a cotizar antes o después del 1 de julio de 1997, de cuántas semanas tienes reconocidas y de tu edad. Como empezaste a cotizar antes del 1 de julio de 1997, tu caso se revisa con las reglas de la Ley 73: necesitas al menos 13 meses de afiliación antes de tramitar tu pensión para reactivar tus derechos. Con tu constancia de semanas cotizadas se puede revisar cuánto te falta. Lo que nosotros hacemos es ayudarte a seguir sumando semanas con el Plan 1, de $1,100 MXN mensuales, que además incluye servicio médico del IMSS. ¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?";
  const between = "Por su edad y al haber cotizado antes de 1997, su caso se revisa bajo Ley 73. ¿Actualmente cuenta con servicio médico vigente en el IMSS?";
  const sent = await harness({ memory: { pension_data: { cotizo_antes_1997: true }, ultima_respuesta_agente: between }, history: [pension, between], texts: ["Bueno, primero sería saber cuántas semanas tengo cotizadas y saber si esas semanas me alcanza para la pensión, ¿verdad? Y luego, pues ya seguiría adelante."] }).run();
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0], /^Eso depende de tu caso/);
  assert.match(sent[0], /asesor/);
});
