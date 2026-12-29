import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { FACT_LOCKED_TYPES } from "../src/core/deterministic-decision-policy.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { parseCaseData } from "../src/sales/case-diagnosis.js";

// Export del 16 al 17-dic. Frases reales de clientes (sin datos personales).

test("'El 2001empece y dejé de cotizar el 2026' empezó en 2001, no en 2026 (#13252)", () => {
  const d = parseCaseData("El 2001empece y dejé de cotizar el 2026");
  assert.equal(d.startYear, 2001);
  assert.equal(d.ley, 97);
  assert.equal(parseCaseData("Creo q empecé a cotizar en 1999y deje de cotizar en junio 2026").startYear, 1999);
  assert.equal(parseCaseData("Empecé 1994 trabajé como 5 años y tengo como 25 sin cotizar").startYear, 1994, "regla del 8-dic");
});

test("pregunta pasos, tiempo y costo juntos → cómo funciona el proceso con precios, no solo el precio repetido (#13248)", () => {
  for (const t of ["No. Primero quiero saber todos los pasos, costo y tiempo?", "No, tengo un NSS Me gustaría saber requisitos, proceso y costo?", "cuál es el proceso y cuánto cuesta"]) assert.equal(detectDirectRequest(t, {})?.answerKey, "process_and_price", t);
  assert.ok(FACT_LOCKED_TYPES.has("process_and_price"));
  const r = directAnswerText({ answerKey: "process_and_price" });
  for (const dato of [/CURP, NSS e INE/, /48 horas hábiles/, /vigencia/, /\$1,100/, /\$1,500/, /\$480/, /no pagas nada hasta/]) assert.match(r, dato);
  assert.equal(detectDirectRequest("¿Cuánto cuesta?", {})?.answerKey, "price", "solo precio sigue igual");
});

test("'Nosekuantas semanas tengo' → cómo consultar sus semanas, no el plan (#13260)", () => {
  assert.equal(detectDirectRequest("Nosekuantas semanas tengo", {})?.answerKey, "check_weeks");
  assert.ok(["check_weeks", "weeks_review"].includes(detectDirectRequest("no sé cuántas semanas tengo", {})?.answerKey), "diagnóstico o cómo consultarlas, nunca el plan");
});

test("no ha podido pensionarse o el IMSS no le reconoce semanas → caso especializado a Captura (#13266, #13255)", () => {
  assert.equal(specializedAdviceHandoff("Mi problema es que traigo extrabiados lós papeles y no e podido pensionarme que puedo hacer", {})?.kind, "specialized_pension");
  assert.equal(specializedAdviceHandoff("Soy ley 73 pase 20 años sin cotizar actualmente me di de halta en la mid.10 con el fin de conseguir mi pensión tengo 69 años el imss me de 195 semanas de los periodos del 77 al 81 aproximadamente y se niegan a reconoceme esas semanasya ne serraron toda posibilidad de reconocerme esos períodos trabajados", {})?.kind, "specialized_pension");
  assert.equal(specializedAdviceHandoff("quiero pensionarme, ¿me ayudan?", {}), null);
});

test("'estoy desempleado y no puedo hacer pagos' y '¿de dónde lo saco si no tengo trabajo?' son falta de dinero (#13243, #13271)", () => {
  for (const t of [
    "Una disculpa sali, el problema es que estoy desempleado y no puedo hacer pagos en este momento, solo queria saber como funciona.",
    "No puedo porque te voy a quedar mal con el pago de donde lo saco si no tengo trabajo",
  ]) assert.equal(detectDeferral(t), "no_money", t);
  assert.notEqual(detectDeferral("¿cómo puedo hacer los pagos?"), "no_money");
});
