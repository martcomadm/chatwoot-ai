export const FACT_LOCKED_TYPES = new Set([
  // 24-nov: respuestas agregadas el 23 y 24-nov; sin estar aquí nunca se enviaban (contestaba la IA).
  "about_us", "weeks_per_year", "afore_balance",
  // 30-nov: retiro por desempleo (confirmado por Dirección).
  "unemployment_withdrawal",
  // 2-dic: "¿le puedo mandar un audio?".
  "voice_note_ok",
  // 3-dic: "creí que era para pensiones".
  "pension_purpose",
  // 4-dic: "¿puedo sacar el fondo de Infonavit?".
  "infonavit_withdrawal",
  // 7-dic: "¿cómo sé si tengo AFORE?", "no me han pagado mi pensión".
  "afore_lookup",
  // 8-dic: "no tengo afore ni infonavit".
  "no_afore_needed",
  // 9-dic: cuándo se registran beneficiarios.
  "beneficiary_timing",
  // 9-dic: costos del IMSS sin afiliación.
  "imss_uninsured_cost",
  // 14-dic: qué pasa si no paga una mensualidad.
  "missed_payment",
  // 14-dic: ya cotiza en su trabajo y pregunta si le perjudica.
  "already_insured_ok",
  "weeks_per_month",
  // 17-dic: pasos, tiempo y costo en una sola pregunta.
  "process_and_price",
  "pension_in_process",
  "pension_not_paid",
  "credit_payment", "advice_cost", "afore_withdrawal", "business_hours", "infonavit_credit_eligibility", "afore_statement", "pension_already_granted",
  "pension_amount", "office_visit", "company_workers", "invoice", "registration_how",
  "missing_weeks",
  "beneficiary",
  "payroll_receipts",
  "other_price",
  "info_free",
  "plan1_no_afore",
  "are_you_ai",
  "advisor_topic",
  "nss_lookup",
  "weeks_review",
  "company_name",
  "other_services",
  "employer_letter",
  "financing",
  "pension_letter",
  "higher_salary",
  "preexisting",
  "employment_proof",
  "has_doubts",
  "rights_recovery",
  "needs_weeks",
  "min_weeks",
  "credit_price",
  "credit_plan2",
  "fees",
  "working_no_imss",
  "missing_docs",
  "few_weeks_left",
  "payment_method",
  "retroactive",
  "same_company",
  "payment_duration",
  "daycare",
  "employed",
  "are_you_imss",
  "website",
  "multi",
  "check_weeks",
  "already_pensioned",
  "which_plan",
  "pension_min_term",
  "pension_orientation",
  "modality_40",
  "payment_order",
  "salary_pension",
  "identity",
  "process_time",
  "medical_access_scope",
  "medical_benefit_followup",
  "medical_specific_procedure",
  "plan_2_contributions",
  "registered_salary",
  "requirements",
  "price",
  "payment_frequency",
  "services",
  "services_plan_1",
  "services_plan_2",
  "trust",
  "b2b",
  "clarify_quote",
  "explain_curp",
  "operational_model",
  "pension_impact",
  "case_review",
  "case_review_curp",
  "location",
  "legitimacy",
  "modality",
  "pension_general",
  "disability",
  "not_free",
  "how_to_start",
  // 5 y 6-nov (exports del 3 al 6-nov).
  "plan1_afore_question",
  "pay_to_imss",
  "plan1_confirm",
  "weeks_status",
  "process_time_urgent",
  "contact_channels",
  "drop_guarantee",
  "tax_certificate",
  "still_covered",
  // 9-nov.
  "what_is_martcom",
  "testimonials",
  "send_weeks",
  "data_correction",
]);

export function directAnswerDecision({ judgment, orchestration }) {
  // Prefer an explicitly recognized deterministic request from the orchestrator.
  // A broader judgment question must not mask a fact-locked customer question.
  const orchestrationRequest = orchestration?.directRequest;
  const judgmentRequest = judgment?.question;
  const request = FACT_LOCKED_TYPES.has(orchestrationRequest?.type || orchestrationRequest?.answerKey)
    ? orchestrationRequest
    : judgmentRequest;
  if (!request || !FACT_LOCKED_TYPES.has(request.type || request.answerKey)) return null;
  const answer = request === orchestrationRequest
    ? orchestration?.directAnswer
    : (judgment?.directAnswer || orchestration?.directAnswer);
  if (!answer) return null;
  return {
    reply: answer,
    question_key: null,
    add_labels: [],
    remove_labels: [],
    handoff: false,
    handoff_reason: "",
    __deterministic: true,
    __source: `direct:${request.type || request.answerKey || "unknown"}`,
  };
}

export function protectDeterministicDecision(decision, source) {
  if (!decision) return decision;
  return { ...decision, __deterministic: true, __source: source || decision.__source || "deterministic" };
}

export function isDeterministicDecision(decision) {
  return decision?.__deterministic === true;
}

export function shouldSkipAnsweredFallback(decision) {
  return isDeterministicDecision(decision);
}

export function shouldSkipQualityRepair(decision) {
  return isDeterministicDecision(decision);
}

export function stripDecisionMetadata(decision) {
  if (!decision || typeof decision !== "object") return decision;
  const { __deterministic, __source, __tier, ...publicDecision } = decision;
  return publicDecision;
}
