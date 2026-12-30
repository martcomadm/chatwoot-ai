// Casos que pasan a un asesor sin esperar a tener los datos: pide un asesor, reporta un pago o está molesto.
const norm = value => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

const HUMAN = [
  /\b(?:hablar|platicar|comunic\w*|contact\w*|pas[ae](?:me|nme)|atiend\w*|atender|conect\w*|transfier\w*|transferir\w*)\b.{0,25}\b(?:asesora?|ejecutiv[oa]|agente|persona|humano|alguien)\b/,
  /\b(?:quiero|quisiera|necesito|prefiero|me gustaria|deseo|ocupo|solicito|dame|hay)\s+(?:a\s+|con\s+)?(?:un\s+|una\s+|el\s+|la\s+|algun\s+)?(?:asesora?|ejecutiv[oa]|humano)\b/,
  /^(?:un |una )?(?:asesora?|ejecutiv[oa])(?: por favor)?[.!]*$/,
  /\b(?:llamame|llamenme|marcame|marquenme|me (?:pueden?|puedes|podrian?|podrias) (?:llamar|marcar)|(?:pueden?|puedes|podrian?|podrias) (?:llamar|marcar)me|que me (?:llamen|marquen|llame|marque)|una llamada)\b/,
  /\bhablenme\b(?! (?:de|sobre)\b)/,
];
const NOT_HUMAN = /\bno (?:quiero|necesito|ocupo|hace falta)\b.{0,30}\b(?:asesora?|ejecutiv[oa]|llam\w*|marquen)\b/;

// Pide que le llamen por teléfono.
const CALL = [
  /\b(?:llam(?:ame|eme|enme)|marcame|marque(?:me|nme)|(?:llamar|marcar)me|(?:me (?:pueden?|puedes|podrian?|podrias) |favor de )(?:llamar|marcar)(?:me)?|que me (?:llamen|marquen|llame|marque)|me (?:llamas|marcas))\b/,
  /\b(?:quiero|quisiera|necesito|prefiero|me gustaria|deseo|ocupo|solicito|agendar|programar|espero)\b.{0,15}\bllamada\b/,
  /\b(?:hablar|hablen|platicar|comunic\w*|contact\w*|atiend\w*|atender)\b.{0,25}\bpor (?:telefono|llamada)\b/,
];
const NOT_CALL = /\b(?:no (?:me (?:llam|marqu)\w*|(?:quiero|necesito|ocupo|hace falta|puedo)\b.{0,30}\b(?:llam\w*|marquen|telefono)))\b/;

const PAYMENT = [
  /\bya (?:pague|deposite|transferi)\b/,
  /\b(?:hice|realice|acabo de hacer|quedo|envie|mande|adjunto|envio|mando|paso)\b.{0,20}\b(?:pago|deposito|transferencia|comprobante)\b(?! de domicilio)/,
];

const UPSET = /\b(?:estoy (?:muy |bien )?(?:molest[oa]|enojad[oa])|me molesta|que molesto|pesim[oa] (?:servicio|atencion)|mal servicio|mala atencion|me estafaron|es una burla|perdida de tiempo|quiero (?:poner|levantar) una queja)\b/;

export const asksForCall = text => { const value = norm(text); return !NOT_CALL.test(value) && CALL.some(re => re.test(value)); };
export const asksForAdvisor = text => { const value = norm(text); return !NOT_HUMAN.test(value) && HUMAN.some(re => re.test(value)) || asksForCall(text); };
export const reportsPayment = text => PAYMENT.some(re => re.test(norm(text)));
export const isUpset = text => UPSET.test(norm(text));
