import test from "node:test";
import assert from "node:assert/strict";
import { deferralDecision, detectClosing, detectDeferral } from "../src/sales/customer-deferral.js";
import { callRequest, acceptsCallOffer } from "../src/core/human-request.js";
import { detectDirectRequest, orchestrateConversation } from "../src/orchestrator/conversation-orchestrator.js";
import { declinesOnboarding } from "../src/operations/onboarding-service.js";

// Export del 1 al 2-dic. Datos de clientes ficticios.
const PITCH = { ultima_respuesta_agente: "El Plan 1 cuesta $1,100 MXN mensuales… ¿Quieres que iniciemos tu trámite?", sales_cycle: { recommended_plan: "plan_1", pitched_plans: ["plan_1"] } };
const CALL = "¿Prefieres que un asesor te llame unos minutos y te explique el Plan 1 con calma? Dime sí y a qué hora te queda bien, y te marcamos a este número.";

test("#11787: 'me pueden regalar una llamada por WhatsApp' es pedir llamada", () => {
  for (const t of ["Hola buen día Me pueden regalar una llamada por Whatsapp por favor 🙏", "Me regalas una llamada"]) assert.equal(callRequest(t), true, t);
});

test("#12565: 'Por hoy no tengo IMSS' a la oferta de llamada no es aceptarla", () => {
  assert.equal(acceptsCallOffer("Por hoy no tengo imss", CALL), null);
  assert.ok(acceptsCallOffer("Hoy en la tarde", CALL));
});

test("#12599 #12615 #12630: despedidas con 'por su tiempo y respuesta', 'esperaré', 'yo me comunico'", () => {
  assert.equal(detectClosing("Ok te agradezco muchas gracias por tu tiempo y respuesta", { lastReply: "Nuestra operación está en la Ciudad de México…" }), true);
  for (const t of ["Por el momento esperare pero muchas gracias por su tiempo .", "Por el momento muchas gracias estare al pendiente y yo comunico."]) assert.equal(detectDeferral(t), "later", t);
});

test("#12629 #12635 #12637: 'no quiero estar asegurado', 'no quiero pagar…', 'no necesito cotizar' son rechazo", () => {
  for (const t of ["No quiero estar asegurado", "No quiero pagar y al final recibir una pension muy baja", "Hoo bueno yo no nesecito cotizar ya estoy muy mayor y lo ke me pagan es muy poco para seguir pagando seguro"]) {
    assert.equal(deferralDecision(PITCH, t)?.deferral, "declined", t);
  }
  assert.notEqual(deferralDecision(PITCH, "¿No quiero pagar de más, el Plan 1 incluye todo?")?.deferral, "declined");
});

test("#12589: con trámite aceptado, 'ya me dieron de alta' es que ya no lo necesita", () => {
  assert.equal(declinesOnboarding("Ya me dieron de alta gracias"), true);
  assert.equal(declinesOnboarding("Ya me dieron mi NSS"), false);
});

test("#12603 #12605 #12610 #12631: quien sigue trabajando recibe 'mientras trabajes…', no '¿hace cuánto dejaste de cotizar?'", () => {
  for (const t of ["Pero todavía estoy trabajando quiero saber cuántas semanas cotizadas tengo", "Pero aún cotizo", "Sigo cotizando desde ke empecé a trabajar", "Yo estoy cotizando en el imss actualmente"]) {
    assert.equal(detectDirectRequest(t)?.answerKey, "employed", t);
  }
  assert.notEqual(detectDirectRequest("Ya no estoy cotizando desde hace un año")?.answerKey, "employed");
});

test("#12354 #12647: preguntas de pensión ('la información de mi forma de pensión', 'qué pasa si dejo de trabajar antes de mi pensión')", () => {
  assert.equal(detectDirectRequest("Por favor me puedes ayudar con la información de mi Forma de pensión")?.answerKey, "pension_general");
  const o = orchestrateConversation("¡Hola! Quiero más información\nPor favor quiero que me diga que pasa si dejo de trabajar dos meses antes de mi pensión", {});
  assert.equal(o.directRequest?.answerKey, "pension_general");
});

test("#12637: '¿le puedo mandar un mensaje grabado?' → sí, nota de voz", () => {
  for (const t of ["Mire le puedo mandar msj grabado", "¿Puedo mandarte un audio?"]) {
    const o = orchestrateConversation(t, {});
    assert.equal(o.directRequest?.answerKey, "voice_note_ok", t);
    assert.match(o.directAnswer, /nota de voz/);
  }
});
