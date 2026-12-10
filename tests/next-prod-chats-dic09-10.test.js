import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { fixCommonTypos } from "../src/semantic/typos.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { saysStart, commitmentDecision } from "../src/sales/commitment-flow.js";
import { undotted } from "../src/core/conversation-processor.js";

// Export del 9 al 10-dic. Frases reales de clientes (sin datos personales).
const key = text => detectDirectRequest(fixCommonTypos(undotted(text)), {})?.answerKey;

test("pide salario diario de 800 o 1000 → salario más alto, lo ve un asesor (#13018)", () => {
  assert.equal(key("Pues yo lo que busco es seguir cotizando las semanas, también aportar a la Afore y Infonavit. Eso es lo que requiere un sueldo diario, pues más que no sea de los 480, mínimo que sea de 800 o 1000 pesos."), "higher_salary");
  assert.match(directAnswerText({ answerKey: "higher_salary" }), /asesor/);
});

test("'mod. 40' es Modalidad 40 (#13038)", () => {
  assert.equal(key("Pues ya tengo 64, 650 semanas cotizadas acabo inscribirme en mod. 40 con el mínimo ¿Que puedo hacer para mejorar mi pensión?"), "modality_40");
});

test("'no me aparece… en el sistema' → semanas que no aparecen (#13061)", () => {
  assert.equal(key("¡Hola! Quiero más informaciónbuenas tardes si no me aparece k tengo semanas cotizadas como puedo saberlo cómo trabaje en el Cereso pero no me aparece en el sistema"), "missing_weeks");
});

test("pensión por discapacidad → la revisa una persona (#13077)", () => {
  assert.equal(specializedAdviceHandoff("Quiero tramitar mi afore y mi pensión del seguro social por discapacidad tengo 58 años y se que con discapacidad puedo hacerlo")?.kind, "specialized_disability_pension");
});

test("'salí de trabajo / dejé el trabajo y no tengo IMSS' no es 'trabajo y mi patrón no me da IMSS' (#13084, #13078)", () => {
  for (const t of ["Sali de trabajo hace 4 meses y no no tengo imss", "me registre en el imss para cotizar un año y este activa pero degevel trabajo y ahora pues ya no tengo seguro"]) assert.notEqual(key(t), "working_no_imss", t);
  assert.equal(key("Estoy trabajando pero no tengo seguro"), "working_no_imss");
});

test("'estoy de acuerdo a pagar el paquete uno / a que se inicie' acepta iniciar (#13046)", () => {
  const memory = { sales_cycle: { recommended_plan: "plan_1" }, ultima_respuesta_agente: "¿Quieres que te explique cómo funciona?" };
  for (const t of [
    "Pues estoy de acuerdo a pagar lo que es el paquete uno, el mil ciento y tanto. Y ya, este, pues ese que dice usted del NSS, no sé qué papel sea",
    "Sí, estoy de acuerdo. Estoy de acuerdo a que se inicie para que ya tome proceso. Entonces ya, si se puede para el rato, mañana ya le mando yo la copia",
  ]) {
    assert.equal(saysStart(t), true, t);
    assert.match(commitmentDecision(memory, t)?.reply || "", /Confirmo que deseas iniciar el trámite con Plan 1/);
  }
  for (const t of ["no estoy de acuerdo en pagar eso", "yo no estoy de acuerdo con pagar"]) assert.equal(saysStart(t), false, t);
});

test("palabras separadas por puntos ('Lo. Q. Pasa. Q. Ya. Estoy. Pensionado') se entienden (#13009)", () => {
  assert.equal(undotted("Lo.  Q.  Pasa.  Q.   Ya.  Estoy.  Pensionado"), "Lo Q Pasa Q Ya Estoy Pensionado");
  assert.equal(key("Lo.  Q.  Pasa.  Q.   Ya.  Estoy.  Pensionado"), "already_pensioned");
  assert.equal(undotted("Hola, quiero información. Gracias."), "Hola, quiero información. Gracias.");
});

test("recuperar semanas del retiro por desempleo: devolviendo lo recibido, en el IMSS (regla del equipo, #13012)", () => {
  const d = detectDirectRequest(fixCommonTypos("una pregunta..yo tenia mas semanas .pero pedí apoyo por desempleo y bajaron ...como puedo hacer para recuperar las?"), {});
  assert.equal(d?.answerKey, "unemployment_withdrawal");
  const reply = directAnswerText(d);
  assert.match(reply, /devuelves la cantidad completa que recibiste/);
  assert.match(reply, /directamente en el IMSS/);
});
