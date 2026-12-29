import { jsonFrom } from "./json.js";
import { historyOf, arrays } from "../utils/conversation.js";
import { MARTCOM_KNOWLEDGE } from "../knowledge/martcom.js";
import { transcribeAudioAttachment } from "./audio.js";
import { readDocuments } from "./documents.js";
import { validateNameCandidate } from "../semantic/name-validator.js";

export class AiServices {
  constructor(openai, config) { this.openai = openai; this.config = config; }

  transcribeAudio(attachment) {
    return transcribeAudioAttachment(this.openai, attachment, { model: this.config.transcribeModel });
  }

  readDocuments(attachments) {
    return readDocuments(this.openai, attachments, { model: this.config.model });
  }

  async extractAmbiguous(memory, combinedText, conversation) {
    const response = await this.openai.responses.create({
      model: this.config.model,
      instructions: `Extrae únicamente datos explícitos o claramente inferibles del cliente MARTCOM. No borres ni inventes datos. Devuelve solo JSON:
{"nombre":null,"primer_nombre":null,"edad":null,"actividad":null,"tipo_trabajo":null,"tiene_imss":null,"ultima_cotizacion":null,"necesidad_principal":null,"necesidades":[],"afore_actual":null,"pregunta_cambio_afore":false,"curp_recibida":false,"nss_recibido":false,"contradicciones":[],"intereses":{},"contexto_laboral":{},"caso_fallecimiento":{"afiliado_imss_al_fallecer":null,"afore_contactada":null,"pension_negada":false,"motivo_negativa":null,"beneficiarios":[],"menor_beneficiario":null}}
CURP y NSS nunca son nombres. Un nombre completo escrito solo sí debe extraerse. Para casos de fallecimiento, extrae únicamente hechos expresos. Si la intención es RETIRO_AFORE_FALLECIMIENTO y la pregunta fue sobre el fallecido, un “sí” o “no” corresponde a caso_fallecimiento.afiliado_imss_al_fallecer, no a tiene_imss del cliente. Datos: si el fallecido tenía IMSS, si ya acudieron a la AFORE, si negaron pensión, el motivo comunicado, quiénes son beneficiarios y si hay un menor. “Contaba por empleo” significa que cotizó antes. “No me ponen seguro” significa tiene_imss=false y empleador_no_afilia=true. IMSS + INFONAVIT o AFORE apunta a plan_2. Conserva el dato previo si hay contradicción.`,
      input: `MEMORIA PREVIA:\n${JSON.stringify(memory, null, 2)}\n\nMENSAJES AGRUPADOS:\n${combinedText}\n\nHISTORIAL:\n${historyOf(conversation, this.config.maxHistory)}`,
    });
    return jsonFrom(response.output_text);
  }

  async generateDecision(conversation, memory, planner, combinedText) {
    const response = await this.openai.responses.create({
      model: this.config.model,
      instructions: `${MARTCOM_KNOWLEDGE}
MEMORIA:
${JSON.stringify(memory, null, 2)}

SIGUIENTE PASO:
${JSON.stringify(planner, null, 2)}

Devuelve solo JSON:
{"reply":"mensaje breve","question_key":${JSON.stringify(planner.question_key || null)},"add_labels":[],"handoff":null}

- Pregunta únicamente el dato de question_key. Si es null, contesta sin pedir datos.
- Si MEMORIA.orchestration.direct_answer tiene contenido, úsalo para contestar primero la duda.
- Los datos que pidas son del titular del trámite. Si caso_sujeto.tipo es "tercero", es la otra persona y no quien escribe.
- Significado de question_key: necesidad_principal = qué busca (servicio médico, semanas, INFONAVIT, AFORE); actividad = a qué se dedica; nss = Número de Seguridad Social, aclarando que si no lo tiene no pasa nada; afiliado_imss_al_fallecer = si el familiar fallecido tenía IMSS; afore_contactada = si ya acudieron a la AFORE; motivo_negativa = qué motivo les dieron; beneficiarios_fallecimiento = quiénes son los beneficiarios.
- En casos de fallecimiento muestra empatía una sola vez.
- handoff: "pide_asesor" si pide que lo atienda una persona o le llamen, "pago" si dice que ya pagó, "molestia" si está enojado; si no, null.
- add_labels: solo "no_quiere_el_servicio" si lo rechaza claramente ("ya no me interesa"). “No quiero información por favor gracias” es ambiguo: pregunta antes.
- Máximo ${this.config.maxReplyChars} caracteres.`,
      input: `MENSAJES NUEVOS:\n${combinedText}\n\nHISTORIAL:\n${historyOf(conversation, this.config.maxHistory)}`,
    });
    return jsonFrom(response.output_text);
  }

