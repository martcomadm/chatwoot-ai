import test from "node:test";
import assert from "node:assert/strict";
import { detectDirectRequest, directAnswerText } from "../src/orchestrator/conversation-orchestrator.js";
import { specializedAdviceHandoff } from "../src/core/specialized-advice-handoff.js";
import { detectDeferral } from "../src/sales/customer-deferral.js";
import { detectAuthorization, analyzeNextSale } from "../src/sales/next-sales-engine.js";

// Export del 15 al 16-dic. Frases reales de clientes (sin datos personales).

test("quiere saber cuántas semanas tiene → cómo consultar su Constancia de Semanas Cotizadas, no el plan (#13208, #13192, #13202)", () => {
  for (const t of [
    "Para checar la semana cotizada como le ago",
    "Si qui dieta saber cuantas yengo",
    "Quiro aber cuantas semanas tego",
    "No lo quiero saber cuantas tengo asta el día de hoy tengo pagado como  dos años y nunca e dejado de cotizar",
  ]) assert.equal(detectDirectRequest(t, {})?.answerKey, "check_weeks", t);
  // Sigue cotizando y pregunta cuántas tiene: respuesta de "sigue trabajando" (#12603) con cómo consultarlas.
  const employed = detectDirectRequest("No yo sigo cotizando  pero quiero saber asta hoy cuántas tengo", {});
  assert.equal(employed?.answerKey, "employed");
  assert.match(directAnswerText(employed), /^Puedes consultar cuántas semanas tienes en la app IMSS Digital.*Constancia de Semanas Cotizadas.*mientras trabajes/s);
  assert.doesNotMatch(directAnswerText(detectDirectRequest("Pero aún cotizo", {})), /IMSS Digital/);
  for (const t of ["¿cuántas semanas necesito para pensionarme?", "cuantas semanas se suman al mes?"]) assert.notEqual(detectDirectRequest(t, {})?.answerKey, "check_weeks", t);
});

test("le marca error al sacar su constancia de semanas → pasa a Captura (#13220)", () => {
  const memory = { ultima_respuesta_agente: 'Puedes consultarlo tú mismo en la app IMSS Digital o en la página del IMSS, en la opción "Constancia de Semanas Cotizadas"; solo necesitas tu CURP, tu NSS y un correo electrónico.' };
  assert.equal(specializedAdviceHandoff("Tengo un error no se donde tengo el error disculpe", memory)?.kind, "specialized_nss_unification");
  assert.equal(specializedAdviceHandoff("Tengo un error no se donde tengo el error disculpe", {}), null, "sin ese contexto no");
});

test("'tengo varios seguros' (varios NSS) → unificación de NSS (#13191)", () => {
  assert.equal(specializedAdviceHandoff("Buenos días es que a mí yo tengo varios seguros si no me salen todas mis hermanos acotizadas")?.kind, "specialized_nss_unification");
});

test("'más adelante tuve IMSS' cuenta su historia, no pospone (#13227)", () => {
  assert.equal(detectDeferral("Quiero saber cuándo empecé a cotizar en el IMSS en 1992 trabajé en el ingenio dos patrias pero me perdieron la hoja rosa más adelante tuve IMSS entonces quiero saber si alcanzo la ley 97 por qué ya perdí un ojo ahora no trabajo y cuántas semanas tengo cotizadas por favor"), null);
  for (const t of ["más adelante le escribo", "lo veo más adelante", "Deme la oportunidad ya está x terminar el año", "dame chance de pensarlo"]) assert.equal(detectDeferral(t), "later", t);
});

test("repetir 'Dejé de cotizar y quiero continuar.' no es aceptar iniciar (#13201)", () => {
  assert.equal(detectAuthorization("Dejé de cotizar y quiero continuar."), false);
  const memory = { sales_cycle: { recommended_plan: "plan_1" }, ultima_respuesta_agente: "¿Te quedó alguna duda sobre el Plan 1? Con gusto te la resuelvo." };
  assert.equal(analyzeNextSale("Dejé de cotizar y quiero continuar.", memory).authorized, false);
  assert.equal(detectAuthorization("Sí, quiero continuar"), true, "aceptar sigue funcionando");
});

test("'hice 2 retiros por desempleo' → explicación de semanas descontadas, no 'recuperar semanas' con el plan (#13174)", () => {
  for (const t of ["Solo cotice 8 años hice 2 retiros por desempleo", "hice un retiro por desempleo"]) assert.equal(detectDirectRequest(t, {})?.answerKey, "unemployment_withdrawal", t);
});
