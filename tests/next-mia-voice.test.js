import test from "node:test";
import assert from "node:assert/strict";
import { contextualPlanExplanation, compactPlanRecommendation, priceObjectionDecision, GENERIC_OPENING_TEXT } from "../src/sales/progressive-disclosure.js";
import { analyzeNextSale } from "../src/sales/next-sales-engine.js";
import { followUpMessage } from "../src/core/follow-up.js";
import { ExperimentStore, CLOSE_DEFAULT, CLOSE_CURP_B, OPENING_VOICE_B, PRICE_VOICE_B, FOLLOWUP_VOICE_B } from "../src/knowledge/experiments.js";
import { MARTCOM_KNOWLEDGE } from "../src/knowledge/martcom.js";

// 16-dic: guía de voz de Mia aprobada por el equipo (cercana, "te aparto tu lugar", sin presión, de tú, sin emojis).
// Cambio directo: recomendación, explicación del plan y 1er seguimiento. Prueba A/B: presentación, precio y 2º seguimiento.

const EMOJI = /\p{Extended_Pictographic}/u;
const P1 = { sales_cycle: { recommended_plan: "plan_1" }, ultima_respuesta_agente: "¿Te cuento cómo funciona?" };

test("explicación del plan con la voz nueva, mismos datos, cierre '¿Te aparto tu lugar y empezamos?'", () => {
  const p1 = contextualPlanExplanation(P1, "sí")?.reply;
  assert.match(p1, /^Te explico rápido: el Plan 1 incluye servicio médico del IMSS/);
  for (const dato of [/\$480 MXN/, /\$1,100 MXN al mes/, /CURP, NSS e INE/, /48 horas hábiles/, /no pagas nada hasta que compruebes que tu alta ya está vigente/]) assert.match(p1, dato);
  assert.ok(p1.endsWith("¿Te aparto tu lugar y empezamos?"));
  const p2 = contextualPlanExplanation({ ...P1, sales_cycle: { recommended_plan: "plan_2" } }, "sí")?.reply;
  assert.match(p2, /^Te explico rápido: el Plan 2 cuesta \$1,500 MXN al mes/);
  for (const dato of [/\$480 MXN/, /5\.5%/, /10%/, /INFONAVIT/, /Constancia de Situación Fiscal/, /48 horas hábiles/, /no pagas nada hasta que compruebes que tu alta ya está vigente/]) assert.match(p2, dato);
  assert.ok(p2.endsWith("¿Te aparto tu lugar y empezamos?"));
});

test("'Sí' a '¿Te aparto tu lugar y empezamos?' acepta iniciar; 'lo pienso' no", () => {
  const memory = { sales_cycle: { recommended_plan: "plan_1", explained_plans: ["plan_1"] }, ultima_respuesta_agente: contextualPlanExplanation(P1, "sí").reply };
  for (const t of ["Sí", "si claro", "Va", "Ok"]) assert.equal(analyzeNextSale(t, memory).authorized, true, t);
  assert.equal(analyzeNextSale("lo pienso", memory).authorized, false);
});

test("recomendación del plan con la voz nueva; 'sí' a '¿Te cuento cómo funciona?' explica el plan", () => {
  const service = compactPlanRecommendation({ sales_cycle: { recommended_plan: "plan_1" }, commercial_need: { service_medical: true } }, "servicio médico")?.reply;
  assert.equal(service, "¡Perfecto! Para lo que buscas, el Plan 1 es justo para ti: servicio médico del IMSS y sigues sumando semanas cotizadas, por $1,100 MXN al mes. También puedes registrar beneficiarios conforme a las reglas del IMSS. ¿Te cuento cómo funciona?");
  const weeks = compactPlanRecommendation({ sales_cycle: { recommended_plan: "plan_1" }, commercial_need: { weeks: true } }, "seguir cotizando")?.reply;
  assert.match(weeks, /^¡Perfecto! Para seguir sumando semanas, el Plan 1 es justo para ti/);
  assert.match(weeks, /\$1,100 MXN al mes/);
  const plan2 = compactPlanRecommendation({ sales_cycle: { recommended_plan: "plan_2" }, commercial_need: { afore_infonavit: true } }, "quiero afore e infonavit")?.reply;
  assert.match(plan2, /^¡Perfecto! Si también te interesa AFORE e INFONAVIT, el Plan 2 es el indicado/);
  assert.match(plan2, /\$1,500 MXN al mes/);
  const explained = contextualPlanExplanation({ sales_cycle: { recommended_plan: "plan_1" }, ultima_respuesta_agente: service }, "Sí, por favor");
  assert.match(explained?.reply || "", /^Te explico rápido/);
});

test("1er seguimiento con la voz nueva; la prueba A/B de ese seguimiento lo sigue reconociendo", () => {
  const text = followUpMessage({ sales_cycle: { recommended_plan: "plan_1", pitched_plans: ["plan_1"] }, ultima_respuesta_agente: "¿Te cuento cómo funciona?" }, 0);
  assert.equal(text, "¿Te quedó alguna duda sobre el Plan 1? Aquí estoy para resolverla, sin prisa.");
  const exp = new ExperimentStore(null);
  exp.create({ slot: "followup:plan:0", name: "x", bText: "¿Te quedó alguna duda sobre {plan}? Recuerda que para iniciar no pagas nada hasta que tu alta esté vigente." });
  assert.ok(exp.apply("followup:plan:0", 7, text), "el texto nuevo entra a la prueba");
  assert.ok(exp.apply("followup:plan:0", 7, "¿Te quedó alguna duda sobre el Plan 2? Con gusto te la resuelvo."), "el texto anterior también");
});

