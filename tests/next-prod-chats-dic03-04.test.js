import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { confirmsInfonavitCredit } from "../src/sales/infonavit-credit.js";
import { deriveCommercialNeed } from "../src/sales/need-before-recommendation.js";
import { callRequest } from "../src/core/human-request.js";
import { declinesOnboarding, buildOnboardingDecision } from "../src/operations/onboarding-service.js";
import { featureRejectionDecision } from "../src/sales/feature-rejection.js";
import { undotted } from "../src/core/conversation-processor.js";
import { fixCommonTypos } from "../src/semantic/typos.js";

// Export del 3 al 4-dic. Datos de clientes ficticios.
const docsMemory = { sales_cycle: { authorized: true }, ultima_respuesta_agente: "Para continuar con tu expediente, compárteme por favor la CURP del titular.", operations: { sale_id: "MART-1", documents_complete: false, documents_missing: ["curp", "nss"], onboarding_next: "curp" } };

test("#12813: un relato largo con 'estoy en espera de un documento' no es que posponga el trámite", () => {
  const t = "Dejé de trabajar en junio no he podido arreglar mi pensión pues me aparecen semanas a partir del 98 y empecé desde el 80, en Infonavit sí me aparecen, estoy en espera de un documento que envié a la Secretaría pues en el seguro no encontraron nada";
  assert.equal(detectDeferral(t), null);
  assert.equal(detectDeferral("Estoy en espera de hablar con mi esposo"), "later");
});

test("#12793: 'no alcanzo a cubrir esa cantidad mensualmente' es falta de dinero (no despedida)", () => {
  for (const t of ["Lo que pasa que no alcanzo a cubrir esa cantidad mensualmente", "No me alcanza para pagar eso"]) assert.equal(detectDeferral(t), "no_money", t);
});

test("#12589: 'No gracias' cuando Mia pide la CURP del expediente cancela el trámite", () => {
  for (const t of ["No gracias", "No, gracias.", "No me interesa gracias"]) assert.equal(declinesOnboarding(t), true, t);
  assert.equal(declinesOnboarding("No tengo la CURP a la mano, gracias"), false);
});

test("#12679: 'les mandamos la documentación en el transcurso del día' no recibe otra vez 'compárteme la CURP'", () => {
  const d = buildOnboardingDecision(docsMemory, "Ok Gracias Mia les mandamos la documentación en el transcurso del día .");
  assert.doesNotMatch(d?.reply || "", /compárteme/i);
});

test("#12715: '¿puedo sacar el fondo de Infonavit?' se contesta (no se recomienda el Plan 2)", () => {
  for (const t of ["Me interesa saber si puede sacar el fondo de infonavit", "quiero retirar mi ahorro del infonavit"]) {
    assert.equal(detectDirectRequest(t)?.answerKey, "infonavit_withdrawal", t);
  }
  assert.match(directAnswerText({ answerKey: "infonavit_withdrawal" }), /no hacemos retiros/i);
});

test("#12740: 'no puedo descargar mis semanas cotizadas' recibe cómo consultarlas", () => {
  for (const t of ["No puedo descargar mis semanas cotizadas", "no me deja consultar mis semanas"]) assert.equal(detectDirectRequest(t)?.answerKey, "check_weeks", t);
});

test("#12745: 'Estoy trabajando asta el momento' es que ya cotiza (no se le ofrece el plan)", () => {
  assert.equal(detectDirectRequest("Estoy trabajando asta el momento")?.answerKey, "employed");
});

test("#12737: '.cuado.niegatiba.la.pesion…que.asemo.para.pesionar' es pregunta de pensión", () => {
  const text = fixCommonTypos(undotted(".cuado.niegatiba.la.pesion...en.ese.caso .que.asemo.para.pesionar"));
  assert.doesNotMatch(text, /\.(?=\p{L})/u);
  assert.ok(detectDirectRequest(text)?.answerKey, text);
  assert.equal(fixCommonTypos("Reactivar mis servicios para pensinarme"), "Reactivar mis servicios para pensionarme");
});

test("#12771: 'quiero que me hablen con claridad' no es pedir llamada", () => {
  assert.equal(callRequest("Cuánto me va a costar iniciar el trámite quiero que me hablen con claridad"), false);
  assert.equal(callRequest("Quiero que me hablen por teléfono"), true);
});

test("#12754: 'reactivar mis servicios para pensinarme' es por su pensión", () => {
  assert.equal(deriveCommercialNeed("Reactivar mis servicios para pensinarme").retirement, true);
});

test("#12792: 'si está activo' cuando Mia habló del crédito INFONAVIT es crédito activo", () => {
  const last = "Si tienes un crédito INFONAVIT activo, el Plan 2 no aplica en tu caso. Podrías utilizar el Plan 1…";
  assert.equal(confirmsInfonavitCredit("si esta activo, y sin relacion laboral es menos que con relacion laboral.", last), true);
  assert.equal(confirmsInfonavitCredit("Si", "¿Quieres que te explique el Plan 2?"), false);
  assert.equal(confirmsInfonavitCredit("no, ya lo terminé de pagar", last), false);
});

test("#12760: 'No me interesa el servicio médico' (busca su pensión) no es despedida", () => {
  const d = featureRejectionDecision({ sales_cycle: { recommended_plan: "plan_1" } }, fixCommonTypos("No me interesa el servicjo medico"));
  assert.match(d?.reply || "", /semanas/);
  assert.doesNotMatch(d?.reply || "", /gracias por tu tiempo/i);
});

test("4-dic: la prueba de la apertura con precio se apaga (gana la apertura normal) y no vuelve a arrancar", async () => {
  const { ExperimentStore } = await import("../src/knowledge/experiments.js");
  const { OPENING_PRICE_B } = await import("../src/sales/progressive-disclosure.js");
  const exp = new ExperimentStore(null);
  exp.seed({ slot: "progressive_opening", name: "Apertura con precio", bText: OPENING_PRICE_B });
  assert.ok(exp.active("progressive_opening"));
  exp.retire({ slot: "progressive_opening", bText: OPENING_PRICE_B, by: { username: "mia", name: "Mia (automática)" } });
  assert.equal(exp.active("progressive_opening"), null);
  assert.equal(exp.state.items.find(i => i.slot === "progressive_opening").winner, "A");
  exp.seed({ slot: "progressive_opening", name: "Apertura con precio", bText: OPENING_PRICE_B });
  assert.equal(exp.active("progressive_opening"), null);
});
