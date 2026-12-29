import { INTENTS } from "./catalog.js";
import { timesAsked } from "../core/capture.js";
const asked = (memory, key) => timesAsked(memory, key) > 0;
// Resuelta, o ya se preguntó dos veces sin éxito: se sigue adelante.
const resolved = (memory, key) => (memory.resolved_questions || []).includes(key) || timesAsked(memory, key) >= 2;
// Trámites que no son una afiliación: una sola pregunta de contexto y pasa a un asesor.
const askOnce = (memory, action, key) => asked(memory, key)
  ? { action: "transferir", question_key: null, specialized: true }
  : { action, question_key: key, rephrase: false, specialized: true };

function retirementByDeathFlow(memory) {
  const data = memory.caso_fallecimiento || {};
  if (data.afiliado_imss_al_fallecer == null && !resolved(memory, "afiliado_imss_al_fallecer")) return { action: "preguntar_afiliacion_fallecido", question_key: "afiliado_imss_al_fallecer", rephrase: asked(memory, "afiliado_imss_al_fallecer"), specialized: true };
  if (data.afore_contactada == null && !resolved(memory, "afore_contactada")) return { action: "preguntar_gestion_afore", question_key: "afore_contactada", rephrase: asked(memory, "afore_contactada"), specialized: true };
  if (!data.motivo_negativa && data.pension_negada && !resolved(memory, "motivo_negativa")) return { action: "preguntar_motivo_negativa", question_key: "motivo_negativa", rephrase: asked(memory, "motivo_negativa"), specialized: true };
  if ((!Array.isArray(data.beneficiarios) || !data.beneficiarios.length) && !resolved(memory, "beneficiarios_fallecimiento")) return { action: "preguntar_beneficiarios", question_key: "beneficiarios_fallecimiento", rephrase: asked(memory, "beneficiarios_fallecimiento"), specialized: true };
  return { action: "transferir_orientacion_fallecimiento", question_key: null, specialized: true };
}
export function planIntentFlow(memory) {
  switch (memory.intent?.id) {
    case INTENTS.RETIRO_AFORE_FALLECIMIENTO: return retirementByDeathFlow(memory);
    case INTENTS.RETIRO_AFORE: return askOnce(memory, "orientar_retiro_afore", "detalle_retiro_afore");
    case INTENTS.VIUDEZ:
    case INTENTS.ORFANDAD: return askOnce(memory, "orientar_pension_fallecimiento", "detalle_pension_fallecimiento");
    case INTENTS.QUEJA: return { action: "transferir", question_key: null, specialized: true };
    case INTENTS.PROVEEDOR: return { action: "transferir_proveedor", question_key: null, specialized: true };
    default: return null;
  }
}