  async repairDecision(conversation, memory, planner, combinedText, decision, reasons) {
    const response = await this.openai.responses.create({
      model: this.config.model,
      instructions: `${MARTCOM_KNOWLEDGE}\nReescribe la respuesta porque falló: ${reasons.join(", ")}. Siguiente paso: ${JSON.stringify(planner)}. Devuelve el mismo JSON. Máximo una pregunta.`,
      input: `MEMORIA:\n${JSON.stringify(memory)}\n\nMENSAJES:\n${combinedText}\n\nRESPUESTA RECHAZADA:\n${JSON.stringify(decision)}\n\nHISTORIAL:\n${historyOf(conversation, this.config.maxHistory)}`,
    });
    return jsonFrom(response.output_text);
  }
}

export function mergeMemory(current, ...patches) {
  const next = structuredClone(current);
  for (const patch of patches) {
    if (!patch) continue;

    for (const key of ["edad","actividad","tipo_trabajo","tiene_imss","ultima_cotizacion","necesidad_principal","afore_actual","curp_valor","nss_valor"]) {
      const value = patch[key];
      if (value !== null && value !== undefined && value !== "") next[key] = value;
    }

    if (patch.nombre !== null && patch.nombre !== undefined && patch.nombre !== "") {
      if (validateNameCandidate(patch.nombre).ok) {
        next.nombre = patch.nombre;
        next.primer_nombre = String(patch.nombre).trim().split(/\s+/)[0];
      }
    }

    for (const key of ["pregunta_cambio_afore","curp_recibida","nss_recibido"]) {
      if (typeof patch[key] === "boolean") next[key] = Boolean(next[key] || patch[key]);
    }

    next.necesidades = arrays(next.necesidades, patch.necesidades);
    next.documentos_recibidos = arrays(next.documentos_recibidos, patch.documentos_recibidos);
    next.contradicciones = arrays(next.contradicciones, patch.contradicciones);
    next.resolved_questions = arrays(next.resolved_questions, patch.resolved_questions);
    next.blocked_questions = arrays(next.blocked_questions, patch.blocked_questions);
    next.conflictos_resueltos = arrays(next.conflictos_resueltos, patch.conflictos_resueltos);
    next.intereses = { ...(next.intereses || {}), ...(patch.intereses || {}) };
    next.contexto_laboral = { ...(next.contexto_laboral || {}), ...(patch.contexto_laboral || {}) };
    next.slots = { ...(next.slots || {}), ...(patch.slots || {}) };
    next.experiencia = { ...(next.experiencia || {}), ...(patch.experiencia || {}) };
    next.caso_fallecimiento = { ...(next.caso_fallecimiento || {}), ...(patch.caso_fallecimiento || {}) };
    next.caso_sujeto = { ...(next.caso_sujeto || {}), ...(patch.caso_sujeto || {}) };
    next.pension_data = { ...(next.pension_data || {}), ...(patch.pension_data || {}) };
    next.orchestration = { ...(next.orchestration || {}), ...(patch.orchestration || {}) };
    next.judgment = { ...(next.judgment || {}), ...(patch.judgment || {}) };
    if (Array.isArray(patch.caso_fallecimiento?.beneficiarios)) next.caso_fallecimiento.beneficiarios = arrays(next.caso_fallecimiento?.beneficiarios, patch.caso_fallecimiento.beneficiarios);
  }
  if (next.nombre && !next.primer_nombre) next.primer_nombre = String(next.nombre).split(/\s+/)[0];
  return next;
}
