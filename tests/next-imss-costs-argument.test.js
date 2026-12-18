import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { FACT_LOCKED_TYPES } from "../src/core/deterministic-decision-policy.js";
import { priceObjectionDecision } from "../src/sales/progressive-disclosure.js";
import { MARTCOM_KNOWLEDGE } from "../src/knowledge/martcom.js";
import { IMSS_UNINSURED_COSTS } from "../src/knowledge/imss-costs.js";

// 9-dic: argumento de venta con los costos que el IMSS cobra a quien no está afiliado (Acuerdo del Consejo Técnico
// publicado en el DOF el 8-dic-2026, vigentes desde el 1-ene-2027).

test("cifras oficiales 2027", () => {
  assert.deepEqual(
    { mf: IMSS_UNINSURED_COSTS.family_medicine, dental: IMSS_UNINSURED_COSTS.dental, esp2: IMSS_UNINSURED_COSTS.specialty_2nd, esp3: IMSS_UNINSURED_COSTS.specialty_3rd },
    { mf: 1441, dental: 1107, esp2: 1955, esp3: 3044 });
});

test("'¿cuánto cuesta atenderme en el IMSS sin seguro?' → costos 2027 y urgencias", () => {
  for (const t of [
    "¿Cuánto cuesta una consulta en el IMSS si no tengo seguro?",
    "si no estoy afiliado cuanto me cobran en el seguro social",
    "Y si tengo una emergencia y no tengo seguro me atienden?",
    "cuanto cobra el imss sin estar asegurado",
  ]) assert.equal(detectDirectRequest(t, {})?.answerKey, "imss_uninsured_cost", t);
  assert.ok(FACT_LOCKED_TYPES.has("imss_uninsured_cost"));
  const reply = directAnswerText({ answerKey: "imss_uninsured_cost" });
  assert.match(reply, /\$1,441/);
  assert.match(reply, /\$1,107/);
  assert.match(reply, /\$1,955/);
  assert.match(reply, /\$3,044/);
  assert.match(reply, /1 de enero de 2027/);
  assert.match(reply, /urgencias/);
  assert.match(reply, /\$1,100/);
  // No es cualquier pregunta de precio ni quien no tiene IMSS y quiere afiliarse.
  for (const t of ["¿Cuánto cuesta el plan 1?", "No tengo IMSS y quiero afiliarme, ¿cuánto cuesta?", "no tengo seguro cuanto cuesta con ustedes", "Quiero saber cómo acceder al servicio médico."]) assert.notEqual(detectDirectRequest(t, {})?.answerKey, "imss_uninsured_cost", t);
});

test("objeción de precio: compara con lo que cobra el IMSS por una sola consulta sin afiliación", () => {
  const d = priceObjectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, "está muy caro");
  assert.match(d.reply, /\$1,441 por una sola consulta de medicina familiar/);
  assert.match(d.reply, /no manejamos descuentos/);
});

test("la IA también conoce el dato (sin inventar otros)", () => {
  assert.match(MARTCOM_KNOWLEDGE, /COSTOS DEL IMSS SIN AFILIACIÓN/);
  assert.match(MARTCOM_KNOWLEDGE, /\$1,441/);
});
