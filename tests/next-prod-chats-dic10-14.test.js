import test from "node:test";
import assert from "node:assert/strict";
import { confirmsStart } from "../src/sales/start-confirmation.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";

// Export del 10 al 14-dic. Frases reales de clientes (sin datos personales).

test("'Así es correcto.' a '¿Deseas que iniciemos tu trámite?' acepta (#12774: lo contestó cinco veces)", () => {
  const memory = { ultima_respuesta_agente: "Para tu caso, el Plan 2 tiene un costo de $1,500 MXN mensuales. ¿Deseas que iniciemos tu trámite?" };
  for (const t of ["Así es correcto.", "Correcto.", "Exacto", "Así es"]) assert.equal(confirmsStart(t, memory), true, t);
  for (const t of ["no es correcto", "eso es todo?"]) assert.equal(confirmsStart(t, memory), false, t);
  assert.equal(confirmsStart("Así es correcto.", { ultima_respuesta_agente: "¿Quieres que te explique cómo funciona?" }), false);
});

test("'le comento, durante el tiempo que trabajé…' explica su caso; no pospone (#12827)", () => {
  assert.equal(detectDeferral("Si me parece bien,le comentó,durante el tiempo que trabaje me pusieron en el IMSS un año que no correspondía a mi edad por eso me corrigieron mi acta en este año trabaje unos meses en el año 1994 le hago la aclaración"), null);
  for (const t of ["le comento a mi esposo y le aviso", "lo platico con ella y te digo", "les comento a mis hijos"]) assert.equal(detectDeferral(t), "later", t);
});

test("¿qué pasa si no pago una mensualidad? → prórroga con anticipo de $200, riesgo de baja, pago antes de la 1 p. m. (regla confirmada 14-dic, #13024)", async () => {
  const { detectDirectRequest, directAnswerText } = await import("../src/orchestrator/conversation-orchestrator.js");
  const { FACT_LOCKED_TYPES } = await import("../src/core/deterministic-decision-policy.js");
  for (const t of [
    "La duda sería si no tengo para pagar alguna mensualidad que se me fije ...que pasaría..??",
    "¿Qué pasa si me atraso en un pago?",
    "y si un mes no puedo pagar?",
    "si no pago a tiempo me dan de baja?",
  ]) assert.equal(detectDirectRequest(t, {})?.answerKey, "missed_payment", t);
  assert.ok(FACT_LOCKED_TYPES.has("missed_payment"));
  const reply = directAnswerText({ answerKey: "missed_payment" });
  assert.match(reply, /prórroga/);
  assert.match(reply, /anticipo de \$200/);
  assert.match(reply, /riesgo de baja/);
  assert.match(reply, /1:00 p\. m\./);
  for (const t of ["¿Cuánto cuesta?", "¿Cuándo pago?", "¿Dónde pago?"]) assert.notEqual(detectDirectRequest(t, {})?.answerKey, "missed_payment", t);
});

test("plantilla de seguimiento de 24 h y día 2: seguimiento3 (14-dic)", async () => {
  const { config } = await import("../src/config.js").catch(() => ({}));
  const { TEMPLATE_TEXTS } = await import("../src/chatwoot/whatsapp-templates.js");
  const { REACTIVATION_STEPS } = await import("../src/sales/reactivation.js");
  assert.match(TEMPLATE_TEXTS.followUp24h, /aún te interesa continuar con tu afiliación/);
  assert.equal(REACTIVATION_STEPS[0].template, "seguimiento3");
  if (config && !process.env.TEMPLATE_FOLLOWUP_24H) assert.equal(config.operations?.whatsappTemplates?.followUp24h ?? config.whatsappTemplates?.followUp24h ?? "seguimiento3", "seguimiento3");
});

test("tras seguimiento3 ('¿aún te interesa continuar?') un 'Sí' es interés; tras un seguimiento4 viejo sigue siendo duda", async () => {
  const { reactivationReplyDecision } = await import("../src/sales/reactivation.js");
  const { templateByName } = await import("../src/chatwoot/template-catalog.js");
  const base = { sales_cycle: { recommended_plan: "plan_1" } };
  const s3 = reactivationReplyDecision({ ...base, ultima_respuesta_agente: templateByName("seguimiento3").text }, "Sí");
  assert.match(s3.reply, /^¡Qué gusto!.*Plan 1 cuesta \$1,100.*¿Quieres que iniciemos tu trámite\?$/);
  const s4 = reactivationReplyDecision({ ...base, ultima_respuesta_agente: templateByName("seguimiento4").text }, "Sí");
  assert.match(s4.reply, /cuéntame cuál es tu duda/);
});