test("pruebas A/B nuevas: presentación, precio y 2º seguimiento (datos completos para Plan 1 y Plan 2)", () => {
  const exp = new ExperimentStore(null);
  const ids = { opening: exp.seed({ slot: "progressive_opening", name: "Voz", bText: OPENING_VOICE_B }), price: exp.seed({ slot: "price_objection", name: "Voz", bText: PRICE_VOICE_B }), follow: exp.seed({ slot: "followup:plan:1", name: "Voz", bText: FOLLOWUP_VOICE_B }) };
  for (const k of Object.keys(ids)) assert.ok(ids[k], k);
  const conv = slot => { for (let i = 1; i < 200; i++) if (exp.apply(slot, i, slot === "progressive_opening" ? `¡Hola! Soy Mia de MARTCOM. ${GENERIC_OPENING_TEXT}` : slot === "price_objection" ? priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "está caro").reply : "Hola de nuevo. ¿Te gustaría que iniciemos tu trámite con el Plan 1? Si tienes alguna duda, con gusto te la resuelvo.")?.variant === "B") return i; };
  const opening = exp.apply("progressive_opening", conv("progressive_opening"), `¡Hola! Soy Mia de MARTCOM. ${GENERIC_OPENING_TEXT}`).text;
  assert.equal(opening, "¡Hola! Soy Mia de MARTCOM. Qué gusto que nos escribas. Te ayudo a tener servicio médico del IMSS y a seguir sumando semanas cotizadas, y para iniciar no pagas nada hasta que tu alta esté vigente. Para orientarte mejor, ¿actualmente cuentas con IMSS?");
  const id = conv("price_objection");
  const price1 = exp.apply("price_objection", id, priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "está caro").reply).text;
  assert.match(price1, /^Te entiendo, es una decisión importante\. El Plan 1 cuesta \$1,100 MXN mensuales; es precio fijo y no manejamos descuentos\./);
  for (const dato of [/\$1,441/, /\$1,955/, /1 de enero de 2027/, /5 años/, /más de 5,000 clientes/, /Si prefieres pensarlo con calma/]) assert.match(price1, dato);
  const price2 = exp.apply("price_objection", id, priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_2" } }, "está caro").reply).text;
  assert.match(price2, /El Plan 2 cuesta \$1,500 MXN mensuales/);
  const follow = exp.apply("followup:plan:1", conv("followup:plan:1"), "Hola de nuevo. ¿Te gustaría que iniciemos tu trámite con el Plan 2? Si tienes alguna duda, con gusto te la resuelvo.").text;
  assert.equal(follow, "Hola de nuevo. Tengo tu lugar listo para iniciar con el Plan 2, y recuerda que no pagas nada hasta que tu alta esté vigente. ¿Arrancamos? Si prefieres pensarlo con calma, también está bien.");
  // "Sí" al 2º seguimiento B acepta iniciar.
  assert.equal(analyzeNextSale("Sí", { sales_cycle: { recommended_plan: "plan_2", explained_plans: ["plan_2"] }, ultima_respuesta_agente: follow }).authorized, true);
});

test("la prueba del cierre (pedir la CURP) sigue aplicando a la explicación con el cierre nuevo", () => {
  const exp = new ExperimentStore(null);
  exp.create({ slot: "contextual_plan_explanation", name: "x", bText: CLOSE_CURP_B });
  const reply = contextualPlanExplanation(P1, "sí").reply;
  const results = Array.from({ length: 40 }, (_, i) => exp.apply("contextual_plan_explanation", i + 1, reply));
  assert.ok(results.every(Boolean));
  assert.ok(results.some(r => r.variant === "B" && r.text.endsWith(CLOSE_CURP_B) && !r.text.includes("¿Te aparto tu lugar y empezamos?")));
  assert.ok(exp.apply("contextual_plan_explanation", 1, `Otra respuesta. ${CLOSE_DEFAULT}`), "el cierre anterior también");
});

test("la IA recibe la guía de voz; ningún texto nuevo lleva emojis", () => {
  assert.match(MARTCOM_KNOWLEDGE, /VOZ DE MIA/);
  for (const frase of [/te aparto tu lugar/i, /si prefieres pensarlo con calma/i, /de tú/i, /sin emojis/i, /máximo 1 vez por conversación/i]) assert.match(MARTCOM_KNOWLEDGE, frase);
  for (const t of [OPENING_VOICE_B, PRICE_VOICE_B, FOLLOWUP_VOICE_B, contextualPlanExplanation(P1, "sí").reply]) assert.doesNotMatch(t, EMOJI, t);
});

test("con la prueba del cierre activa, la versión A conserva '¿Te aparto tu lugar y empezamos?'", () => {
  const exp = new ExperimentStore(null);
  exp.create({ slot: "contextual_plan_explanation", name: "x", bText: CLOSE_CURP_B });
  const reply = contextualPlanExplanation(P1, "sí").reply;
  const a = Array.from({ length: 40 }, (_, i) => exp.apply("contextual_plan_explanation", i + 1, reply)).find(r => r.variant === "A");
  assert.equal(a.text, reply);
});
