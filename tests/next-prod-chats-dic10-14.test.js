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
