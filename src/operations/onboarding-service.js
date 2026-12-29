import { detectDeferral } from "../sales/customer-deferral.js";
const LABELS = Object.freeze({
  curp: "CURP",
  nss: "NSS",
  ine: "INE",
  csf: "Constancia de Situación Fiscal",
});

const PROMPTS = Object.freeze({
  curp: "Para continuar con tu expediente, compárteme por favor la CURP del titular. Si no la tienes a la mano, puedes enviarme una foto clara de la INE del titular como alternativa.",
  nss: "Gracias. Ahora compárteme por favor el NSS del titular.",
  ine: "Perfecto. Ahora envíame una foto o archivo claro de la INE del titular.",
  csf: "La Constancia de Situación Fiscal no es necesaria para iniciar. Se solicitará más adelante, una vez que cumplas 3 meses con nosotros.",
});

function norm(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hasCurpValue(text) {
  return /\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/i.test(String(text || "").replace(/\s+/g, ""));
}

function hasNssValue(text) {
  const digits = String(text || "").replace(/\D/g, "");
  return digits.length === 11;
}

export function nextOnboardingRequirement(saleOrOperations = {}) {
  const missing = saleOrOperations.documents?.missing || saleOrOperations.documents_missing || [];
  return Array.isArray(missing) && missing.length ? missing[0] : null;
}

export function onboardingPrompt(key) {
  return PROMPTS[key] || "Para continuar necesito completar la documentación pendiente de tu expediente.";
}

export function onboardingStateFromSale(sale = {}) {
  const missing = Array.isArray(sale.documents?.missing) ? sale.documents.missing : [];
  return {
    documents_complete: Boolean(sale.documents?.complete),
    documents_missing: missing,
    documents_received: Number(sale.documents?.checklist?.received_count || 0),
    documents_required: Number(sale.documents?.checklist?.required_count || 3),
    onboarding_next: missing[0] || null,
    onboarding_active: !sale.documents?.complete,
  };
}

// Estado completo del expediente para la memoria de la conversación. Lo usan el bridge de
// Operations y ensureAuthorizedSale: si uno de los dos guardara solo los documentos, se
// borrarían las banderas de validación/vigencia/pago y Mia volvería a avisar "expediente
// completo" a un cliente que ya está en Cobranza (caso real 19-oct).
export function operationsMemoryFromSale(sale = {}) {
  return {
    sale_id: sale.sale_id, status: sale.status, queue: sale.queue, plan: sale.sale?.plan || null,
    validation_approved: Boolean(sale.validation?.approved), validation_rejected: Boolean(sale.validation?.rejected), validation_correction: sale.validation?.correction || null,
    call_requested_at: sale.capture?.call_requested_at || null,
    scheduled_alta: sale.queue === "capture" ? sale.capture?.scheduled?.date || null : null,
    validity_confirmed: Boolean(sale.validity?.confirmed), validity_confirmed_at: sale.validity?.confirmed_at || null, validity_confirmed_by: sale.validity?.confirmed_by || null, validity_issue: sale.validity?.issue || null, validity_document_name: sale.validity?.document_name || null, validity_awaiting_reply: Boolean(sale.validity?.awaiting_customer_reply),
    payment_requested: Boolean(sale.payment?.requested), payment_requested_at: sale.payment?.requested_at || null, payment_due_date: sale.payment?.due_date || null, payment_accounts_image_name: sale.payment?.accounts_image_name || null,
    payment_received: Boolean(sale.payment?.received), payment_received_at: sale.payment?.received_at || null, payment_reference: sale.payment?.reference || null, payment_proof_name: sale.payment?.proof_name || null, payment_issue: sale.payment?.issue || null,
    payment_validated: Boolean(sale.payment?.validated), payment_validated_at: sale.payment?.validated_at || null, payment_validated_by: sale.payment?.validated_by || null,
    completed_at: sale.completed_at || null,
    dropped_nonpayment: sale.status === "dropped_nonpayment", debt_amount: sale.debt?.open ? sale.debt.amount ?? null : null, debt_months: sale.debt?.open ? sale.debt.months ?? null : null,
    ...onboardingStateFromSale(sale),
    updated_at: sale.updated_at,
  };
}

// Estados en los que el expediente ya salió de Captura: el aviso de "expediente completo" ya no aplica.
const PAST_CAPTURE = new Set(["alta_processed", "waiting_validation", "validation_in_progress", "validation_approved", "validation_rejected", "waiting_validity", "validity_confirmed", "validity_issue", "payment_requested", "payment_received", "payment_issue", "payment_validated", "completed", "cancelled", "dropped_nonpayment"]);

export const WHO_CALLS_TEXT = "Es una asesora de nuestro equipo de MARTCOM: te está marcando para apoyarte con tu trámite. Si te queda mejor a otra hora, dime cuál y se lo paso.";
export const DOCS_ALREADY_TEXT = "Gracias por avisarme. En cuanto tu asesor registre tus documentos seguimos con tu alta; si te falta alguno, me lo puedes mandar por aquí.";
export const CALL_ACK_TEXT = "Gracias, ya le pasé tu respuesta al asesor y te llamará a este número. Cualquier cosa, aquí sigo.";

export const PAYMENT_HOW_TEXT = "El pago se hace hasta que tu alta esté vigente: primero te enviamos tu documento de vigencia y después nuestra área de Cobranza te comparte por aquí los datos para tu primer pago, que puedes hacer por transferencia, depósito u OXXO.";

export const NSS_HELP_TEXT = "El NSS es tu Número de Seguridad Social: un número de 11 dígitos que te asigna el IMSS. Lo encuentras en tu constancia de semanas cotizadas, en la app IMSS Digital o en papeles del IMSS de algún trabajo anterior. Si no lo tienes, no te preocupes: con tu CURP lo podemos localizar.";

export const COBRANZA_EXTENSION_TEXT = "Le paso tu solicitud a nuestra área de Cobranza para que te confirme por aquí si es posible. En cuanto realices tu pago, envíame tu comprobante, por favor.";

export const DOCS_LATER_TEXT = "Claro, sin problema. Cuando tengas tus documentos (CURP, NSS e INE), envíamelos por aquí y seguimos con tu trámite.";

export const ONBOARDING_COMPLETE_TEXT = "Listo, ya tengo los datos y documentos requeridos. Tu expediente está completo y quedó listo para que el área de Captura proceda con el alta. Te avisaré por aquí conforme avance.";

// Qué decirle a un cliente con expediente completo según dónde va su trámite en Operations.
export function operationsStatusText(ops = {}) {
  if (ops.payment_validated || ops.status === "completed" || ops.status === "payment_validated") return "Tu proceso ya quedó completado. Cualquier duda, nuestro equipo de Atención a Clientes te apoya por este medio.";
  if (ops.payment_received || ops.status === "payment_received") return "Ya recibimos tu comprobante y lo estamos validando; te confirmo por aquí en cuanto quede aplicado.";
  if (ops.payment_requested || ops.status === "payment_requested") return "Para continuar solo falta tu pago. Cuando lo realices, envíame por aquí tu comprobante, por favor.";
  if (ops.validity_confirmed || ops.status === "validity_confirmed") return "Tu afiliación ya está vigente. En breve te comparto los datos para realizar tu primer pago.";
  if (ops.validation_approved) return "Tu validación ya fue aprobada; estamos esperando la confirmación de vigencia ante el IMSS. Te aviso por aquí en cuanto quede.";
  return "Tu expediente está completo y tu alta está en proceso. Te aviso por aquí conforme avance.";
}

function isCourtesyText(text = "") {
  const raw = String(text || "").trim();
  if (/[?¿]/.test(raw)) return false;
  const v = norm(raw).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return !v || /^(?:(?:ok|okey|okay|oki|oi|va|sale|vale|si|claro|listo|perfecto|bien|muy bien|de acuerdo|entendido|enterado|gracias|grasias|gracia|muchas gracias|muchas grasias|mil gracias|que amable|muy amable|amable|pf|por favor|porfavor|quedo pendiente|quedo al pendiente|quedo atento|quedo atenta|pendiente|igualmente|bendiciones|buen dia|excelente|mia|esta bien|estabien|todo bien|enterad[oa]|pendientes|ok enterado|okey enterado|sale pues|va pues)\s*)+$/.test(v);
}

export const NSS_LOOKUP_DONE_TEXT = "No te preocupes. Con tu CURP localizamos tu número de seguridad social (NSS) y lo agregamos a tu expediente. Con eso ya tengo lo necesario: el equipo continúa con tu trámite y te aviso por aquí cuando tu alta quede lista.";
export const NSS_NEW_DONE_TEXT = "No te preocupes. Como nunca has tenido número de seguridad social (NSS), lo solicitamos nuevo con tu CURP; eso puede tardar de 3 a 7 días. Con eso ya tengo lo necesario: el equipo continúa con tu trámite y te aviso por aquí cómo va.";

export const ONBOARDING_DECLINED_TEXT = "Entendido, gracias por avisarme. Le aviso al equipo para que no continúe con tu trámite. Si más adelante quieres retomarlo, escríbeme por aquí y con gusto te ayudo.";

// "No necesitaré el servicio", "No quiero continuar con el trámite" (caso real 24-oct: se le contestó que el
// asesor le llamaría y luego se le volvió a pedir la CURP dos veces).
export function declinesOnboarding(text = "") {
  const t = norm(text);
  return /\b(?:no|ya no)\s+(?:necesitare|necesito|ocupo|ocupare|requiero|quiero)\s+(?:ya\s+)?(?:el|del|tu|su)\s+servicio\b|\bno\s+(?:quiero|deseo|voy a)\s+(?:continuar|seguir)\s+con\s+(?:el|mi)\s+tramite\b|\b(?:cancel\w*)\s+(?:el|mi)\s+tramite\b|\bya no (?:quiero|me interesa) (?:continuar|el tramite|seguir)\b/.test(t)
    // "Estoy buscando con recibo timbrados, gracias de cualquier manera" (21-nov, #12004: recibió otra vez la CURP).
    // 2-dic (#12589): "Ya me dieron de alta, gracias" (lo resolvió por otro lado): recibía otra vez "compárteme la CURP".
    // 3-dic (#12651): "Me aceptaron en un trabajo… agradezco su información, pero ya no la necesito" (quedó sin respuesta).
    || (!/[?¿]/.test(String(text)) && /\bya no (?:la|lo|los|las) (?:necesito|ocupo|requiero|voy a necesitar|voy a ocupar)\b|\bme (?:aceptaron|contrataron|quede) (?:en|para) (?:un|el) (?:trabajo|empleo)\b.{0,80}\bya no\b/.test(t))
    // 4-dic (#12589): "No gracias" a "compárteme la CURP" recibía otra vez la petición de la CURP.
    || /^no,? (?:gracias|me interesa(?:,? gracias)?|ya no(?:,? gracias)?)$/.test(t.replace(/[^a-z ,]+/g, "").trim())
    || /\bya me (?:dieron|dio|di) de alta\b|\bya (?:me )?(?:afilie|afiliaron|asegure|aseguraron)\b/.test(t)
    || /\bgracias de (?:cualquier|todas) (?:manera|maneras|formas|modos)\b|\bde (?:cualquier|todas) (?:manera|maneras|formas|modos),? gracias\b|\bestoy buscando (?:con|otra|otro|algo que)\b/.test(t);
}

export function buildOnboardingDecision(memory = {}, combinedText = "") {
  if (!memory.sales_cycle?.authorized || !memory.operations?.sale_id) return null;
  if (!memory.operations.payment_validated && declinesOnboarding(combinedText)) {
    if (String(memory.ultima_respuesta_agente || "").trim() === ONBOARDING_DECLINED_TEXT) return { reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
    return { reply: ONBOARDING_DECLINED_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true, onboarding_declined: true };
  }
  // Captura pidió una llamada: la respuesta del cliente (su horario) se agradece una vez.
  const callAt = Date.parse(memory.operations.call_requested_at || "");
  if (Number.isFinite(callAt) && Date.now() - callAt < 48 * 3600 * 1000 && !(Date.parse(memory.call_ack_at || "") > callAt)
    && String(combinedText || "").trim() && !hasCurpValue(combinedText) && !hasNssValue(combinedText)
    && !/[?¿]/.test(combinedText) && !/\b(?:ine|curp|nss|documento|documentos|documentacion|papeles|foto|fotos|archivo|quien|quienes|por ?que)\b/.test(norm(combinedText))
    // 11-nov: "Ya me pidieron la documentación" no es un horario (recibió "ya le pasé tu respuesta al asesor").
    && looksLikeCallSlot(combinedText)) {
    return { reply: CALL_ACK_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
  }
  // Ya se agradeció su horario y precisa la hora ("Entre 9 y 11 de la mañana", caso real 27-oct: recibió el aviso de
  // documentos): se toma nota una vez más, sin pedir documentos.
  const ackAt = Date.parse(memory.call_ack_at || "");
  if (Number.isFinite(callAt) && ackAt > callAt && Date.now() - ackAt < 6 * 3600 * 1000
    && String(memory.ultima_respuesta_agente || "").trim() === CALL_ACK_TEXT
    && /\b(?:entre|de|a las|despues de|antes de|como a las)\s+(?:las\s+)?\d{1,2}\b|\b\d{1,2}\s*(?:am|pm|hrs?|horas)\b|\b(?:manana|tarde|noche|mediodia)\b/.test(norm(combinedText))
    && !/[?¿]/.test(combinedText) && !hasCurpValue(combinedText) && !hasNssValue(combinedText)) {
    return { reply: "Anotado, también se lo comento al asesor.", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
  }
  // 28-dic (#13596): expediente que el equipo capturó directo (sin "documentos completos" en la memoria) y ya en pago:
  // a "Correcto, quedo al pendiente" Mia pedía la CURP. Pasada la captura, el expediente ya tiene sus documentos.
  const opsNow = memory.operations;
  const pastCapture = opsNow.validation_approved || opsNow.validity_confirmed || opsNow.payment_requested || opsNow.payment_received || opsNow.payment_validated
    || PAST_CAPTURE.has(String(opsNow.status || "")) || ["validation", "validity", "payment", "completed"].includes(String(opsNow.queue || ""));
  if (memory.operations.documents_complete || pastCapture) {
    const last = String(memory.ultima_respuesta_agente || "").trim();
    // La primera vez se avisa que el expediente quedó completo. Después ya no se repite a cada
    // "Ok" o "Gracias" (ventas reales del 17-oct): se contesta el estado del trámite o nada.
    const ops = memory.operations;
    const advanced = ops.validation_approved || ops.validity_confirmed || ops.payment_requested || ops.payment_received || ops.payment_validated
      || PAST_CAPTURE.has(String(ops.status || "")) || ["validation", "validity", "payment", "completed"].includes(String(ops.queue || ""));
    if (!memory.onboarding_complete_notified && !advanced && last !== ONBOARDING_COMPLETE_TEXT) {
      return { reply: ONBOARDING_COMPLETE_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true };
    }
    // Con el expediente completo, Mia solo contesta si el cliente pregunta algo o habla de su pago;
    // a "Ok", "Gracias", "RECIBO77" o similares no responde (los avisos de cada etapa los manda
    // Operaciones). Caso real Jesús Miguel, 17-19 oct.
    // En Cobranza: "¿Cuánto tengo que pagar?" → su monto, no los dos planes; "ayer no pude, lo hago
    // en un ratito" → sin problema (caso real 19 y 20-oct, Jesús Miguel).
    const paying = ops.payment_requested || ops.status === "payment_requested" || ops.status === "payment_issue";
    if (paying && !ops.payment_received) {
      const t = norm(combinedText);
      const plan = memory.sales_cycle?.selected_plan || memory.sales_cycle?.recommended_plan || null;
      const amount = plan === "plan_2" ? "$1,500 MXN, del Plan 2" : plan === "plan_1" ? "$1,100 MXN, del Plan 1" : null;
      if (amount && /\b(?:cuanto|monto|cantidad|importe|cuanto es|cuanto seria|cuanto pago|cuanto le deposito)\b/.test(t)) {
        return { reply: `Tu pago es de ${amount}. Cuando lo realices, envíame por aquí tu comprobante, por favor.`, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
      }
      // "¿Hasta el lunes puedo?", "¿me pueden esperar al viernes?" (casos reales 23-oct): lo decide Cobranza.
      if (/[?¿]/.test(combinedText) && /\b(?:hasta|para|el)\s+(?:el\s+)?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}|quincena|fin de mes)\b.{0,25}\b(?:puedo|podria|se puede|esta bien|hay problema|me esperan|me pueden esperar)\b|\b(?:puedo|podria|se puede)\s+(?:pagar|depositar|hacerlo|hacer el pago)\s+(?:hasta|el|para el)\b|\b(?:prorroga|me (?:pueden|podrian) esperar|me dan chance|me pueden dar chance|mas tiempo para pagar)\b/.test(t)) {
        return { reply: COBRANZA_EXTENSION_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true, payment_extension_request: true };
      }
      if (/\b(?:no pude|no he podido|no alcance|lo hago|lo realizo|deposito|pago|hago el deposito|hago el pago)\b.{0,40}\b(?:ratito|rato|al rato|mas tarde|manana|hoy|en la tarde|en un momento|ahorita|despues|luego)\b|\b(?:ahorita|al rato|mas tarde|manana|en un ratito)\b.{0,25}\b(?:deposito|pago|lo hago|lo realizo)\b/.test(t)) {
        return { reply: "Claro, sin problema. Cuando lo realices, envíame por aquí tu comprobante, por favor.", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
      }
    }
    // "Paquete 2" con el expediente ya completo (caso real 22-oct, quedó sin respuesta): se le confirma
    // con qué plan va y, si pide otro, se avisa al equipo (Operaciones ya recibe el aviso del mensaje).
    {
      const t = norm(combinedText);
      // "Sería la de 1,100" (18-nov, #11955): el plan por su precio.
      const byPrice = t.match(/^(?:(?:seria|sera|es|quiero|mejor|prefiero)\s+)*(?:la|el)\s+de\s+\$?\s?(1[,.\s]?100|1[,.\s]?500)\b/)?.[1];
      const asked = byPrice ? (/500/.test(byPrice) ? "2" : "1") : t.match(/^(?:(?:quiero|mejor|seria|prefiero|el|es el|para el|cambiar al?|cambiame al?)\s+)*(?:plan|paquete)\s*(1|2|uno|dos)\b/)?.[1];
      if (asked && t.split(" ").length <= 6) {
        const wanted = /^(?:2|dos)$/.test(asked) ? "plan_2" : "plan_1";
        const current = ops.plan || memory.sales_cycle?.selected_plan || memory.sales_cycle?.recommended_plan || null;
        const label = p => p === "plan_2" ? "Plan 2 ($1,500 MXN mensuales)" : "Plan 1 ($1,100 MXN mensuales)";
        const reply = current === wanted ? `Sí, tu trámite va con el ${label(wanted)}.` : `Anotado: quieres el ${label(wanted)}. Ya le aviso al equipo para que lo actualice en tu trámite y te confirmo por aquí.`;
        return { reply, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true, plan_change_request: current === wanted ? null : wanted };
      }
    }
    // "¿Y para realizar los pagos?" antes de Cobranza (caso real 20-oct): se explica cuándo y cómo se paga.
    const tq = norm(combinedText);
    // 23-nov (#12018): con el alta ya vigente, "¿a dónde voy a depositar?" recibía "el pago se hace hasta que tu alta
    // esté vigente". Ya lo está: sigue el primer pago y Cobranza le comparte los datos.
    const vigente = ops.validity_confirmed || ["validity_confirmed", "payment_requested", "payment_issue"].includes(ops.status);
    if (!paying && vigente && !ops.payment_received && !ops.payment_validated && /\b(?:como|donde|adonde|a donde|en que|de que forma|por donde|a que cuenta|que cuenta|numero de cuenta)\b.{0,25}\b(?:pag\w*|deposit\w*|transfer\w*|cuenta)\b|\b(?:pagos?|deposito)\b.{0,10}\?/.test(tq + (/[?¿]/.test(combinedText) ? " ?" : ""))) {
      const amount = (ops.plan || memory.sales_cycle?.selected_plan) === "plan_2" ? "$1,500" : "$1,100";
      return { reply: `Tu alta ya está vigente, así que sigue tu primer pago de ${amount} MXN. En un momento nuestra área de Cobranza te comparte por aquí los datos para pagar por transferencia, depósito u OXXO.`, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
    }
    if (!paying && !ops.payment_received && !ops.payment_validated && /\b(?:como|donde|adonde|a donde|en que|de que forma|por donde|para)\b.{0,25}\b(?:pag\w*|deposit\w*|transfer\w*)\b|\b(?:pagos?|deposito)\b.{0,10}\?/.test(tq + (/[?¿]/.test(combinedText) ? " ?" : ""))) {
      return { reply: PAYMENT_HOW_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
    }
    // Operaciones acaba de avisarle que recibimos su pago ("Recibimos el registro de tu pago…"): un
    // "Ya quedó" justo después no necesita otro aviso igual (caso real 20-oct, Jesús Miguel).
    if (ops.payment_received && Date.now() - Date.parse(ops.payment_received_at || 0) < 15 * 60 * 1000 && !/[?¿]/.test(combinedText)) {
      return { reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true };
    }
    // 18-nov (#11905, #11955): con el expediente completo, una pregunta sobre su mensualidad o sobre el servicio se
    // contesta; antes recibía "Tu expediente está completo…" o nada.
    if (!paying && !ops.payment_received && !ops.payment_validated) {
      const plan = memory.sales_cycle?.selected_plan || ops.plan || memory.sales_cycle?.recommended_plan || null;
      const amount = plan === "plan_2" ? "$1,500 MXN al mes, del Plan 2" : plan === "plan_1" ? "$1,100 MXN al mes, del Plan 1" : null;
      if (amount && /\b(?:cuanto|saldo|mensualidad|monto|costo)\b/.test(tq) && /\b(?:pag\w*|mensual\w*|saldo|quedaria|seria|costo|monto)\b/.test(tq)) {
        return { reply: `Tu mensualidad es de ${amount}. No pagas nada por adelantado: el primer pago es hasta que tu alta ya esté vigente y te lo confirmemos por aquí.`, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
      }
    }
    const statusAsk = /\b(?:como va|como vamos|que sigue|ya quedo|ya esta|estatus|status|avance|vigencia|mi alta|el alta|mi tramite|mi expediente)\b/.test(tq);
    const realQuestion = (/[?¿]/.test(combinedText) || /^(?:una pregunta|pregunta|oiga|disculpe|y)\b.{0,80}\b(?:cuanto|cuando|como|donde|adonde|que|tengo que|se tiene que|puedo|hasta)\b|\b(?:tengo que|se tiene que|hasta que edad|despues de los)\b/.test(tq)) && tq.split(" ").length >= 4;
    if (realQuestion && !statusAsk) return null;
    const status = operationsStatusText(memory.operations);
    const asks = /[?¿]/.test(combinedText) || /\b(cuando|como va|como vamos|que sigue|ya quedo|ya esta|estatus|status|avance|pago|pague|pagar|deposit\w*|transferi\w*|comprobante|vigencia|alta)\b/.test(norm(combinedText));
    const question = /[?¿]/.test(combinedText);
    const thanks = /\b(gracias|que tenga|buen dia|excelente dia|bendiciones)\b/.test(norm(combinedText));
    const reply = !asks || isCourtesyText(combinedText) || (thanks && !question) || (last === status && !question) ? "" : status;
    return { reply, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true };
  }

  // 1-dic (#12587): "selo mando", "lo boy a buscar" (faltas comunes) se leen como "se lo mando", "lo voy a buscar".
  const text = norm(combinedText).replace(/\bse(lo|la|los|las)\b/g, "se $1").replace(/\bboy\b/g, "voy").replace(/\babuscar\b/g, "a buscar").replace(/\ben\.un\b/g, "en un");
  // 11-nov (caso real, cliente con llamada pedida por Captura): "Ya me pidieron la documentación" y "¿quién es la
  // señorita que me está llamando?" recibieron tres veces "compárteme la CURP del titular".
  const lastReply = String(memory.ultima_respuesta_agente || "").trim();
  const calledRecently = Number.isFinite(callAt) && Date.now() - callAt < 48 * 3600 * 1000;
  if (calledRecently && /\bquien(?:es)?\b.{0,40}\b(?:llam\w+|marc\w+|habl\w+)\b|\b(?:llam\w+|marc\w+)\b.{0,30}\bquien(?:es)?\b/.test(text) && lastReply !== WHO_CALLS_TEXT) {
    return { reply: WHO_CALLS_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
  }
  if (!hasCurpValue(combinedText) && !hasNssValue(combinedText) && !/[?¿]/.test(combinedText)
    && /\bya\s+(?:me|se|le|les)?\s*(?:los?\s+|las?\s+)?(?:pidieron|pidio|mande|envie|entregue|pase|di|dimos)\b.{0,40}\b(?:documenta\w*|documentos?|papeles|datos|curp|ine|nss)\b|\bya\s+(?:se\s+)?(?:los?|las?)\s+(?:mande|envie|entregue|pase|di)\b/.test(text.replace(/[.,]+/g, " ").replace(/\s+/g, " "))) {
    return { reply: lastReply === DOCS_ALREADY_TEXT ? "" : DOCS_ALREADY_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_status: true, priority: true };
  }
  const curpPending = memory.operations.onboarding_next === "curp" || memory.operations.documents_missing?.[0] === "curp";
  const saysNoCurp = /\b(no tengo|no cuento con|no se|no recuerdo|no conozco|no encuentro|no la tengo|no la se)\b.{0,35}\bcurp\b|\bcurp\b.{0,35}\b(no la tengo|no la se|no la recuerdo|no la encuentro)\b/.test(text);
  if (curpPending && saysNoCurp) {
    return {
      reply: "No te preocupes. Si no tienes la CURP a la mano, envíame una foto clara de la INE del titular y podemos usarla como alternativa para continuar integrando el expediente.",
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      onboarding_requirement: "ine",
    };
  }
  const nssResolution = memory?.operations?.nss_resolution || memory?.nss_resolution || null;
  const saysNoNss = /\b(no tengo|no cuento con|no se|no recuerdo|no conozco|no encuentro)\b.{0,30}\bnss\b/.test(text);
  const saysNeverHadNss = /\b(nunca|jamas)\b.{0,25}\b(?:he tenido|tuve|he contado con|me han dado|me asignaron)?\s*nss\b|\bnunca he tenido seguro\b|\bnunca lo (?:tuve|he tenido)\b/.test(text)
    // 29-dic (#13914): para su hijo: "No tiene seguro, es primer vez" / "No tiene" recibió dos veces la petición del NSS.
    || /\b(?:es|seria) (?:la |su |mi )?primer[ao]? vez\b|\bnunca (?:ha|han) tenido (?:seguro|imss|nss)\b|\bno (?:tiene|ha tenido) (?:seguro|imss|nss)\b.{0,40}\bprimer[ao]? vez\b/.test(text);
  const saysNoNssShort = /^\W*no(?: (?:tiene|tengo|lo tiene|cuenta con (?:el|uno)))?\W*$/.test(text);
  // "Habíamos quedado que no lo tengo", "si usted pudiera localizármelo" (caso real 25-oct: se le repitió la solicitud).
  const saysNoItNss = /\b(?:no lo tengo|no lo se|no lo recuerdo|no lo encuentro|no se cual es|localiz\w*|buscarmelo|buscarlo)\b/.test(text) && !hasNssValue(combinedText);
  // 18-nov (caso Silverio): sin otros documentos pendientes, "continuar con los demás documentos pendientes" no
  // tenía sentido y cada "ok"/"gracias" recibía otra vez "Perfecto, ya recibimos tu documentación…".
  const otherMissing = (memory.operations.documents_missing || []).filter(k => k !== "nss");
  if ((memory.operations.onboarding_next === "nss" || memory.operations.documents_missing?.[0] === "nss") && !nssResolution && (saysNoNss || saysNeverHadNss || saysNoItNss || saysNoNssShort)) {
    const done = !otherMissing.length;
    return {
      reply: saysNeverHadNss
        ? (done ? NSS_NEW_DONE_TEXT : "No te preocupes. Si nunca has tenido NSS, podemos solicitar uno nuevo y continuar con tu trámite. Este proceso puede tardar aproximadamente de 3 a 7 días. Por ahora podemos seguir integrando tu expediente con tu CURP y los demás documentos para no retrasarlo.")
        : (done ? NSS_LOOKUP_DONE_TEXT : "No te preocupes. Si no tienes tu NSS a la mano, con tu CURP podemos localizarlo y agregarlo a tu expediente para que no se retrase tu trámite. Podemos continuar con los demás documentos pendientes."),
      question_key: null,
      add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
      onboarding_requirement: "nss",
      nss_resolution: saysNeverHadNss ? "request_new" : "lookup_by_curp",
    };
  }
  if ((memory.operations.onboarding_next === "nss" || memory.operations.documents_missing?.[0] === "nss") && nssResolution) {
    const remaining=(memory.operations.documents_missing||[]).find(key=>key!=="nss");
    if(remaining)return {reply:onboardingPrompt(remaining),question_key:remaining==="curp"?remaining:null,add_labels:[],remove_labels:[],handoff:false,handoff_reason:"",onboarding_requirement:remaining};
    // Ya se le dijo que su expediente sigue sin el NSS: "ok", "gracias" no reciben otro aviso igual; una pregunta
    // la contesta el flujo normal; si manda el NSS, se registra abajo.
    if (!hasNssValue(combinedText)) {
      const doneText = nssResolution === "request_new" ? NSS_NEW_DONE_TEXT : NSS_LOOKUP_DONE_TEXT;
      const toldBefore = [NSS_NEW_DONE_TEXT, NSS_LOOKUP_DONE_TEXT].includes(lastReply) || /^Perfecto, ya recibimos tu documentaci/.test(lastReply) || /^No te preocupes\. (?:Si no tienes|Si nunca has tenido)/.test(lastReply);
      if (isCourtesyText(combinedText) || (toldBefore && !/[?¿]/.test(combinedText) && norm(combinedText).split(" ").length <= 4)) {
        return { reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: null };
      }
      if (/[?¿]/.test(combinedText) || /\b(cuanto|como|cuando|donde|por que|puedo|incluye|cuesta|tarda|pago)\b/.test(text)) return null;
      // 20-nov (Arcadia, #11960): "Tuve que salir de urgencias, murió mi hermana, llego hasta fin de mes" recibió
      // otra vez el aviso del NSS. El aviso ya se dio al registrar que no tiene NSS; lo demás lo atiende el equipo.
      return { reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: null };
    }
  }
  // "En dos horas te lo envío, ando fuera" (caso real 20-oct): antes se repetía la solicitud y se
  // suprimía como duplicada, y el cliente se quedaba sin respuesta.
  if (!hasCurpValue(combinedText) && !hasNssValue(combinedText) && !/[?¿]/.test(combinedText)
    && /\b(?:en (?:un|una|dos|tres|unas?|\d+) (?:rato|ratito|hora|horas|momento|minutos)|en otro momento|al rato|mas tarde|ahorita no|ando fuera|estoy fuera|no estoy en (?:mi )?casa|llegando|cuando llegue|manana|en la noche|en la tarde|luego|despues|ahorita (?:te|se) (?:lo|la|los|las) (?:mando|envio|paso)|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:proxima|otra|siguiente) semana|voy (?:hoy )?a buscar|hoy (?:voy a )?busco|tengo que buscar|dej\w* (?:lo|la|los|las) busco|(?:lo|la) busco|(?:deme|dame|denme|deja\w*me) (?:un )?(?:tiempo|chance|oportunidad)|(?:yo )?(?:le|te|les) aviso|platicarlo|pensarlo|consultarlo)\b/.test(text)
    // "Más tarde, voy en el transporte", "en otro momento, gracias" (casos reales 27 y 28-oct) también: mensajes cortos.
    && (/\b(?:envio|enviar\w*|mando|mandar\w*|paso|mandare|enviare|pasare|comparto|lo|la|los|las|tengo|busco|llegue|fuera|rato|horas?|papeles|documentos|aviso|busco)\b/.test(text) || text.length <= 60 || Boolean(detectDeferral(combinedText)))
    && ![DOCS_LATER_TEXT, "Perfecto, aquí la espero."].includes(String(memory.ultima_respuesta_agente || "").trim())) {
    return { reply: DOCS_LATER_TEXT, question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: memory.operations.onboarding_next || null, priority: true };
  }
  // "¿Qué es NSS?", "¿a cuál se refiere?" (casos reales 21-oct: se repetía la solicitud y luego silencio).
  const nssPending = memory.operations.onboarding_next === "nss" || memory.operations.documents_missing?.[0] === "nss";
  if (nssPending && /\b(?:que es (?:el |un )?(?:nss|numero de seguro)|que significa nss|cual (?:es el )?nss|a cual se refiere|cual numero|no se que es|que numero)\b/.test(text)) {
    return { reply: NSS_HELP_TEXT, question_key: "nss", add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: "nss", priority: true };
  }
  // "Perdón, ¿qué ocupas de documentos?" (caso real 27-oct: se le repitió la petición de la CURP).
  const docKey = memory.operations.onboarding_next || memory.operations.documents_missing?.[0] || null;
  if (docKey && !hasCurpValue(combinedText) && !hasNssValue(combinedText) && /\b(?:que|q|cuales|cual)\s+(?:\w+\s+){0,2}(?:documentos|papeles|requisitos|datos)\b|\b(?:que|q|cuales)\s+(?:ocupas|ocupan|necesitas|necesitan|pides|piden|requieres|requieren)\b/.test(text)) {
    return { reply: `Para tu trámite necesitamos CURP, NSS e INE del titular. Por ahora me falta: ${onboardingLabel(docKey)}. Cuando lo tengas, envíamelo por aquí.`, question_key: docKey === "curp" || docKey === "nss" ? docKey : null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: docKey, priority: true };
  }
  // 1-dic (#12587): ya se le dijo "aquí la espero" (o que mande sus documentos cuando los tenga) y vuelve a decir que
  // lo busca o lo manda en un rato: no se le repite la petición.
  const willSend = /\b(?:te|se|le)\s+(?:la|lo|las|los)\s+(?:envio|mando|paso|comparto)\b|\b(?:la|lo|las|los)\s+voy\s+a\s+buscar\b|\bme\s+(?:puede|puedes|pueden)\s+esperar\b/.test(text);
  if (willSend && !hasCurpValue(combinedText) && !hasNssValue(combinedText) && !/[?¿]/.test(combinedText)
    && ["Perfecto, aquí la espero.", DOCS_LATER_TEXT].includes(String(memory.ultima_respuesta_agente || "").trim())) {
    return { reply: "", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: memory.operations.onboarding_next || null, priority: true };
  }
  // "Ok te la envío" (caso real 23-oct: no recibió respuesta).
  if (!hasCurpValue(combinedText) && !hasNssValue(combinedText) && !/[?¿]/.test(combinedText)
    && /\b(?:te|se|le)\s+(?:la|lo|las|los)\s+(?:envio|mando|paso|comparto)\b|\b(?:te|le|les)\s+(?:mando|mandamos|envio|enviamos|paso|pasamos|hago llegar|hacemos llegar)\s+(?:la|las|los|el|mis|sus|toda la)?\s*(?:documentacion|documentos|datos|papeles|informacion)\b|^(?:(?:ok\w*|si|claro|va|sale)\s+)?(?:permit\w*\s*me|permitame|permiteme|permitanme|un momento|un momentito|un segundo|dame chance|deme chance|dejame ver|dejeme ver|ahorita (?:la|lo) busco)\b|\b(?:la|lo|las|los)\s+voy\s+a\s+buscar\b|\bme\s+(?:puede|puedes|pueden)\s+esperar\b|^(?:ok\s+|si\s+|claro\s+)?(?:ahi|alli)\s+(?:te|le)\s+(?:va|van)\b|^(?:ok\s+|si\s+)?(?:ahorita|ya)\s+(?:te|se|le)\s+(?:la|lo|las|los)\s+(?:envio|mando|paso)\b/.test(text)
    && String(memory.ultima_respuesta_agente || "").trim() !== "Perfecto, aquí la espero.") {
    return { reply: "Perfecto, aquí la espero.", question_key: null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: memory.operations.onboarding_next || null, priority: true };
  }
  const looksLikeQuestion = /\?|\b(cuanto|cuánto|como|cómo|cuando|cuándo|donde|dónde|por que|por qué|puedo|puede|incluye|cuesta|tarda|pago|proceso)\b/.test(text);
  const containsRequestedData = hasCurpValue(combinedText) || hasNssValue(combinedText);
  if (looksLikeQuestion && !containsRequestedData) return null;

  const key = memory.operations.onboarding_next || memory.operations.documents_missing?.[0] || null;
  if (!key) return null;
  // 17-nov (#11725): CURP con 17 caracteres; se le repetía la misma solicitud sin decirle qué estaba mal.
  const compact = String(combinedText || "").toUpperCase().replace(/[\s.\-_]+/g, "");
  const curpLike = compact.match(/[A-Z]{4}\d{6}[A-Z0-9]{4,10}/);
  // 18-nov (#11895): 18 caracteres pero con un error ("…NOP": el último debe ser número; a veces es O por 0).
  const curpBad18 = curpLike && curpLike[0].length === 18 && !/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curpLike[0]);
  if (!containsRequestedData && key === "curp" && curpLike && (curpLike[0].length !== 18 || curpBad18)) {
    const reply = curpBad18
      ? "Gracias. Parece que la CURP que me enviaste tiene un error: el último carácter debe ser un número (a veces se confunde la letra O con el cero). ¿Me la confirmas? Si se te complica, mándame una foto clara de tu INE."
      : `Gracias. A la CURP que me enviaste ${curpLike[0].length < 18 ? "le falta" : "le sobra"} al menos un carácter: debe tener 18 (4 letras, 6 números de la fecha de nacimiento y 8 letras y números más). ¿Me la confirmas? Si se te complica, mándame una foto clara de tu INE.`;
    return { reply, question_key: "curp", add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: "curp", priority: true };
  }
  const digits = String(combinedText || "").replace(/\D/g, "");
  // 27-nov (#12114): "4179510131 / Este" (10 dígitos y una palabra de relleno) también se revisa.
  if (!containsRequestedData && key === "nss" && digits.length >= 9 && digits.length <= 12 && !/[a-z]{3,}/i.test(String(combinedText || "").replace(/\b(?:nss|este|ese|es|mi|aqui|numero|n|seguro|social|de)\b/gi, ""))) {
    return { reply: `El NSS tiene 11 dígitos y el que me enviaste tiene ${digits.length}. ¿Me lo confirmas? Si no lo tienes a la mano, dime y lo localizamos con tu CURP.`, question_key: "nss", add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: "nss", priority: true };
  }
  // 17-nov (#11670): mandó tres archivos y a cada uno se le contestó "Ahora compárteme por favor el NSS".
  const attachmentOnly = !String(combinedText || "").trim();
  const otherPrompt = Object.entries(PROMPTS).some(([k, p]) => k !== key && p === lastReply);
  if (attachmentOnly && !otherPrompt && (lastReply === onboardingPrompt(key) || norm(lastReply).includes(key) || lastReply.startsWith("Gracias, recibí tu archivo"))) {
    const attachText = key === "nss"
      ? "Gracias, recibí tu archivo, pero no alcanzo a leer ahí tu NSS. ¿Me lo puedes escribir por aquí? Son 11 dígitos. Si no lo tienes, dime y lo localizamos con tu CURP."
      : key === "curp"
        ? "Gracias, recibí tu archivo, pero no alcanzo a leer ahí tu CURP. ¿Me la puedes escribir por aquí o mandar una foto más clara de tu INE?"
        : `Gracias, recibí tu archivo, pero no alcanzo a leer ahí tu ${onboardingLabel(key)}. ¿Me lo puedes mandar en una foto más clara?`;
    return { reply: lastReply === attachText ? "" : attachText, question_key: key === "curp" || key === "nss" ? key : null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: key };
  }
  // "Ok", "Permítame" a la solicitud del documento: no repetir la misma solicitud palabra por palabra.
  const samePrompt = String(memory.ultima_respuesta_agente || "").trim() === onboardingPrompt(key);
  // 17-nov (#11811, #11824): "Ok", "Ok grasias muy amable" después de "aquí la espero" o del aviso al asesor
  // recibían otra vez la solicitud de la CURP.
  const ackedBefore = samePrompt || lastReply === "Perfecto, aquí la espero." || lastReply === DOCS_LATER_TEXT || /^Gracias, ya le pasé tu respuesta/.test(lastReply);
  // 21-nov (#12040): "Ok enterado, pendientes" / "Está bien" después de "en cuanto la tengas, envíala" recibían la
  // misma solicitud de la CURP dos veces seguidas.
  const lastIsStatement = Boolean(lastReply) && !/[?¿]/.test(lastReply) && !Object.values(PROMPTS).includes(lastReply) && Boolean(String(combinedText || "").trim());
  if ((ackedBefore || lastIsStatement) && !containsRequestedData && isCourtesyText(combinedText)) {
    return { reply: "", question_key: key === "curp" || key === "nss" ? key : null, add_labels: [], remove_labels: [], handoff: false, handoff_reason: "", onboarding_requirement: key };
  }
  // Ya se le pidió eso mismo en el mensaje anterior y contestó otra cosa ("Todo tengo", "estoy esperando a mi hija"):
  // no se repite palabra por palabra; contesta el flujo normal con su contexto.
  if (samePrompt && !containsRequestedData) return null;
  return {
    reply: onboardingPrompt(key),
    question_key: key === "curp" || key === "nss" ? key : null,
    add_labels: [], remove_labels: [], handoff: false, handoff_reason: "",
    onboarding_requirement: key,
  };
}

export function onboardingLabel(key) { return LABELS[key] || key; }

// ¿El mensaje es un horario o un "sí" a la llamada? ("a las 5", "en la tarde", "ahorita", "sí, cuando gusten").
export function looksLikeCallSlot(text = "") {
  const v = norm(text);
  if (/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|hrs?|horas|de la)?\b/.test(v) && /\b(?:a las?|como a|entre|despues de|antes de|tipo|am|pm|hrs?|horas|de la (?:manana|tarde|noche))\b/.test(v)) return true;
  if (/\b(?:manana|tarde|noche|mediodia|medio dia|ahorita|ahora|en este momento|cuando (?:gusten?|quieran?|puedan?)|a cualquier hora|cualquier hora|todo el dia|hoy|al rato|mas tarde|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(v)) return true;
  return v.split(" ").length <= 5 && /^(?:si|claro|ok|okay|va|sale|de acuerdo|esta bien|bueno|perfecto|por favor|adelante)\b/.test(v);
}
