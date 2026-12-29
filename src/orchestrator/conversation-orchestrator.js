import { IMSS_UNINSURED_COSTS_TEXT, IMSS_EMERGENCY_TEXT } from "../knowledge/imss-costs.js";
import { CALL_OFFER_MARK } from "../core/human-request.js";
import { SCHEDULE_OFFER_MARK } from "../sales/scheduled-start.js";
import { INFONAVIT_CREDIT_PRICE_TEXT, INFONAVIT_CREDIT_PLAN2_TEXT, INFONAVIT_CREDIT_PAYMENT_TEXT } from '../sales/infonavit-credit.js';
import { effectivePlan } from '../sales/progressive-disclosure.js';
import { FACT_LOCKED_TYPES } from '../core/deterministic-decision-policy.js';

function norm(v){return String(v??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\bcotis/g,'cotiz').replace(/\bafil(?:ar|arme|arla|arlo)\b/g,m=>m.replace('afil','afili'));}

function isRequirementsQuestion(v){
  // 22-dic (#13509): "¿dónde se ubican las empresas en las que dan de alta…?" pregunta ubicación, no requisitos.
  if(/\b(?:donde|en donde)\s+(?:se\s+)?(?:ubican|ubica|estan|quedan)\b/.test(v)) return false;
  if(/\b(?:cumplo|ya cumplo|tengo|ya tengo) (?:con )?(?:los |todos los |los demas )?requisitos\b|\brequisitos los cumplo\b/.test(v)) return false;
  // "que nececito para los tramites" (10-nov: quedó con respuesta genérica).
  const cleaned=String(v||"").replace(/[¿?¡!.,;:()[\]{}]/g," ").replace(/\bne[csz]e[csz]it/g,"necesit").replace(/\btramites\b/g,"tramite").replace(/\s+/g," ").trim();
  const hasRequirements=/\brequisitos?\b/.test(cleaned);
  const hasDocuments=/\b(documentos?|documentacion|papeles?|papeleria)\b/.test(cleaned);
  if(/\bque (?:necesita|necesitas|ocupa|ocupas|requiere|requieres) que (?:le|te) (?:envie|mande|pase|de)\b/.test(cleaned)) return true;
  const askCue=/\b(que|cual|cuales|necesito|necesitas|necesitan|piden|solicitan|requieren|ocupo|hace falta|se necesita)\b/.test(cleaned);
  const processCue=/\b(iniciar|tramite|tramitar|afiliarme|alta|darme de alta|empezar)\b/.test(cleaned);
  // "k nesesitamos" / "¿qué necesito?" solo (caso real 21-oct).
  if(/^(?:y\s+)?que\s+(?:necesitamos|necesito|se necesita|necesitas|ocupas|ocupo|hace falta)$/.test(cleaned)) return true;
  const asksWhatIsNeeded=/\bque se necesita\b/.test(cleaned)||/\bque necesito\b/.test(cleaned)||/\bque hace falta\b/.test(cleaned);
  return (hasRequirements && askCue) || (hasDocuments && (askCue || processCue)) || (asksWhatIsNeeded && processCue);
}

export const OPERATIONAL_MODEL_ANSWER='Tu alta se realiza con una empresa y, además, contamos con una empresa de respaldo. Mientras realices tu pago mensual en tiempo y forma, no deberías tener ningún inconveniente con tu afiliación.';

// 9-nov: respaldo confirmado por MARTCOM.
export const SOCIAL_PROOF = 'Llevamos 5 años en el mercado y más de 5,000 clientes afiliados en toda la República; puedes ver las recomendaciones de nuestros clientes en nuestra página de Facebook, Consultoría en Afiliaciones Martcom.';
// Confirmado por la dirección (11-nov): el cliente no paga nada por adelantado.
export const PAY_AFTER = 'Y no pagas nada por adelantado: tu primer pago es hasta que tu alta ya aparece vigente ante el IMSS y tú mismo la compruebas en la app IMSS Digital o en tu clínica.';
const CALL_OFFER_TEXT = `¿${CALL_OFFER_MARK.charAt(0).toUpperCase()}${CALL_OFFER_MARK.slice(1)} unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.`;

export function detectDirectRequest(text){
  // 9-dic (#13024): los nombres de archivo que llegan como texto ("CSF LIC DE LA VEGA 2026.pdf",
  // "reporteSemanasCotizadas….pdf") no son lo que pregunta el cliente; recibió "no necesitas la CSF".
  const v=norm(String(text||"").replace(/^[^\n]*\.(?:pdf|jpe?g|png|heic|docx?|xlsx?)\s*$/gim," "));
  // 2-dic (#12637): "Mire, ¿le puedo mandar msj grabado?" recibió el resumen de planes y escribió "no me deja explicar nada".
  if(/\b(?:puedo|le puedo|te puedo|se puede|podria)\s+(?:mandar|enviar|mandarte|enviarte|mandarle|enviarle|grabar|grabarte|grabarle)\w*\s+(?:un\s+|una\s+)?(?:msj|mensaje|audio|nota)\s*(?:de voz|grabad[oa]|de audio)?\b|\b(?:mandar|enviar)\w*\s+(?:un\s+)?(?:audio|mensaje de voz|nota de voz|msj grabado|mensaje grabado)\b/.test(v) && !/\b(?:no|ya)\s+(?:te|le)?\s*(?:mande|envie)\b/.test(v)) return {type:'voice_note_ok',priority:'high',answerKey:'voice_note_ok'};
  // 2-dic (#12603, #12605, #12610, #12631): "Pero todavía estoy trabajando, quiero saber cuántas semanas tengo", "aún
  // cotizo", "sigo cotizando": recibían "¿hace cuánto dejaste de cotizar?" o la oferta del plan.
  if(/\b(?:todavia|aun|sigo|actualmente|ahorita)\s+(?:estoy\s+)?(?:trabajando|cotizando|cotizo|laborando|trabajo)\b|\bestoy (?:cotizando|trabajando) (?:en el (?:imss|seguro) )?actualmente\b|\bestoy (?:cotizando|trabajando|laborando) (?:hasta|asta) (?:el momento|ahorita|ahora|la fecha|hoy)\b|\bsiempre (?:he|e) cotizado\b|\b(?:todavia|aun|sigo|actualmente)\s+(?:cuento|tengo)\s+con\s+(?:el\s+)?(?:imss|seguro(?: social)?)\b|\bcotizo actualmente\b/.test(v) && !/\b(?:no|ya no)\s+(?:estoy|cotizo|trabajo|sigo)\b|\bdej[eo] de\b|\bme (?:despidieron|corrieron)\b|\bpor mi cuenta\b|\bno (?:tengo|cuento con)\b.{0,15}\b(?:seguro|imss)\b|\bsin (?:seguro|imss)\b|\b(?!(?:19|20)\d\d\b)\d{3,}\b|\b(?:diarios?|salario|sueldo)\b/.test(v)) return {type:'employed',priority:'high',answerKey:'employed',checkWeeks:/\bcuantas\b/.test(v)};
  // 10-nov: "Estaría bien ver tus testimonios", "¿qué respaldo tengo?", "¿tienen reseñas?".
  if(/\b(?:testimonios?|resenas?|opiniones|recomendaciones|referencias|comentarios de (?:clientes|otras personas))\b/.test(v) || /\bque respaldo (?:tengo|tienen|me dan|ofrecen)\b/.test(v)) return {type:'testimonials',priority:'high',answerKey:'testimonials'};
  // 9-nov (export 5 al 9-nov):
  // "Buenos días disculpe, de dónde o qué es martcom" (contestó la plantilla de seguimiento; recibió el Plan 1).
  if(/\b(?:que|quien|quienes)\s+(?:es|son)\s+(?:martcom|ustedes|esto)\b|\bque empresa es martcom\b|\bde donde o que es\b/.test(v)) return {type:'what_is_martcom',priority:'high',answerKey:'what_is_martcom'};
  // "Tengo enfermedad renal, ¿me podrían ayudar?" (recibió "¿Qué te interesa principalmente…?").
  if(/\b(?:tengo|padezco|me diagnosticaron|sufro de|estoy enferm[oa] de|soy)\s+(?:una\s+|un\s+)?(?:enf\w{1,3}medad\w*|enfermo|insuficiencia|diabet\w*|cancer|hipertens\w*|renal|dialisis|hemodialisis|tumor|lupus|artritis|vih|epilep\w*|cardiopat\w*|leucemia)\b/.test(v) && (/[?¿]/.test(String(text||''))||/\b(?:ayudar|ayudan|ayuda|atender|atienden|atiende|cubre|cubren|puedo|aplica|sirve|me sirve)\b/.test(v))) return {type:'preexisting',priority:'high',answerKey:'preexisting'};
  // "Si, pero necesito enviarle mis semanas" (recibió "¿Tienes alguna duda sobre el Plan 1…?").
  if(/\b(?:enviar|enviarle|mandar|mandarle|compartir|compartirle)(?:le|te)?\s+(?:mis|el|la|mi)\s+(?:semanas|reporte de semanas|constancia de semanas|historial)\b/.test(v) && !/\bissste\b/.test(v)) return {type:'send_weeks',priority:'high',answerKey:'send_weeks'};
  // "Debo actualizar datos primero / mi nombre y mi fecha de nacimiento, todo estuvo mal" (tres respuestas genéricas).
  // "Soy jubilado desde 2014 pero mi pensión salió muy baja… justicia" (13-nov, #11717 recibió el Plan 1).
  if(/\b(?:soy|estoy|ya estoy|ya soy|me)\s+(?:jubilad[oa]|pensionad[oa]|pensione|jubile)\b/.test(v)&&/\b(?:baja|poca|poco|aumentar|subir|justicia|no me (?:tomaron|reconocieron|contaron)|me falt\w+|incorrect\w*|mal calculad\w*|revision|revisen|corregir)\b/.test(v)) return {type:'pension_already_granted',priority:'high',answerKey:'pension_already_granted'};
  // 13-nov: "Ahorita no puedo atender… ¿qué horario manejan?" (#11697 recibió los dos planes).
  if(/\b(?:que|cual(?:es)?|en que)\s+(?:es\s+(?:el|su)\s+)?horarios?\b|\bhorarios?\s+(?:de atencion|que manejan|manejan|tienen|atienden)\b|\ba que horas?\s+(?:atienden|abren|cierran|trabajan|los puedo|les puedo)\b/.test(v)) return {type:'business_hours',priority:'high',answerKey:'business_hours'};
  // "En el plan 2 las aportaciones infonavit y afore son completas o parciales?" (#11672 recibió el plan otra vez).
  if(/\b(?:aportacion(?:es)?|afore|infonavit)\b.{0,40}\b(?:completas?|parciales?|totales?|al cien|100)\b/.test(v)) return {type:'plan_2_contributions',priority:'high',answerKey:'plan_2_contributions'};
  // "En el plan 2, ¿el cliente sí puede solicitar un crédito de Infonavit?" (#11672).
  if(/\b(?:puede|puedo|podre|podria|podra|se puede|alcanzo|alcanzaria)\b.{0,30}\b(?:solicitar|sacar|pedir|tramitar|obtener|ejercer)\b.{0,25}\bcredito\b|\bcredito\b.{0,20}\binfonavit\b.{0,30}\b(?:con este plan|con el plan|si puedo|se puede)\b/.test(v) && !/\b(?:tengo|traigo|pago|estoy pagando|ya tengo)\s+(?:un\s+)?credito\b/.test(v)) return {type:'infonavit_credit_eligibility',priority:'high',answerKey:'infonavit_credit_eligibility'};
  // "Necesito recuperar mi estado de afore" (#11277 recibió el Plan 2).
  if(/\bestado\s+(?:de\s+)?(?:cuenta\s+(?:de\s+)?)?(?:mi\s+|la\s+)?afore\b|\brecuperar\s+(?:mi\s+)?(?:la\s+)?(?:afore|cuenta de (?:mi )?afore)\b|\b(?:en que|cual es mi|saber (?:cual es )?mi)\s+afore\b/.test(v)) return {type:'afore_statement',priority:'high',answerKey:'afore_statement'};
  // 12-nov: "Costo de la asesoría" (#11645 recibió la lista de precios): la asesoría es gratis.
  if(/\b(?:costo|cuesta|cobran|cobra|precio|pagar|pago)\b.{0,25}\b(?:asesoria|asesorias|orientacion|revision de mi caso|revisar mi caso)\b|\b(?:asesoria|orientacion|revision)\b.{0,20}\b(?:tiene (?:algun )?costo|cuesta|cobran|es gratis|es gratuita|tiene precio)\b/.test(v)) return {type:'advice_cost',priority:'high',answerKey:'advice_cost'};
  // "Quiero retirar mi afore", "retiro por desempleo" (12-nov, #11671: se le vendió el Plan 2).
  // 30-nov (#12400, confirmado por Dirección): ¿el retiro por desempleo afecta mi pensión? Sí: descuenta semanas.
  // Va antes de la Modalidad 40 y del retiro de AFORE (el cliente lo preguntó tres veces y recibió otra cosa).
  if(/\bdesempleo\b/.test(v) && /\b(?:afecta\w*|quita\w*|descuent\w*|desconta\w*|pierdo|perder|resta\w*|debo)\b/.test(v) && /\b(?:semanas?|pension)\b/.test(v)) return {type:'unemployment_withdrawal',priority:'high',answerKey:'unemployment_withdrawal'};
  // 3-dic (#12698): "tenía 515 semanas pero retiré 17,000 pesos por desempleo" (lo cuenta, no pregunta): se le avisa igual.
  // 9-dic (#13012): "yo tenía más semanas pero pedí apoyo por desempleo y bajaron… ¿cómo puedo recuperarlas?".
  if(/\b(?:pedi|solicite|saque|cobre|tramite|me dieron|retire)\b.{0,25}\b(?:apoyo|ayuda|retiro|dinero)\b.{0,10}\bpor\s+desempleo\b/.test(v) && /\b(?:semanas?|bajaron|recuperar\w*|me quitaron|descontaron)\b/.test(v)) return {type:'unemployment_withdrawal',priority:'high',answerKey:'unemployment_withdrawal',narrative:true,recover:/\brecuper\w*\b/.test(v)};
  // 16-dic (#13174): "Solo coticé 8 años, hice 2 retiros por desempleo" (sin decir "semanas").
  if(/\bhice\s+(?:\d+|un|uno|dos|tres|varios|unos)\s+retiros?\s+(?:parcial(?:es)?\s+)?por\s+desempleo\b/.test(v)) return {type:'unemployment_withdrawal',priority:'high',answerKey:'unemployment_withdrawal',narrative:true};
  if(!/[?¿]/.test(String(text)) && /\b(?:retire|saque|cobre|me dieron|hice (?:un |el )?retiro)\b.{0,50}\bdesempleo\b|\bdesempleo\b.{0,30}\b(?:retire|saque|cobre|me dieron)\b/.test(v) && /\b(?:semanas?|pension\w*)\b/.test(v)) return {type:'unemployment_withdrawal',priority:'high',answerKey:'unemployment_withdrawal',narrative:true};
  // 4-dic (#12715): "¿puedo sacar el fondo de Infonavit?" recibió la recomendación del Plan 2.
  if(/\b(?:retirar|sacar|cobrar|retiro)\s+(?:de\s+)?(?:mi\s+|el\s+|la\s+|lo de\s+)?(?:fondo|ahorro|ahorros|dinero|saldo|subcuenta)\s+(?:de\s+(?:vivienda\s+(?:del?\s+)?)?|del\s+)(?:mi\s+|el\s+)?infonavit\b|\b(?:retirar|sacar|cobrar)\s+(?:mi\s+|el\s+)?infonavit\b/.test(v)) return {type:'infonavit_withdrawal',priority:'high',answerKey:'infonavit_withdrawal'};
  if(/\b(?:retirar|sacar|cobrar|retiro\s+del?|retiro\s+de)[\s.]+(?:mi\s+|el\s+|la\s+|lo de\s+|dinero de\s+(?:mi\s+|la\s+)?)?afore\b|\bretiro\s+(?:parcial\s+)?(?:por|de)\s+desempleo\b|\b(?:dinero|ahorro|ahorros)\s+de\s+(?:mi|la)\s+afore\b/.test(v)
    // 8-dic (#12900, #12911): "retirar lo máximo posible de mi Afore", "quiero ver qué me toca de mi afore".
    ||/\b(?:retirar|sacar|cobrar)\b.{0,30}\bde\s+(?:mi|la)\s+afore\b|\b(?:que|lo que)\s+me\s+(?:toca|corresponde)\s+de\s+(?:mi\s+|la\s+)?afore\b/.test(v)) return {type:'afore_withdrawal',priority:'high',answerKey:'afore_withdrawal'};
  // "Pagando este plan ya no pagaría el Infonavit aparte, ¿cierto?" (12-nov, #11630).
  if(/\b(?:ya no|no)\s+(?:pagaria|pagare|tendria que pagar|pago|pagariamos)\s+(?:el\s+|mi\s+|lo del\s+)?(?:credito\s+(?:de(?:l)?\s+)?)?infonavit\b|\binfonavit\b.{0,25}\b(?:a parte|aparte|por separado)\b|\b(?:con este plan|el plan (?:1|uno))\b.{0,40}\b(?:pag\w*)\b.{0,20}\binfonavit\b/.test(v)) return {type:'credit_payment',priority:'high',answerKey:'credit_payment'};
  // "En mi número había un error" (12-nov, #11534: recibió "¿tienes alta activa?").
  if(/\b(?:error|herror|equivocacion)\b.{0,25}\b(?:numero|nss|curp|nombre|datos|registro)\b|\b(?:mi\s+)?(?:numero de seguro|numero|nss|curp)\b.{0,25}\b(?:error|herror|esta mal|viene mal|tiene un error)\b/.test(v.replace(/\ba?via\b/g,'habia'))) return {type:'data_correction',priority:'high',answerKey:'data_correction'};
  if(/\b(?:actualizar|corregir|correccion|cambiar|arreglar|modificar)\s+(?:mis\s+|los\s+|mi\s+)?(?:datos|nombre|fecha de nac\w*|curp)\b|\b(?:datos|nombre|fecha de nac\w*)\b.{0,30}\b(?:estan? mal|estuvo mal|estubo mal|esta incorrect\w*|equivocad\w*)\b/.test(v.replace(/[.,;:]+/g,' ').replace(/\s+/g,' '))) return {type:'data_correction',priority:'high',answerKey:'data_correction'};
  // 6-nov (export 5 y 6-nov):
  // "Cómo los contacto / Para afiliarme con ustedes" recibió "Cuando puedas, escríbeme…".
  if(/\bcomo\s+(?:los|les|le|te|lo)\s+contacto\b|\bcomo\s+(?:me\s+)?(?:afilio|inscribo|registro|doy de alta)\s+con\s+ustedes\b|\bpara\s+afiliarme\s+con\s+ustedes\b/.test(v) && !/\baparte de aqui\b|\b(?:telefono|numero|llamar|oficina)\b/.test(v)) return {type:'how_to_start',priority:'high',answerKey:'how_to_start'};
  // "¿A dónde los contacto aparte de aquí?", "¿tienen teléfono?": todo es por aquí, y se ofrece la llamada.
  // ── 11-nov (export 10 al 11-nov) ──
  // "¿Cuánto queda la pensión?", "primero me gustaría saber cuánto quedaría mi pensión" (recibió tres veces los planes).
  if(/\bcuanto\b.{0,30}\b(?:queda|quedaria|seria|sera|me (?:dan|darian|daran|tocaria|toca|quedaria|pagarian)|recibiria|sale|saldria|apoyaria)\b.{0,30}\bpension\b|\bpension\b.{0,30}\bcuanto (?:queda|quedaria|seria|me (?:dan|darian|tocaria))\b|\b(?:monto|cantidad) (?:de|que (?:me )?(?:queda|quedaria) de) (?:la |mi )?pension\b|\bde cuanto (?:seria|es|quedaria|sale|me queda) (?:la|mi) pension\b/.test(v)) return {type:'pension_amount',priority:'high',answerKey:'pension_amount'};
  // 23-nov (#12224): "Yo quería saber si cto tengo en afore" recibió la recomendación del Plan 2.
  if(/\b(?:cuanto|cto|cuanto dinero|que saldo)\s+(?:tengo|hay|traigo)\s+(?:en|de)\s+(?:mi\s+|la\s+)?afore\b|\bsaldo (?:de|en) (?:mi |la )?afore\b|\bconsultar (?:mi |la )?afore\b/.test(v)) return {type:'afore_balance',priority:'high',answerKey:'afore_balance'};
  // ── 23-nov (export 19 al 23-nov) ──
  // "Con esos 1100 ¿cuánto ganaría al mes?", "¿cuánto recibiría?" (recibió "el pago es mensual").
  if(/\bcuanto (?:c |se |me )?(?:ganaria|recibiria|me tocaria|me darian|me pagarian|cobraria)\b(?!.{0,20}\b(?:ustedes|martcom)\b)/.test(v)) return {type:'pension_general',priority:'high',answerKey:'pension_general'};
  // "¿Cuánto tiempo tengo que pagar?", "¿por cuántos meses?", "tengo que pagar por aproximadamente 7 años, ¿verdad?",
  // "eso es para el primer mes, ¿y cómo funciona con los sucesivos?" (todas recibían "Sí, el pago es mensual…").
  if(/\b(?:por|durante) cuanto tiempo\b.{0,25}\bpag|\bcuanto tiempo (?:tengo|tendria|debo|hay|tendre|voy a tener) que (?:pagar|estar pagando|seguir pagando)\b|\bpor cuantos (?:meses|anos)\b|\b(?:tengo|tendria|hay) que pagar (?:por|durante) (?:aproximadamente |aprox |como |unos |mas o menos )?\d+ (?:anos|meses)\b|\b(?:los|con los) (?:siguientes|sucesivos) meses\b|\bcon los (?:siguientes|sucesivos)\b|\bhasta cuando (?:tengo|hay|debo|tendria) que pagar\b/.test(v)) return {type:'payment_duration',priority:'high',answerKey:'payment_duration'};
  // "¿Cuántas semanas tiene un año?" (recibió la recomendación del plan).
  if(/\bcuantas semanas (?:tiene|son|trae) (?:un|el) ano\b|\bun ano (?:cuantas semanas|son cuantas semanas)\b/.test(v)) return {type:'weeks_per_year',priority:'high',answerKey:'weeks_per_year'};
  // "¿Cuánto tiempo dura este pago mensual? ¿Un año, dos, tres o cuánto?" (recibió dos veces "el pago es mensual").
  if(/\bcuanto tiempo (?:dura|duran|es|son|seria|se paga|hay que pagar)\b.{0,30}\b(?:pago|pagos|mensualidad|mensual)\b|\b(?:pago|pagos|mensualidad)\b.{0,40}\b(?:un ano|dos anos|para siempre|por siempre|de por vida|indefinid\w*|cuantos (?:meses|anos))\b|\bun ano,? dos,? (?:tres )?o cuanto\b|\b(?:por|durante) cuantos (?:meses|anos) (?:se paga|hay que pagar|tengo que pagar|pagaria)\b/.test(v)) return {type:'payment_duration',priority:'high',answerKey:'payment_duration'};
  // "¿Me podría dar una cita para ir a su oficina?", "Me gustaría visitarlos en su empresa" (se le repitió la ubicación o
  // pasó a una persona y el cliente se fue: "voy a hacer mi trámite aquí en Puebla").
  if(/\b(?:una )?cita\b.{0,30}\b(?:oficinas?|ir|acudir|verlos|platicar|empresa)\b|\bvisitar(?:los|les|las)?\b|\b(?:ir|acudir|pasar|presentarme|ir a verlos)\s+(?:a|en)\s+(?:su|sus|la|las|tu|tus)\s+(?:oficinas?|empresa|instalaciones|sucursal)\b|\b(?:en persona|presencial\w*|personalmente)\b.{0,30}\b(?:tramite|atien\w*|ir|puedo|se puede|hacer)\b|\b(?:iriamos|iria|ir) a una entrevista\b/.test(v) && !/\bclinica\b|\bimss me dio cita\b|\btengo cita\b/.test(v)) return {type:'office_visit',priority:'high',answerKey:'office_visit'};
  // Empresa que pregunta por sus trabajadores o por factura (caso real 10-nov: "costo por trabajador… ¿ustedes me facturarían?").
  if(/\b(?:costo|precio|cuanto)\b.{0,20}\bpor (?:trabajador|empleado|persona)\b|\b(?:mis|nuestros|los|varios|\d+) (?:trabajadores|empleados)\b|\btrabajadores eventuales\b/.test(v) && !/\b(?:beneficios? de (?:un )?trabajador|como trabajador)\b/.test(v)) return {type:'company_workers',priority:'high',answerKey:'company_workers'};
  if(/\bfactur\w*\b/.test(v)) return {type:'invoice',priority:'high',answerKey:'invoice'};
  // "Yo marco, ¿a qué número?", "Déjeme su núm. de tel."
  if(/\b(?:yo|nosotros)\s+(?:les\s+|le\s+|te\s+)?(?:marco|llamo|marcamos|llamamos)\b|\b(?:y|ahorita|luego|al rato|en un momento|mas tarde)?\s*(?:le|les|te)\s+(?:marco|llamo|hablo por telefono)\b|\ba que (?:numero|num|telefono|tel)\b.{0,15}\b(?:marco|llamo|hablo|me comunico)\b|\b(?:dejeme|deme|dame|pasame|paseme|me deja|me das|me da)\s+(?:su|un|el|tu)\s+(?:num\w*|tel\w*)\b/.test(v) && !/\bnss\b|\bseguro social\b/.test(v)) return {type:'contact_channels',priority:'high',answerKey:'contact_channels'};
  // "¿Tendré un patrón? ¿Cómo se genera el registro?", "¿Qué figura de afiliación sería?"
  if(/\btendr(?:e|ia) (?:un |algun )?patron\b|\bfigura de (?:afiliacion|registro|alta)\b|\bcomo (?:es|seria|se genera|se hace|queda|quedaria) (?:el|mi) registro\b|\bcon ?que empresa (?:quedo|quedare|quedaria|me (?:registran|dan de alta))\b|\bbajo que (?:regimen|modalidad|figura)\b|\bcon que (?:tipo de )?empresas? (?:afilian|me afilian|dan de alta|me dan de alta|registran|me registran|trabajan)\b/.test(v) && !/\b(?:estaf\w*|fraude)\b/.test(v)) return {type:'company_name',priority:'high',answerKey:'registration_how'};
  if(/\b(?:a\s+)?donde\s+(?:los|les|le|te)\s+(?:contacto|llamo|marco|busco)\b|\baparte de (?:aqui|este (?:chat|medio|whats\w*))\b|\b(?:tienen|tiene|me das|me da|me pasas|cual es)\s+(?:un\s+|su\s+|el\s+)?(?:telefono|numero)\s+(?:para\s+)?(?:llamar|de contacto|fijo|de oficina|donde (?:llamar|marcar))\b/.test(v)) return {type:'contact_channels',priority:'high',answerKey:'contact_channels'};
  // "Que seguridad tengo que no me dan de baja después de pagar?" (quedó con respuesta genérica).
  if(/\b(?:que|cual|cuanta)\s+(?:seguridad|garantia|certeza)\b.{0,50}\b(?:baja|bajas|quiten|cancel\w*|desaparec\w*)\b|\bme\s+(?:van a\s+)?(?:dan|den|daran|quitan|quiten)\s+de\s+baja\b.{0,40}\bpag\w*|\bdespues de pagar\b.{0,40}\bbaja\b/.test(v)) return {type:'drop_guarantee',priority:'high',answerKey:'drop_guarantee'};
  // "Necesito sacar situación fiscal, no la tengo / aunque sea ama de casa" (quedó con respuesta genérica).
  if(/\b(?:constancia|situacion fiscal|csf)\b/.test(v) && /\b(?:no la tengo|no tengo|necesito|nececito|nesecito|ocupo|sacar|tramitar|sacarla|ama de casa|no trabajo|desempleada?)\b/.test(v) && !/\b(?:que|cuales)\s+(?:documentos|papeles|requisitos)\b/.test(v)) return {type:'tax_certificate',priority:'high',answerKey:'tax_certificate'};
  // "¿Cómo se haría si todavía tengo vigente diciembre?", "me termina el 30 de nov, ¿cuándo pago para que siga?":
  // ya tiene servicio con otro gestor. Se le ofrece programar el alta para cuando termine (sin quedarse sin servicio).
  if(/\b(?:todavia|aun|ya)\s+(?:tengo|cuento con|estoy|sigo)\b.{0,40}\b(?:vigente|vigencia|cubiert[oa]|pagad[oa]|activ[oa]|inscrit[oa]|inscripcion)\b|\b(?:se\s+(?:me\s+)?vence\w*|se\s+(?:me\s+)?termina\w*|me\s+termina|vence\w*|terminan?)\b.{0,30}\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|ene|nov|dic|fin de mes|el mes)\b/.test(v) && (/[?¿❓]/.test(String(text||''))||/\b(?:como|cuando|que pasa|se puede|puedo|tendria|haria|hago)\b/.test(v)) && !/\b(?:credito|infonavit|incapacidad|pension)\b/.test(v)) return {type:'still_covered',priority:'high',answerKey:'still_covered'};
  // "Para sus servicios hay pago aparte" (recibió "el Plan 2 es el que mejor se ajusta").
  if(/\b(?:hay|es|seria|tiene|cobran|se paga)\s+(?:un\s+|algun\s+)?(?:pago|cobro|costo|cargo)?\s*(?:aparte|extra|adicional)\b|\b(?:pago|cobro|costo)\s+(?:aparte|extra|adicional)\b|\bhay que pagar algo mas\b|\b(?:aparte|a parte|ademas)\s+de\s+(?:la|las|su|tu)\s+mensualidad(?:es)?\b|\bpor\s+(?:darme|darnos|darlo|darla|dar)\s+de\s+alta\b.{0,45}\b(?:costo|cobr\w*|pag\w*|cuanto|cubrir)\b|\b(?:costo|cobr\w*|cuanto)\b.{0,45}\bpor\s+(?:darme|darnos|dar)\s+de\s+alta\b|\b(?:cuanto|que)\s+(?:cobran|cobras|cobra)\s+(?:por|de)\s+(?:hacer\s+|realizar\s+)?(?:el\s+)?(?:tramite|apoyarme|ayudarme|ese movimiento|el movimiento)\b/.test(v)) return {type:'fees',priority:'high',answerKey:'fees'};
  // "Debo aportar $1,100 al mes y con eso cubre el servicio médico y aporte al afore?" (caso real 4-nov: le
  // repitieron los precios). El Plan 1 no aporta a AFORE: se le dice claro y se le ofrece el Plan 2.
  if(/\b(?:1[,.]?100|mil cien|plan\s*(?:1|uno))\b.{0,80}\b(?:afore|infonavit)\b|\b(?:afore|infonavit)\b.{0,60}\b(?:1[,.]?100|mil cien|plan\s*(?:1|uno))\b/.test(v) && /[?¿]|\b(?:cubre|incluye|aporta|aporte|entra|tambien|verdad|viene)\b/.test(String(text||'').toLowerCase()) && !/\bno\s+(?:aporta|incluye|tiene|da|cubre|contempla|maneja)\b/.test(v) && !/\b(?:1[,.]?500|plan\s*(?:2|dos))\b/.test(v)) return {type:'plan1_afore_question',priority:'high',answerKey:'plan1_afore_question'};
  // "El plan 1 también es con la continuación de semanas, verdad?" (caso real 4-nov, quedó sin respuesta).
  if(/\bplan\s*(?:1|uno)\b.{0,50}\b(?:semanas|cotiza\w*|servicio medico)\b/.test(v) && /[?¿]|\b(?:verdad|tambien|cierto|incluye)\b/.test(String(text||'').toLowerCase()) && !/\b(?:afore|infonavit|plan\s*(?:2|dos)|cuanto|costo|precio)\b/.test(v)) return {type:'plan1_confirm',priority:'high',answerKey:'plan1_confirm'};
  // "Y los pagos al IMSS lo haría yo directo al seguro" (caso real 2-nov: recibió "¿Hay algo más en lo que te pueda ayudar?").
  // 18-nov (#11656): "el pago q se tiene q hacer al IMSS mensual cuánto sería", "las cuotas que se pagan al IMSS".
  if(/\b(?:pago|pagos|pagar|cuotas?|cantidades)\b[^.?]{0,35}\b(?:al|del)\s+imss\b/.test(v)) return {type:'pay_to_imss',priority:'high',answerKey:'pay_to_imss'};
  // 29-dic (#13922, #13832): "¿cómo cobran sus honorarios?" / "¿son honorarios?" recibían otra vez la lista de precios;
  // se contesta que los honorarios son la mensualidad (sin cuota aparte).
  if(/\b(?:como|de que forma|cuando)\s+(?:cobran|cobras|se cobran)\s+(?:sus\s+|los\s+)?honorarios\b|^\W*(?:y\s+)?(?:son|es|serian|seria)\s+(?:sus\s+|los\s+)?honorarios\b/.test(v)) return {type:'fees',priority:'high',answerKey:'fees'};
  // 29-dic (#13928): "¿ya pagando la mensualidad no necesito trabajar?" recibía "sí, el pago es mensual".
  if(/\b(?:no\s+(?:necesito|necesitaria|tengo que|tendria que|debo)\s+(?:trabajar|tener (?:un |otro )?trabajo)|no hay necesidad (?:de|d) (?:que|q) (?:yo )?trabaje|como si estuviera (?:trabajando|trabjando)|(?:tengo|necesito) que (?:estar )?trabaj\w* (?:en|para) (?:la|su) empresa)\b/.test(v)) return {type:'no_need_to_work',priority:'high',answerKey:'no_need_to_work'};
  // 29-dic (#13827): "¿cómo me darían de alta?" se quedaba sin respuesta.
  if(/\bcomo\s+(?:me|lo|la|nos)\s+(?:darian|darias|dan|das|daran|van a dar)\s+de\s+alta\b/.test(v)) return {type:'how_to_start',priority:'high',answerKey:'how_to_start'};
  if(/\b(?:pagos?|pagar|pagaria|pago|cuotas?|aportaciones)\b.{0,40}\bdirect\w*\s+(?:al?\s+)?(?:el\s+)?(?:imss|seguro)\b|\b(?:pagos?|cuotas?)\s+(?:al|del)\s+(?:imss|seguro)\b.{0,40}\b(?:yo|direct\w*|ustedes|quien)\b/.test(v)) return {type:'pay_to_imss',priority:'high',answerKey:'pay_to_imss'};
  // 7-dic (#12875, regla confirmada por el equipo): quien tiene su pensión en trámite debe seguir dado de baja; si se
  // le da de alta se reactiva su registro y puede perder el trámite. No se le ofrece afiliarse.
  if(/\b(?:estoy|ando|me encuentro|voy a estar)\s+(?:solicitando|tramitando|gestionando|esperando|en tramite de|en espera de|en proceso de)\s+(?:mi|la)\s+pension\b|\bmi pension\s+(?:esta|sigue|va)?\s*en\s+(?:tramite|proceso|espera)\b|\b(?:hasta|asta)\s+que\s+(?:me\s+)?(?:llegue|salga|den|autoricen|resuelvan)\s+(?:mi|la)\s+pension\b|\bno debo (?:de )?estar trabajando\b.{0,40}\bpension\b/.test(v)
    // 14-dic (#13165): "Estoy esperando mi resolución de pencion".
    || /\b(?:esperando|espera de|en espera de|me falta|falta)\s+(?:mi|la)\s+resolucion\s+(?:de|del?)\s+(?:mi\s+|la\s+)?pen[sc]ion\b|\bmi\s+pen[sc]ion\s+(?:esta|sigue|va)?\s*en\s+(?:tramite|proceso|espera)\b|\b(?:estoy|ando)\s+(?:esperando|tramitando|solicitando)\s+(?:mi|la)\s+pencion\b/.test(v)) return {type:'pension_in_process',priority:'high',answerKey:'pension_in_process'};
  // 7-dic (#12829): "Quiero saber si tengo afore" recibió la pregunta de qué busca.
  // 8-dic (#12924): "Pero yo no tengo afore ni infonabit" al ver los planes: cree que es requisito.
  if(/^(?:pero\s+|es que\s+|y\s+)?(?:yo\s+)?no (?:tengo|cuento con)\s+(?:ni\s+)?(?:afore|infonavit)\s+(?:ni|o|y)\s+(?:tampoco\s+)?(?:afore|infonavit)\b/.test(v)) return {type:'no_afore_needed',priority:'high',answerKey:'no_afore_needed'};
  if(/\b(?:saber|ver|checar|consultar|como se|como saber)\s+(?:si\s+)?(?:tengo|hay|existe)\s+(?:una\s+|mi\s+)?afore\b|\ben (?:que|cual) afore (?:estoy|me tienen|esta mi dinero)\b|\bno se (?:si tengo|cual es mi|en que) afore\b/.test(v)) return {type:'afore_lookup',priority:'high',answerKey:'afore_lookup'};
  // 7-dic (#12863): "ya tiene 4 meses que no me dan mi pensión" recibió "eso depende de tu caso".
  if(/\bpension\w*\b.{0,60}\bno me (?:la |lo )?(?:dan|pagan|depositan|han dado|han pagado|han depositado|llega|ha llegado)\b|\bno me (?:dan|pagan|depositan|han dado|han pagado|han depositado|llega|ha llegado)\s+(?:mi|la)\s+pension\b/.test(v)) return {type:'pension_not_paid',priority:'high',answerKey:'pension_not_paid'};
  // 7-dic (#12883): "No gracias, pensé que así podía arreglar mi pensión con las semanas que tengo".
  if(/\b(?:pense|crei|pensaba|creia)\s+(?:que|k|q)\s+(?:asi\s+)?(?:podia|se podia|podria|iba a poder)\s+(?:arreglar|tramitar|sacar|resolver|conseguir)\s+(?:mi|la)\s+pension\b/.test(v)) return {type:'pension_purpose',priority:'high',answerKey:'pension_purpose'};
  // 3-dic (#12689): "Disculpas, creí que era para pensiones" se despidió; el servicio sí es para sumar semanas rumbo a su pensión.
  if(/\b(?:crei|pense|pensaba|creia)\s+que\s+(?:era|eran|es|seria)\s+(?:para|de|sobre)\s+(?:(?:la|las|mi|su|el tramite de)\s+)?(?:pension\w*|jubila\w*)\b/.test(v)) return {type:'pension_purpose',priority:'high',answerKey:'pension_purpose'};
  if(/\b(como (?:dices que )?te llamas|como te llamas|cual es tu nombre|quien eres|con quien hablo|con quien tengo el gusto)\b/.test(v)) return {type:'identity',priority:'high',answerKey:'identity'};
  // "¿De MARTCOM qué me puedes informar?", "háblame de ustedes", "¿quiénes son?" (23-nov: recibió otra vez el saludo).
  if(/\b(?:de|sobre) (?:martcom|ustedes|la empresa)\b.{0,30}\b(?:informar|informas|saber|decir|contar|platicar)\b|\b(?:hablame|cuentame|platicame|digame|dime) (?:un poco )?(?:de|sobre) ustedes\b|\bquienes son\b|\bque es martcom\b/.test(v)) return {type:'about_us',priority:'high',answerKey:'about_us'};
  // "¿Cuánto sale con 700 de salario diario?", "ahorita cotizo con 500 diarios" (recibían solo los precios).
  if(/\b(?:con|de)\s+\$?\s*(?:[5-9]\d\d|[1-9]\d{3})\s+(?:pesos\s+)?(?:de\s+)?(?:salario|sueldo|diarios?)\b|\b(?:salario|sueldo)\s+(?:diario\s+)?(?:de|con)\s+\$?\s*(?:[5-9]\d\d|[1-9]\d{3})\b|\b(?:[2-9]|dos|tres|cuatro|cinco) (?:salarios|sueldos) minimos\b/.test(v)) return {type:'higher_salary',priority:'high',answerKey:'higher_salary'};
  // Proveedores que ofrecen su servicio ("ofrezco la siguiente plataforma… costo $350", caso real 26-oct).
  if(/\b(?:ofrezco|ofrecemos|vendo|vendemos)\b.{0,40}\b(?:plataforma|servicio de|sistema|documentos|tramites)\b|\bcosto de la plataforma\b|\bcuento con referencias\b/.test(v)) return {type:'b2b',priority:'critical',answerKey:'b2b'};
  // Confirmado 27-oct: ISSSTE, portabilidad y afiliación voluntaria no los explica Mia (pueden generar controversia).
  if(/\bportabilidad\b|\b(?:afiliacion|incorporacion|inscripcion|aseguramiento)\s+voluntari\w*\b|\bissste\b.{0,60}\b(?:pasar|sumar|juntar|transferir|traspas\w*|portar|semanas|cotizacion\w*|combinar)\b|\b(?:pasar|sumar|juntar|transferir|traspas\w*|combinar)\b.{0,60}\bissste\b/.test(v)) return {type:'advisor_topic',priority:'high',answerKey:'advisor_topic'};
  // "Hay otro monto q supere este salario", "quisiera cotizar con 22 UMAS" (26-oct). Confirmado 27-oct: solo dos
  // planes con $480; si pide un salario más alto, se le ofrece un asesor.
  if(/\b(?:otro|otra|mayor|mas alto|mas alta|superior)\s+(?:monto|salario|sueldo|cantidad)\b|\b(?:monto|salario|sueldo)\s+(?:mas alto|mayor|superior)\b|\bsupere\w*\s+(?:este|ese|el)\s+(?:salario|sueldo|monto)\b|\bcotizar\w*\s+con\s+(?:\d+\s+)?umas?\b|\b\d+\s+umas?\b|\btabulador\b|\bsalario\s+(?:de|diario de)\s+\$?\s*(?:[5-9]\d\d|1\d{3})\b|\b(?:salario|sueldo)\b.{0,40}\$\s*(?:\d{1,2}[,.]\d{3}|[5-9]\d{2}|[1-9]\d{3})\b|\b(?:baja|bajaria|reduce|reduciria|disminuye)\s+(?:mi|el)\s+(?:salario|sueldo)\b/.test(v)
    // 10-dic (#13018): "un sueldo diario… más que no sea de los 480, mínimo que sea de 800 o 1000 pesos".
    ||(/\b(?:salario|sueldo)\b/.test(v)&&/\b(?:minimo|al menos|aunque sea|que sea)\s+(?:que sea\s+)?de\s+\$?\s*(?:[5-9]\d\d|[1-9]\d{3})\b|\bmas que no sea de (?:los )?\$?\s*480\b/.test(v))) return {type:'higher_salary',priority:'high',answerKey:'higher_salary'};
  // "¿Existe alguna limitación respecto a enfermedades?", "en la modalidad 10 hay enfermedades que no aplican el primer año"
  // (caso real 27-oct). Confirmado 27-oct: no hay ningún problema con enfermedades preexistentes.
  if(/\bpreexistent\w*\b|\b(?:limitacion\w*|restriccion\w*|excepcion\w*|exclusion\w*|periodo de espera|tiempo de espera)\b.{0,40}\b(?:enfermedad\w*|padecimiento\w*)\b|\b(?:enfermedad\w*|padecimiento\w*)\b.{0,50}\b(?:no (?:aplican|cubre\w*|atiende\w*)|primer ano|ya tengo|que ya tenga|cronic\w*)\b/.test(v)) return {type:'preexisting',priority:'high',answerKey:'preexisting'};
  // "Elementos para demostrar que no es una simulación (nómina, contrato, domicilio del patrón)", "necesito estar dos años
  // con la misma empresa" (caso real 27-oct). Confirmado 27-oct: no es posible, eso aplica para quien labora de forma normal.
  if(/\bsimulacion\b|\bestabilidad laboral\b|\b(?:demostrar|comprobar|acreditar)\b.{0,40}\b(?:relacion laboral|que trabajo|nomina|contrato|patron)\b|\b(?:contrato|domicilio del patron|recibos? de nomina)\b.{0,40}\b(?:patron|empresa|estabilidad)\b|\b(?:dos|2|un|1|tres|3|varios)\s+(?:anos?)\b.{0,25}\b(?:misma empresa|mismo patron)\b|\b(?:misma empresa|mismo patron)\b.{0,40}\b(?:dos|2|un|1|tres|3|varios)\s+anos?\b|\bpor lo menos un ano\b(?!.{0,40}\b(?:pension\w*|presionarme|jubil\w*|ley 73|vigente|cotizar)\b)(?=.{0,40}\b(?:empresa|patron|contrato|misma|trabaj\w*)\b)/.test(v)) return {type:'employment_proof',priority:'high',answerKey:'employment_proof'};
  // Trabajó en gobierno/dependencia y pregunta si cuenta o si cambia su trámite (casos reales 27 y 28-oct):
  // como ISSSTE y portabilidad, lo revisa un asesor (confirmado 27-oct: Mia no lo explica).
  if(/\b(?:gobierno|dependencia|issste|pensiones del estado|policia federal|pemex|cfe|magisterio)\b.{0,90}\b(?:no (?:me )?(?:conto|cuenta|cuentan|contaron|aparece\w*|sirve|sirvio|valen?)|cambia\w* (?:en algo|el tramite|mi tramite|algo)|sube o baja|(?:podra|puede|se puede|pueden) hacer algo)\b|\bcambia\w* (?:en algo|mi tramite|el tramite)\b.{0,90}\b(?:gobierno|dependencia|issste|policia federal|pemex|cfe)\b/.test(v)) return {type:'advisor_topic',priority:'high',answerKey:'advisor_topic'};
  // "Lo único que me falta es el número de afiliación y no lo tengo, no me acuerdo" (caso real 27-oct).
  // "Bueno déjeme voy a solicitar mi número de afiliación" (19-nov, #11949): no hace falta que vaya al IMSS.
  if(/\b(?:voy|boy|ire|vamos|tengo que ir|tendria que ir)\s+a\s+(?:solicitar|sacar|pedir|tramitar|buscar|conseguir|ir por)\s+(?:mi\s+|el\s+)?(?:numero de afiliacion|nss|numero de seguro(?: social)?|numero de seguridad social|numero del imss)\b/.test(v)) return {type:'nss_lookup',priority:'high',answerKey:'nss_lookup'};
  // 7-dic (#12735): "Estoy en busca de asesoría para buscar mi antiguo NSS" recibió una pregunta genérica.
  if(/\b(?:buscar|localizar|encontrar|recuperar|saber cual es)\s+(?:mi\s+)?(?:antiguo|viejo|anterior)?\s*(?:nss|numero de afiliacion|numero (?:de|del) seguro(?: social)?|numero de seguridad social)\b/.test(v) && !/\b(?:dos|2|unific\w*)\b/.test(v)) return {type:'nss_lookup',priority:'high',answerKey:'nss_lookup'};
  if(/\bno (?:lo |la )?(?:tengo|recuerdo|me acuerdo|se|encuentro)\b.{0,40}\b(?:numero de afiliacion|nss|numero (?:de|del) seguro(?: social)?|numero de seguridad social|numero del imss)\b|\b(?:numero de afiliacion|nss|numero (?:de|del) seguro(?: social)?|numero de seguridad social|numero del imss)\b.{0,40}\bno (?:lo |la )?(?:tengo|recuerdo|me acuerdo|se cual|encuentro)\b/.test(v)) return {type:'nss_lookup',priority:'high',answerKey:'nss_lookup'};
  // "Aparte de altas en el IMSS, ¿tienes otros servicios?" (caso real 28-oct: respuesta genérica).
  if(/\b(?:otros?|mas|algun otro|otro tipo de)\s+servicios?\b|\baparte de (?:las |la )?(?:altas?|afiliacion\w*)\b/.test(v) && !/\b(?:servicio medico|medicamento\w*)\b/.test(v)) return {type:'other_services',priority:'high',answerKey:'other_services'};
  // "¿Dan financiamiento?" (caso real 28-oct). Confirmado 28-oct: no damos financiamiento.
  if(/fin?a?n?ciamiento\b|\bfinanc(?:ian|iar|iamos|ian)\b|\bfinancia\b/.test(v)) return {type:'financing',priority:'high',answerKey:'financing'};
  // Carta patronal para la solicitud de pensión (confirmado 28-oct).
  if(/\bcarta\s+(?:patronal|del patron|de la empresa|de patron)\b.{0,80}\bpension\w*\b|\bpension\w*\b.{0,80}\bcarta\s+(?:patronal|del patron|de la empresa)\b/.test(v)) return {type:'pension_letter',priority:'high',answerKey:'pension_letter'};
  // Carta de la empresa para la Modalidad 40 (caso real 28-oct; confirmado por Atención a Clientes): la carta patronal
  // es para pensión y guardería; la Modalidad 40 no la ocupa.
  if(/\bcarta\b.{0,200}\b(?:modalidad\s*(?:40|cuarenta))\b|\b(?:modalidad\s*(?:40|cuarenta))\b.{0,120}\bcarta\b/.test(v)) return {type:'employer_letter',priority:'high',answerKey:'employer_letter'};
  // Datos para pagar antes del alta: "pásame la cuenta para depositar", "¿a dónde te hago el pago?" (caso real 28-oct:
  // 2 horas de respuestas genéricas). Los datos los manda Cobranza cuando el alta ya está vigente.
  // 22-dic (#13551): "¿Durante cuánto tiempo tengo que estar dando mensualidad?", "¿un año o más tiempo?" recibían los precios.
  if(/\b(?:durante|por)\s+(?:cuanto|que|cuanto tiempo|que tiempo)\s*(?:tiempo\s+)?(?:tengo|tendria|hay|debo)\s+que\s+(?:estar\s+)?(?:pagar|pagando|dar|dando|depositar|seguir pagando)\b|\b(?:durante|por)\s+(?:cuanto|que)\s*(?:tiempo\s+)?(?:tengo|tendria|debo)\s+que\s+cotizar\s+(?:los|el|esos)\s+(?:\$\s*)?(?:1,?100|1,?500|mil)\b|\b(?:un|1|dos|2)\s+anos?\s+tengo\s+que\s+(?:estar\s+)?pag\w*\b.{0,40}\bmas tiempo\b|\bcuanto tiempo\s+(?:tengo|hay|debo)\s+que\s+(?:estar\s+)?pag\w*\b|\bplazo\s+(?:minimo|forzoso)\b/.test(v)) return {type:'payment_duration',priority:'high',answerKey:'payment_duration'};
  if(/\b(?:datos|numero|numeros)\s+de\s+(?:la\s+)?cuenta\b|\bcuenta\s+(?:de\s+banco|bancaria|para\s+(?:depositar|pagar|transferir))\b|\b(?:pasame|pasenme|mandame|mandenme|dame|deme|me pasas|me das)\s+(?:la|las|tu|su|sus)\s+cuentas?\b|\b(?:a|en)\s+donde\s+(?:te|les|le)?\s*(?:tengo que\s+)?(?:hacer el pago|hago el pago|deposito|transfiero|deposit\w*|pago)\b|\bdepositar los pagos\b|\b(?:donde|en donde|a donde|por donde)\s+(?:se\s+)?(?:deposit\w*|depocit\w*|realiza\w* (?:el|los) pagos?|hace\w* (?:el|los) pagos?|seria el (?:primer )?pago|es el (?:primer )?pago|sera el (?:primer )?pago)\b|\b(?:por que|porque|que|cual|por cual)\s+medio\s+(?:se\s+)?(?:deposit\w*|depocit\w*|paga\w*|pago|pagos|hace\w*)\b|\bpagos?\s+(?:mensuales\s+)?se\s+(?:hacen|hace|realizan|depositan)\b.{0,25}\bdonde\b/.test(v)) return {type:'payment_method',priority:'high',answerKey:'payment_method'};
  // "¿Cuántas semanas llevo y cuántas me faltan?", "necesito más información de cómo está mi caso" (casos reales 29 y 30-oct:
  // el anuncio promete revisar su caso y Mia solo les ofrecía el plan). Un asesor les saca su constancia y lo revisa.
  // 2-nov (corregido): solo cuando lo pide explícitamente ("¿cuántas semanas tengo?", "quiero revisar mis semanas"). El botón
  // del anuncio "Información y revisar mi caso con mi NSS" o "revisar mi caso" NO cuentan: primero se hace el diagnóstico.
  // 4-dic (#12740): "No puedo descargar mis semanas cotizadas" recibió la recomendación del Plan 1.
  if(/\bno (?:puedo|pude|me deja|me dejo|se puede)\s+(?:descargar|consultar|ver|sacar|bajar|imprimir|revisar)\w*\s+(?:mis|las|la constancia de|mi constancia de)\s+(?:semanas|cotizaciones)\b/.test(v)) return {type:'check_weeks',priority:'high',answerKey:'check_weeks'};
  // 22-dic (export 17 al 22-dic, #13573, #13612, #13225): "¿cómo le hago para saber mis semanas?", "¿cómo puedo saber?",
  // "solo quería saber el número de semanas cotizadas": preguntan CÓMO consultarlas (recibían la recomendación del plan).
  if(/\bcomo\s+(?:le\s+)?(?:hago|ago|puedo|podria|se puede|hacer)\s+(?:para\s+)?(?:saber|ver|checar|consultar|revisar|sacar)\s+(?:mis|mia|mi|las|cuantas)\s+semanas\b|\bya (?:tengo|cuento con) (?:afiliacion|imss|seguro)\b.{0,60}\bsolo\s+(?:queria|quiero|quisiera)\s+saber\b.{0,30}\bsemanas\b/.test(v)
    || (/\bsemanas\b/.test(v) && /\bcomo\s+(?:puedo|podria|le\s+hago\s+para|hago\s+para)\s+saber\b/.test(v) && !/\b(?:plan|precio|costo|cuesta|pension\w*)\b/.test(v))) return {type:'check_weeks',priority:'high',answerKey:'check_weeks'};
  if(/\bcuantas semanas\s+(?:tengo|llevo|yebo|llebo|me faltan|faltan|faltarian|me faltarian|tendria|tengo cotizadas)\b|\b(?:revisar|ver|checar|consultar|saber|conocer|sacar)\s+(?:mis|las|cuantas)\s+semanas\b|\bmi\s+constancia\s+de\s+semanas\b|\bconstancia\s+de\s+semanas\s+cotizadas\b/.test(v) && !/\binformacion y revisar mi caso\b/.test(v) && !/\b(?:plan|precio|costo|cuesta|mensualidad|pagar|pago)\b/.test(v)) return {type:'weeks_review',priority:'high',answerKey:'weeks_review'};
  // 16-dic (#13208, #13192, #13202): "Para checar la semana cotizada, ¿cómo le hago?", "quiero saber hasta hoy cuántas
  // tengo" (aunque siga cotizando): recibían la recomendación del plan o "mientras trabajes, tu patrón te da el IMSS".
  if(/\b(?:checar|revisar|consultar|ver|sacar)\s+(?:la|las|mis|mi)\s+semanas?\s+cotizadas?\b.{0,20}\bcomo\b|\bcomo\b.{0,20}\b(?:checar|revisar|consultar|ver|sacar)\s+(?:la|las|mis|mi)\s+semanas?\s+cotizadas?\b/.test(v)
    // 17-dic (#13260): "Nosekuantas semanas tengo".
    || /\bno\s*se\s*[ck]uantas\s*(?:semanas\s+)?(?:tengo|tego|llevo)\b/.test(v)
    || /\b(?:saber|aber|ver|checar|consultar|dieta saber)\b.{0,25}\bcuantas\b(?:\s+semanas)?\s+(?:tengo|tego|yengo|llevo|tenga)\b/.test(v)) return {type:'check_weeks',priority:'high',answerKey:'check_weeks'};
  // "Eres IA" (caso real 27-oct: recibió "¿Tienes IMSS actualmente?").
  if(/^(?:y\s+)?(?:eres|es|usted es|tu eres)\s+(?:una\s+|un\s+)?(?:ia|ai|i\.a\.?|inteligencia artificial|robot|bot|maquina|persona real|humano|humana|una persona)\b/.test(v)) return {type:'are_you_ai',priority:'high',answerKey:'are_you_ai'};
  // "Tengo dudas" (caso real 27-oct: se le recomendó el Plan 2).
  if(/^(?:si\s+|pero\s+|aun\s+)?(?:tengo|tengo unas|tengo una|tengo algunas|tengo mas)\s+(?:dudas?|preguntas?)\s*[.!]*$/.test(v)) return {type:'has_doubts',priority:'high',answerKey:'has_doubts'};
  // "Solo necesito recuperar la vigencia de derechos" (casos reales 27-oct: recibió los requisitos).
  if(/\b(?:recuperar|reactivar|conservar|necesito|ocupo)\s+(?:la\s+|mi\s+)?(?:vigencia|conservacion) de (?:mis )?derechos\b/.test(v)) return {type:'rights_recovery',priority:'high',answerKey:'rights_recovery'};
  // "¿Cuánto sería la mensualidad y en cuánto tiempo duraría pagándolo?" (caso real 20-oct): precio y plazo de pago.
  if(/\b(mensualidad|cuanto (?:seria|serian|cuesta|cobran|pagaria)|costo|precio)\b/.test(v) && /\b(?:cuanto tiempo|en cuanto tiempo|hasta cuando|por cuanto tiempo)\b.{0,30}\b(?:pag\w*|duraria|dudaria|tendria que)\b/.test(v)) return {type:'payment_duration',priority:'high',answerKey:'payment_duration'};
  // "¿Por cuánto tiempo tengo que pagar los 1500?", "1,100 x cuánto tiempo" (casos reales 23 y 25-oct).
  if(/\b(?:por cuanto tiempo|cuanto tiempo|hasta cuando)\b.{0,25}\b(?:tengo|tendria|hay|debo|tendre) que (?:pagar|estar pagando|seguir pagando)\b.{0,25}\b(?:1[,.]?[15]00|mil (?:cien|quinientos)|mensualidad|el plan|los pagos)\b|\b1[,.]?[15]00\b.{0,12}\b(?:x|por) cuanto tiempo\b/.test(v)) return {type:'payment_duration',priority:'high',answerKey:'payment_duration'};
  // 14-dic (#13024, regla confirmada): "si no tengo para pagar alguna mensualidad, ¿qué pasaría?", "¿y si me atraso?".
  if(/\b(?:si\s+(?:un mes\s+|algun mes\s+)?no\s+(?:tengo para\s+|puedo\s+|alcanzo a\s+)?(?:pag\w*|cubr\w*|deposit\w*)|si\s+me\s+(?:atraso|retraso)|(?:atrasarme|retrasarme|atraso|retraso)\s+(?:en|con)\s+(?:el|un|algun|mi)\s+pago|si\s+(?:un|algun)\s+mes\s+no\s+(?:puedo|tengo|pago))\b/.test(v)
    && /\b(?:que pasa\w*|que sucede\w*|me dan de baja|me darian de baja|baja|pierdo|perderia|mensualidad|un mes|algun mes|a tiempo|atraso|retraso)\b/.test(v)) return {type:'missed_payment',priority:'high',answerKey:'missed_payment'};
  // 9-dic: "¿cuánto cuesta atenderme en el IMSS si no tengo seguro?" / "¿si tengo una emergencia sin seguro me
  // atienden?": costos oficiales 2027 para no afiliados (argumento de venta).
  if(/\b(?:sin|no tengo|no tener|si no tengo|no estoy|si no estoy|sin estar)\s+(?:seguro|imss|afiliad[oa]|asegurad[oa]|derechohabien\w*|estar afiliad[oa]|estar asegurad[oa])\b/.test(v)
    && /\b(?:consultas?|atender\w*|atienden|atiende\w*|atencion|emergencias?|urgencias?|hospital\w*|cobra\w* (?:el|en el) (?:imss|seguro)|cobran en el (?:imss|seguro))\b/.test(v)
    && /\b(?:cuanto|cobr\w*|costo|cuesta|precio|pago|pagar|emergencia|urgencias?|me atiende\w*|atienden)\b/.test(v)
    && !/\b(?:plan\s*[12]|ustedes|martcom|su servicio|tu servicio|afiliarme|afiliar|darme de alta|contratar)\b/.test(v)) return {type:'imss_uninsured_cost',priority:'high',answerKey:'imss_uninsured_cost'};
  // 9-dic (#13014): "¿en cuánto tiempo se puede poner/agregar a un beneficiario?" recibió dos veces el tiempo del alta.
  if(/\b(?:cuanto tiempo|cuando|en que momento|desde cuando)\b.{0,40}\b(?:beneficiari\w*)\b|\bbeneficiari\w*\b.{0,30}\b(?:cuanto tiempo|cuando)\b/.test(v)) return {type:'beneficiary_timing',priority:'high',answerKey:'beneficiary_timing'};
  if(/\b(cuanto tarda|cuanto tiempo tarda|cuanto demora|tiempo de proceso|tiempo del tramite|tiempo de(?:l)? alta|tiempo (?:de|para) (?:activacion|quedar activo|darme de alta)|cuanto tiempo (?:para|en) (?:el alta|darme de alta|quedar)|en cuanto (?:quedo|quedaria|estaria) (?:dado de alta|activo)|tramite cuanto tarda|en cuanto tiempo|cuantas horas tarda|en qu[e3] tiempo|cuando (?:estaria|quedaria|quedo|estare|quedare) (?:vigente|activ[oa]|dad[oa] de alta)|(?:estar|quedar) vigente antes)\b/.test(v)) return {type:'process_time',priority:'high',answerKey:/\bantes de(?:l)? (?:este |el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|fin de semana|manana|\d{1,2})\b|\b(?:urge|urgente|lo antes posible|cuanto antes|citas? pendientes?|tengo cita)\b/.test(v)?'process_time_urgent':'process_time'};
  if(/\b(?:el )?acceso (?:al )?(?:servicio medico|imss).{0,25}(?:es )?(?:total|completo|completo al cien|100)|\b(?:tengo|tendre|tienes|tienen|incluye|da|dan)\b.{0,25}\b(?:acceso|servicio)\b.{0,20}\b(?:total|completo|100)\b/.test(v)) return {type:'medical_access_scope',priority:'high',answerKey:'medical_access_scope'};
  if(/\b(medicamento|medicamentos|medicina|medicinas|cirugia|cirugias|operacion|operaciones|hospitalizacion|hospitalizar|estudios|consulta|consultas|especialista|especialidad)\b/.test(v) && /\b(puedo|puede|podria|incluye|cubre|dan|dar|solicitar|recibir|hacerme|atienden|atender)\b/.test(v)) return {type:'medical_benefit_followup',priority:'high',answerKey:'medical_benefit_followup'};
  if(/\b(operar|operen|opere|operacion|cirugia|cirugia mayor|apendice|apendicitis|vesicula|hernia|rodilla|cadera|catarata|parto|cesarea)\b/.test(v) && /\b(quiero|necesito|requiero|me van|puedo|podrian|hacerme|realizarme|tratar|atiendan)\b/.test(v) && !/\b(?:no puedo trabajar|ya no puedo|pension\w*|invalidez|semanas|incapacidad)\b/.test(v)) return {type:'medical_specific_procedure',priority:'high',answerKey:'medical_specific_procedure'};
  const asksAforeAmount=/\b(?:cuanto|cuanta|cuantas|que porcentaje|porcentaje de|de cuanto)\b.{0,45}\b(?:aportacion(?:es)?|afore)\b|\b(?:aportacion(?:es)?|afore)\b.{0,45}\b(?:cuanto|cuanta|cuantas|que porcentaje|porcentaje)\b/.test(v);
  const asksInfonavitPoints=/\b(?:cuantos?|cuantas?)\b.{0,30}\bpuntos?\b|\bpuntos?\b.{0,30}\b(?:cuantos?|cuantas?)\b/.test(v);
  // "¿Me mandas las 2 cotizaciones: solo servicio médico y cuánto con AFORE e INFONAVIT?" pide precios (caso real 28-oct).
  if((asksAforeAmount||asksInfonavitPoints)&&/\b(?:cotizaciones|cotizacion|las dos opciones|los dos planes|ambos planes|solo (?:el )?servicio medico)\b/.test(v)) return {type:'price',priority:'high',answerKey:'price'};
  if(asksAforeAmount||asksInfonavitPoints) return {type:'plan_2_contributions',priority:'high',answerKey:'plan_2_contributions'};
  // Pension outcome is case-specific. Detect the question so Mia always answers
  // instead of letting a stale discovery planner swallow the customer turn.
  if(/\b(?:mi pension|la pension)\b.{0,35}\b(?:aumenta|sube|incrementa|mejora|seria mayor|sera mayor)\b|\b(?:aumenta|sube|incrementa|mejora)\b.{0,35}\b(?:mi pension|la pension)\b/.test(v)) return {type:'pension_impact',priority:'high',answerKey:'pension_impact'};
  // "¿Qué necesitas para revisar mi caso?" is a request to begin case review,
  // not a request to hear the previously recommended plan again.
  const asksCaseReview=/\b(?:para|pa)\s+(?:revisar|checar|ver|evaluar|analizar)\s+(?:mi|el)\s+caso\b.{0,45}\b(?:que necesitas|que ocupas|que te paso|que te doy|que requieres|que hace falta)\b|\b(?:que necesitas|que ocupas|que te paso|que te doy|que requieres|que hace falta)\b.{0,45}\b(?:revisar|checar|ver|evaluar|analizar)\s+(?:mi|el)\s+caso\b/.test(v);
  // "¿Le podrían checar cómo ando?" (caso real 14-oct): pide revisar su situación.
  const asksStatusCheck=/\b(?:checar|chekar|chequar|revisar|ver|checarme|revisarme)\b.{0,25}\b(?:como (?:ando|estoy|voy)|mis semanas|mi situacion|mi estatus|mi status)\b/.test(v);
  if(asksCaseReview||asksStatusCheck) return {type:'case_review',priority:'high',answerKey:'case_review'};
  // A CURP sent immediately after Mia requested NSS/CURP for a case review is
  // an answer to that intake request. Keep the turn in case-review intake so
  // stale retirement/Plan 1 context cannot trigger another recommendation.
  const standaloneCurp=/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/i.test(String(text||"").replace(/\s+/g,"").trim());
  if(standaloneCurp) return {type:'case_review_curp',priority:'high',answerKey:'case_review_curp'};
  // "¿Primero verifican mi alta y después se deposita, o primero el depósito?" (caso real 15-oct).
  const mentionsPayment=/\b(deposit\w*|pag\w*|transferencia|transfiero|aportacion\w*|cuota|mensualidad)\b/.test(v);
  const mentionsAlta=/\b(alta|vigencia|verificar|verifica\w*|afiliacion|afiliarme|registr\w*)\b/.test(v);
  if(mentionsPayment && (/\b(primero|despues|antes|luego)\b/.test(v) && mentionsAlta || /\b(cuando|en que momento)\s+(?:se\s+|hago\s+(?:el\s+)?|realizo\s+(?:el\s+)?)?(?:pag\w*|deposit\w*)\b/.test(v) || /\b(se paga|pago) (?:antes|despues)\b/.test(v) || /\ba partir de cuando\b/.test(v))) return {type:'payment_order',priority:'high',answerKey:'payment_order',fixed:/\b(?:fija|fijo|variable|cambia|sube)\b/.test(v)};
  // "Al iniciar el trámite tengo que pagar de inmediato" (caso real 27-oct: recibió "el pago es mensual").
  if(/\b(?:al iniciar|desde el inicio|por adelantado|de inmediato|antes de (?:la alta|el alta|iniciar|que me den de alta))\b.{0,40}\b(?:pag\w*|deposit\w*)\b|\b(?:pag\w*|deposit\w*)\b.{0,30}\b(?:de inmediato|por adelantado|al iniciar|antes del alta|antes de la alta)\b/.test(v)) return {type:'payment_order',priority:'high',answerKey:'payment_order',fixed:false};
  // "¿Y cuándo tengo que pagar?", "El pago, ¿cuándo se realiza?", "El pago de los 1500 ¿en qué momento?" (23 y 25-oct).
  if(/\b(?:cuando|en que momento)\s+(?:seria|es|se hace|se da|daria|toca|tocaria|haria|hago|doy)\s+(?:el\s+|mi\s+)?primer\s+pago\b|\b(?:cuando|en que momento)\s+(?:tengo|tendria|hay|debo|tendre)\s+que\s+(?:pagar|depositar|hacer el pago)\b|\b(?:el\s+)?(?:primer\s+)?pago\b.{0,30}\b(?:cuando se (?:realiza|hace)|en que momento|a partir de cuando|cuando seria)\b/.test(v)) return {type:'payment_order',priority:'high',answerKey:'payment_order',fixed:false};
  // Semanas que no aparecen en su historial: se aclaran en la clínica del IMSS ya activo con nosotros (20-oct).
  // 8-dic (#12918, #12952, #12943): "x ahi están estraviadas… altas y bajas en papelito", "esa semana no me aparecen",
  // "no encuentro mis semanas cotizadas de 1972 a 1978".
  if(/\b(?:no (?:me )?(?:aparecen|aparece|salen|sale|estan|reconocen|registraron|toman en cuenta)|perdi|se perdieron|me quitaron|desaparecieron|no encuentro|no localizo)\b.{0,40}\bsemanas?\b|\bsemanas?\b.{0,60}\b(?:no (?:me )?(?:aparecen|salen|estan|reconocen|registraron|cuentan)|se perdieron|desaparecieron|(?:estan |andan )?(?:extravi|estravi|perdid)\w*)\b/.test(v)) return {type:'missing_weeks',priority:'high',answerKey:'missing_weeks'};
  // "Me faltan semanas" (para pensionarse, caso real 20-oct): seguir sumando semanas con nosotros.
  if(/^(?:hola\s+)?(?:es que\s+|pues\s+)?(?:me|m|mi|nos)\s+faltan?\s+(?:unas?\s+|algunas\s+|mas\s+|pocas\s+|\d+\s+)?semanas\b/.test(v.replace(/[^a-z0-9n ]+/g,' ').replace(/\s+/g,' ').trim()) || /\b(?:me|m)\s+faltan?\s+(?:\d+\s+)?semanas\s+(?:para|pa)\s+(?:pensionarme|jubilarme|la pension|mi pension)\b/.test(v)) return {type:'needs_weeks',priority:'high',answerKey:'needs_weeks'};
  // "¿La empresa sería la misma de siempre? En donde estaba me la cambiaban cada mes" / "¿No cambian de empresa a cada rato?" (20-oct).
  if(/\b(?:empresa|patron)\b.{0,60}\b(?:la misma|el mismo|misma de siempre|cambia\w*|cambian|cambio)\b|\b(?:cambian|cambiaban|cambia|cambiar)\s+(?:constantemente\s+|seguido\s+|cada rato\s+)?(?:de\s+)?(?:empresas?|patron(?:es)?)\b|\baltas y bajas\b|\bme la cambiaban\b/.test(v)
    // "¿Cada mes se da de baja y vuelve a incorporar?", "¿Qué permanencia se tiene con el mismo patrón?", "¿Me cambiarían de empresa cada rato?" (23 al 26-oct).
    || /\b(?:mismo|misma)\s+(?:patron|empresa)\b|\bpermanencia\b|\bcambi\w*\s+(?:de\s+)?(?:empresa|patron)\b|\b(?:se\s+)?(?:da|dan|dar|doy)\s+de\s+baja\b.{0,40}\b(?:vuelv\w*|reincorpor\w*|incorpor\w*|de nuevo|otra vez)\b|\bcada mes se (?:actualiza|renueva|cambia)\b|\b(?:misma|mismo|la)\s+(?:rp|registro patronal)\b|\bcada cuando (?:cambian|se cambia|me cambian)\b/.test(v)) return {type:'same_company',priority:'high',answerKey:'same_company'};
  // "¿Maneja altas con retroactivo?": no se manejan (confirmado 26-oct).
  if(/\bretroactiv\w*\b|\bextemporane\w*\b|\bfecha (?:anterior|atrasada|pasada)\b.{0,20}\balta\b|\balta\b.{0,20}\bfecha (?:anterior|atrasada|pasada)\b/.test(v)) return {type:'retroactive',priority:'high',answerKey:'retroactive'};
  // "¿El costo de la activación?", "me refiero a sus honorarios" (caso real 22-oct: recibió 4 veces la
  // misma respuesta de precios).
  // "Y de su servicio cuánto cobran", "uno hace el primer pago en el IMSS" (caso real 2-nov, Irma: creía que el precio
  // era del IMSS y que aparte cobrábamos; terminó con "no me contestan lo que pregunto").
  if(/\b(?:de|por)\s+(?:su|sus|el|tu)\s+(?:servicio|servicios|tramite|asesoria|gestion)\b.{0,15}\b(?:cuanto|que)\s+(?:cobran|cobras|cobra|cuesta)\b|\b(?:cuanto|que)\s+(?:cobran|cobras|cobra)\s+(?:ustedes|usted|tu)\b|\b(?:ustedes|usted)\s+(?:cuanto|que)\s+cobran?\b|\b(?:cuanto|que)\s+cobran?\s+(?:por|de)\s+(?:su|sus|el|tu)\s+(?:servicio|servicios|tramite|asesoria|gestion)\b/.test(v)||/\b(?:primer|el)\s+pago\b.{0,20}\b(?:en|al|directo al?)[\s.]+(?:el[\s.]+)?imss\b|\b(?:se paga|pago|pagar|pagamos)\s+(?:directo\s+)?(?:en|al)\s+(?:el\s+)?imss\b/.test(v)) return {type:'fees',priority:'high',answerKey:'fees'};
  if(/\b(?:activacion|inscripcion|apertura|comision\w*|me refiero a (?:sus |los |tus )?honorarios|cuota (?:de )?(?:inicial|de entrada)|costo (?:extra|adicional|aparte|inicial)|pago (?:inicial|unico|de entrada))\b/.test(v) && /\b(?:costo|cuanto|cobran|son|sus|honorarios|activacion|me refiero|hay)\b/.test(v)) return {type:'fees',priority:'high',answerKey:'fees'};
  // "Sigo laborando, pero no tengo seguro social" (caso real 22-oct): trabaja sin IMSS.
  // 10-dic (#13084, #13078): "salí de trabajo hace 4 meses y no tengo IMSS", "dejé el trabajo y ya no tengo seguro"
  // ya no trabajan; no es "trabajo pero mi patrón no me da IMSS".
  if(!/\b(?:sali|deje|dejo|renuncie|me corrieron|me despidieron|me liquidaron|termino|se acabo|ya no tengo)\s+(?:de\s+|del\s+|el\s+|mi\s+)?(?:trabajo|trabajar|empleo|chamba)\b|\bdegevel\b/.test(v) && /\b(?:trabajo|trabajando|laboro|laborando|tengo trabajo|empleado)\b.{0,40}\b(?:no tengo|no cuento con|sin|no me dan|no me da)\s+(?:el\s+)?(?:seguro|imss)\b/.test(v)) return {type:'working_no_imss',priority:'high',answerKey:'working_no_imss'};
  // "No tengo NSS", "no tengo credencial" antes de iniciar (casos reales 22-oct: "si no lo tienes no
  // podremos completar el trámite").
  {
    const noNss=/\b(?:no tengo|no cuento con|no se|no recuerdo|no encuentro|perdi|mo tengo|sin)\b.{0,15}\b(?:nss|numero de (?:seguro|imss|afiliacion)|ssn)\b|\b(?:nss|ssn)\b.{0,12}\bno (?:lo )?tengo\b/.test(v);
    const noIne=/\b(?:no tengo|no cuento con|apenas (?:la )?(?:tramite|saque)|sin|perdi)\b.{0,15}\b(?:ine|ife|credencial)\b|\b(?:ine|ife|credencial)\b.{0,15}\b(?:no (?:la )?tengo|apenas la tramite)\b/.test(v);
    if(noNss||noIne) return {type:'missing_docs',priority:'high',answerKey:'missing_docs',noNss,noIne};
  }
  // "Me faltan 5 semanas para la pensión" (caso real 21-oct).
  {
    const m=v.match(/\b(?:me|m|nos)\s+faltan?\s+(?:como\s+|unas\s+|solo\s+)?(\d{1,3})\s+semanas\b/);
    if(m && Number(m[1])>0 && Number(m[1])<=150) return {type:'few_weeks_left',priority:'high',answerKey:'few_weeks_left',weeks:Number(m[1]),pre1997:false};
  }
  // "Si soy ley 73 tengo 589 semanas", "Ahora me reconocen 520 semanas" (casos reales 3 y 4-nov: la primera recibió
  // "¿Tienes alguna duda sobre el Plan 1…?"). Con sus semanas y su ley se le dice cuánto le falta.
  {
    const m=v.match(/\b(?:tengo|tiene|cuento con|llevo|me reconocen|me aparecen|reconocidas|aparecen|son)\s+(?:como\s+|unas\s+|mas de\s+|casi\s+|alrededor de\s+|aproximadamente\s+)?(\d{2,4})\s+semanas\b/);
    // Solo el dato (mensaje corto); si cuenta más (edad, Modalidad 40, su esposo, su salario…) lo contesta la IA.
    if(m && Number(m[1])>=20 && Number(m[1])<=2600 && (v.length<=70 || (v.length<=140 && /\b(?:ley|regimen)\s*(?:73|97)\b/.test(v))) && !/\bfaltan?\b|\b(?:cuanto|monto|me toca\w*|constancia|modalidad|mod|issste|espos\w*|marido|mama|papa|hij\w*|salario|sueldo|patron|empresa|anos|edad|pagar|como|puede|volver|activ\w*|pension\w*|jubil\w*|esperando)\b/.test(v)){
      const year=Number(v.match(/\b(19[4-9]\d|20[0-2]\d)\b/)?.[1]||0);
      const ley=/\b(?:ley|regimen)\s*73\b/.test(v)?73:/\b(?:ley|regimen)\s*97\b/.test(v)?97:year&&year<=1996?73:year>=1998?97:null;
      return {type:'weeks_status',priority:'high',answerKey:'weeks_status',weeks:Number(m[1]),ley};
    }
  }
  // "¿Cuántas semanas necesito para pensionarme?": mínimo 500 (Ley 73) y 800 (Ley 97), confirmado 26-oct.
  if(/\b(?:cuantas|minimo de|minimas?|cuantas son las) semanas\b.{0,50}\b(?:pension\w*|jubil\w*|retir\w*)\b|\b(?:pension\w*|jubil\w*)\b.{0,50}\b(?:cuantas semanas|semanas minimas|minimo de semanas|semanas se necesitan|semanas necesito)\b/.test(v)
    // "¿Cuántos años debería cotizar para una pensión?", "por cuánto tiempo tendría que cotizar" (23-oct).
    || /\b(?:cuantos anos|cuanto tiempo|por cuanto tiempo)\b.{0,25}\b(?:deberia|debo|tendria|tengo|hay) que cotizar\b|\bcuantos anos\b.{0,20}\bcotizar\b.{0,30}\b(?:pension\w*|jubil\w*)\b/.test(v.replace(/ñ/g,'n'))) return {type:'min_weeks',priority:'high',answerKey:'min_weeks'};
  // Guardería y carta patronal: MARTCOM la proporciona (confirmado 20-oct).
  if(/\bguarderia\b|\bcarta (?:del )?patr?on\w*\b|\bcarta patronal\b|\bconstancia (?:del )?patron\w*\b/.test(v)) return {type:'daycare',priority:'high',answerKey:'daycare'};
  // 14-dic (#13106, respuesta del equipo): "Si ya estoy cotizando ante el IMSS, ¿no me perjudica?" tras aceptar; Mia le
  // volvió a pedir la CURP. No le perjudica; si ya cotiza le beneficia porque se incrementa su salario.
  if(/\b(?:perjudic\w*|afect\w*|problema|inconveniente|interfier\w*|choca|afecte)\b/.test(v)
    && /\b(?:(?:ya\s+)?(?:estoy|sigo|ando)\s+(?:cotizando|trabajando|laborando|asegurad[oa])|(?:ya\s+)?(?:cotizo|trabajo)\b|(?:ya\s+)?tengo\s+(?:seguro|imss)\b.{0,25}\b(?:trabajo|empleo|patron|empresa)|tengo (?:trabajo|empleo) (?:con|y) (?:seguro|imss))/.test(v)
    && !/\b(?:pension\w*|jubil\w*|credito|infonavit|afore)\b/.test(v)) return {type:'already_insured_ok',priority:'high',answerKey:'already_insured_ok'};
  // Ya cotiza con su trabajo (texto confirmado 20-oct). No si ya renunció o lo van a dar de baja.
  if(/\b(?:actualmente|ahorita|ahora|ya|si)?\s*(?:estoy|sigo|ando)\s+(?:laborando|trabajando|cotizando)\b.{0,40}\b(?:cuento con|tengo|me da|me dan)\s+(?:el\s+)?(?:seguro|imss)\b|\b(?:actualmente\s+|ya\s+)?(?:cotizo|estoy cotizando)\s+(?:actualmente\s+)?(?:en|con)\s+(?:el\s+)?(?:imss|seguro)\b|\bya estoy cotizando en el seguro\b/.test(v) && !/\b(?:renunci\w*|baja|ya no|dejare|voy a dejar|me corrieron|me despidieron|liquid\w*)\b/.test(v) && !/\bno (?:tengo|cuento con|me dan|me da)\b.{0,12}\b(?:seguro|imss)\b|\bsin (?:seguro|imss)\b/.test(v)
    // 28-nov (#12504, #12516): "no estoy trabajando", "tiene tiempo que no cotizo en el IMSS" recibían "mientras trabajes…".
    && !/\bno (?:estoy|sigo|ando) (?:laborando|trabajando|cotizando)\b|\bno (?:cotizo|trabajo)\b|\bdeje de (?:cotizar|trabajar)\b/.test(v)) return {type:'employed',priority:'high',answerKey:'employed'};
  // "Buenos días, aún estoy cotizando" a "¿hace cuánto dejaste de cotizar?" (caso real 25-oct: se le recomendó el Plan 1).
  if(/^(?:(?:buenos dias|buen dia|buenas tardes|hola|si|pues)[ ,.]+)*(?:aun|todavia|actualmente|ahorita)?\s*(?:sigo|estoy|aun estoy|todavia estoy)\s+(?:cotizando|trabajando)(?:\s+(?:todavia|aun|actualmente|en (?:una|la) empresa|con (?:mi )?patron))?[ .!]*$/.test(v)) return {type:'employed',priority:'high',answerKey:'employed'};
  // "¿Cómo saber si estoy cotizando?" / "¿cómo veo mis semanas?" (casos reales 17-oct).
  if(/\bcomo (?:saber|se|sabria|puedo saber|veo|puedo ver|consulto|checo|reviso)\b.{0,20}\b(?:si estoy cotizando|si sigo cotizando|mis semanas|mis cotizaciones|cuantas semanas|semanas cotizadas)\b|\bcuantas semanas tengo\b/.test(v)) return {type:'check_weeks',priority:'high',answerKey:'check_weeks'};
  // "¿Cómo puedo hacer beneficiaria a mi pareja? Vivimos en unión libre" (caso real 25-oct: recibió los pasos del trámite).
  if(/\b(?:beneficiari\w*|asegurar a|dar de alta a|afiliar a|meter a)\s*(?:a\s+)?(?:mi|mis)?\s*(?:pareja|esposa|esposo|concubin\w*|novia|novio|mujer|marido|hijos?|hijas?|mama|papa|padres)\b|\b(?:mi|mis)\s+(?:pareja|esposa|esposo|concubin\w*|hijos?|hijas?|padres|mama|papa)\b.{0,40}\b(?:beneficiari\w*|asegurar\w*|union libre)\b|\blo de (?:mi|mis) (?:pareja|esposa|esposo|concubin\w*|hijos?|hijas?|padres)\b/.test(v)){
    const employed=/\b(?:estoy|sigo|ando)\s+(?:empleado|empleada|trabajando|laborando|cotizando)\b|\bmi patron\b|\bmi trabajo me da\b/.test(v);
    return {type:'beneficiary',priority:'high',answerKey:'beneficiary',employed,partner:/\b(?:pareja|esposa|esposo|concubin\w*|novia|novio|mujer|marido|union libre)\b/.test(v)};
  }
  // "¿Tiene un costo el que usted me dé información?" (caso real 24-oct: recibió los precios).
  if(/\b(?:tiene|cobra|cobran|cuesta)\b.{0,25}\b(?:costo|algo|cobro)?\b.{0,25}\b(?:me (?:de|den|da|dan|proporcione\w*)|darme|dar)\s+(?:la\s+)?(?:informacion|info|asesoria)\b|\b(?:la\s+)?(?:informacion|asesoria)\s+(?:tiene\s+(?:algun\s+)?costo|cuesta|se cobra|es gratis)\b/.test(v)) return {type:'info_free',priority:'high',answerKey:'info_free'};
  // "¿Y ese no aporta a AFORE, verdad?" sobre el Plan 1 (caso real 24-oct: recibió otra vez la explicación del Plan 1).
  {
    // "Y ese no aporta a AFORE, ¿verdad?", "En el 1 no contempla incapacidades" (casos reales 24 y 27-oct).
    const m=v.match(/\b(?:ese|este|el plan (?:1|uno)|en el (?:plan )?(?:1|uno)|el (?:1|uno))\s+(?:plan\s+)?no\s+(?:aporta|incluye|tiene|da|cubre|contempla|maneja)\s+(?:a\s+|al\s+|el\s+|la\s+|las\s+)?(afore|infonavit|incapacidad\w*)\b/);
    if(m) return {type:'plan1_no_afore',priority:'high',answerKey:'plan1_no_afore',feature:/incapacidad/.test(m[1])?'incapacidades':'afore'};
  }
  // Ya tiene una pensión (invalidez, cesantía…): caso para un asesor.
  if(!/\bno (?:estoy|soy)\s+pensionad/.test(v) && /\b(?:estoy|ya estoy|soy|ya soy)\s+pensionad[oa]\b|\bpensionad[oa]\s+por\b|\btengo (?:una )?pension (?:de|por)\b/.test(v)) return {type:'already_pensioned',priority:'high',answerKey:'already_pensioned'};
  // "¿Qué plan me conviene?" / "en tu experiencia, ¿cuál conviene más?"
  if(/\b(?:que|cual)\s+(?:plan\s+)?(?:me\s+)?(?:conviene|recomiendas|recomienda|sugieres|es mejor)\b|\ben tu experiencia\b|\bcual (?:de los dos|plan) (?:me )?(?:conviene|recomiendas)\b/.test(v)) return {type:'which_plan',priority:'high',answerKey:'which_plan'};
  // "¿Me podrías proporcionar una página?" (caso 17-oct): la página oficial de MARTCOM.
  if(/\b(pagina|pagina web|sitio|sitio web|web|internet|facebook|redes sociales|link|enlace)\b/.test(v)&&/\b(tienen|tiene|hay|cual es|me (?:das|da|pasas|pasa|proporcionas|proporciona|compartes|comparte|podrias|podria)|donde (?:puedo|veo)|para conocer|para ver|para verificar)\b/.test(v)) return {type:'website',priority:'high',answerKey:'website'};
  // La página del anuncio se llama "Seguro Social Integral": hay quien cree que habla con el IMSS.
  if(/\b(?:son|eres|es|estoy hablando con|hablo con)\s+(?:el |del |de el )?imss\b|\b(?:son|es|eres)\s+(?:de |del )?gobierno\b|\bson oficiales\b|\bseguro social integral\b/.test(v)) return {type:'are_you_imss',priority:'high',answerKey:'are_you_imss'};
  if(isRequirementsQuestion(v)) return {type:'requirements',priority:'high',answerKey:'requirements'};
  const asksRegisteredSalary=/\b(?:que|cual|cuanto|de cuanto)\b.{0,35}\b(?:salario|sueldo)\b.{0,35}\b(?:cotizado|registrado|maneja|manejan|manejas|tiene|es|pones|ponen|usan|registran|cotizar)\b|\b(?:salario|sueldo)\b.{0,35}\b(?:cotizado|registrado|maneja|manejan|manejas|pones|ponen|para cotizar)\b/.test(v);
  // "¿Con ese salario registrado me conviene para una buena pensión?" no es solo el dato del salario.
  if(/\b(salario|sueldo)\b/.test(v) && /\b(pension\w*|jubil\w*|conviene|me sirve|me ayuda|alcanza)\b/.test(v)) return {type:'salary_pension',priority:'high',answerKey:'salary_pension'};
  if(asksRegisteredSalary) return {type:'registered_salary',priority:'high',answerKey:'registered_salary'};
  // Ubicación, legitimidad y "con qué empresa" son preguntas distintas (antes compartían
  // una sola respuesta y "un seguro que me cubra" se tomaba como desconfianza).
  // "Dónde se. Ubican / Yo soy de puebla" (10-nov): el punto en medio impedía reconocer la pregunta.
  // 29-nov (#12521): "Dime rndonde estas uvicada".
  const vl=v.replace(/[.,;:]+\s*/g,' ').replace(/\s+/g,' ').replace(/\buvic/g,'ubic').replace(/\brn ?donde\b/g,'en donde');
  const asksLocation=/\b(donde (?:te|se|los|lo) (?:encuentro|encuentran|ubicas|ubican|ubico)|donde se (?:encuentran|ubican))\b/.test(vl)
    || /\b(donde (?:te|se|los|lo) (?:encuentro|encuentran|ubicas|ubican|ubico)|donde se (?:encuentran|ubican)|donde (?:estan|esta|queda|quedan|se ubica)|en donde (?:estan|esta)|ubicacion|ubicados|ubicada|ubicas|oficinas?|direccion|domicilio de (?:la empresa|ustedes))\b/.test(vl)
    || /\b(?:ustedes\s+)?(?:estan|se encuentran|son|atienden|tienen (?:oficina|sucursal)\w*)\s+(?:de|en)\s+(?!el plan|la afiliacion|el imss|linea|horario|confianza|verdad|proceso|tramite|espera|acuerdo)[a-z]{4,}/.test(v) && /[?¿]|\b(?:ustedes|estan|sucursal|oficina)\b/.test(String(text))
    || /\b(?:hay|tienen)\s+(?:sucursal|oficina)\w*\b/.test(v)
    // "¿De qué ciudad es la empresa?" (23-nov: recibió la recomendación del plan y lo tuvo que repetir).
    || /\b(?:de|en) (?:que|cual) (?:ciudad|estado)\b/.test(v)
    || /\b(?:en )?(?:toda la republica|todo el pais|todo mexico|toda la republica mexicana|cualquier estado|otro estado|mi estado|foraneos?)\b/.test(v)
    // 14-dic: "De dónde eres" (#13179); "vivo en Huatulco, ¿aplica aquí?" (#13133).
    || /\bde donde (?:eres|son|es usted|es la empresa|es martcom|me escribes|me escriben|llama|llaman|llamas|habla|hablan|me habla|me hablan|me llaman|me llama|nos llaman)\b/.test(v)
    // 22-dic (#13509): "¿dónde se ubican las empresas en las que dan de alta?" recibió los requisitos.
    || /\b(?:donde|en donde)\s+(?:se\s+)?(?:ubican|ubica|estan|esta|quedan)\s+(?:las|la|sus|su)\s+(?:empresas?|oficinas?)\b/.test(v)
    || /\b(?:aplica|aplican|sirve|funciona|atienden|trabajan|se puede)\s+(?:aqui|aca|alla|para aca|en mi (?:estado|ciudad|municipio|pueblo)|en (?:esta|esa) (?:ciudad|zona|bahia\w*|region))\b/.test(v);
  const asksLegitimacy=/\b(?:sea|es|son|ser|sean) seri[oa]s?\b|\bseriedad\b/.test(v) || /\b(es legal|son legales|legalidad|certeza|que tan seguro|seguro sea|es seguro hacerlo|que garantia|garantia tengo|es verdad|no es fraude|es legitimo|es real|son reales|estafa\w*|fraude|fraudes|confiable|confiables|es seguro esto|es de confianza|no me (?:van a )?(?:estafar|robar)|me (?:van a )?dar de baja)\b/.test(v) && !/\bmodalidad\b|\bm40\b/.test(v);
  // "¿A qué nombre de empresa es la alta?" (caso real 30-oct: "no compartimos el nombre" generó desconfianza). Confirmado 2-nov.
  if(/\b(?:nombre de (?:la )?empresa|a nombre de (?:que|cual) empresa|(?:a|con|en) que empresa|cual (?:es|seria) la empresa|que empresa (?:es|seria|me)|razon social)\b/.test(v) && !/\b(?:donde|ubica\w*|estaf\w*|fraude|confia\w*|seguro que)\b/.test(v)) return {type:'company_name',priority:'high',answerKey:'company_name'};
  const asksCompany=/\b(razon social|cual es la empresa|que empresa|con que empresa|nombre de la empresa|cuantos patrones|con cuantos patrones|quien (?:seria|es) (?:mi )?patron)\b/.test(v);
  if([asksLocation,asksLegitimacy,asksCompany].filter(Boolean).length>1) return {type:'trust',priority:'high',answerKey:'trust'};
  if(asksLocation && !/\b(?:infonavit|afore|plan\s*[12]|semanas)\b/.test(v) && !/\b(?:mi direccion|direccion (?:en|de) (?:el|la|mi) (?:ine|credencial)|vivo en|estoy viviendo|vivia en)\b/.test(v)) return {type:'location',priority:'high',answerKey:'location'};
  if(asksLegitimacy) return {type:'legitimacy',priority:'high',answerKey:'legitimacy'};
  if(asksCompany) return {type:'operational_model',priority:'high',answerKey:'operational_model'};
  // "¿Me timbran recibos de nómina?" (caso real 24-oct): no timbramos (confirmado 26-oct).
  if(/\btimbr\w*\b|\brecibos? de nomina\b/.test(v)) return {type:'payroll_receipts',priority:'high',answerKey:'payroll_receipts'};
  // "A mí me dieron costo de 1000", "yo estaba pagando 950", "en otro lado cobran menos" (casos reales 24 y 25-oct).
  if(!/\bde baja\b/.test(v) && /\b(?:me (?:dieron|dijeron|cobraban|cobran|ofrecieron)|estaba pagando|pagaba|yo pago|en otro lado|en otra parte|otra empresa|otro asesor|de otro telefono)\b.{0,40}(?:\$\s?\d{3,4}|\b(?!(?:19|20)\d\d\b)\d{3,4}\s*(?:pesos|mensuales|al mes|mxn)?\b|\b(?:precio|costo|mas barato|menos)\b)|\b(?:otro precio|precio diferente|mas barato|subio el (?:costo|precio)|me dieron otro precio)\b/.test(v) && !/\bno (?:tengo|puedo|me alcanza)\b/.test(v)) return {type:'other_price',priority:'high',answerKey:'other_price'};
  // 10-dic (#13038): "acabo de inscribirme en mod. 40".
  if(/\bmodalidad\s*(?:40|cuarenta)\b|\bm40\b|\bmod\.?\s*40\b/.test(v)) return {type:'modality_40',priority:'high',answerKey:'modality_40'};
  if(/\b(que modalidad|cual modalidad|en que modalidad|alguna modalidad|por modalidad|es modalidad|modalidad (?:10|40|diez|cuarenta)|modalidad (?:manejan|atienden|es|o como))\b/.test(v) && !/\b(?:enfermedad\w*|preexistent\w*|padecimiento\w*|limitacion\w*|no aplican|primer ano)\b/.test(v.replace(/ñ/g,'n'))){
    return {type:'modality',priority:'high',answerKey:'modality'};
  }
  if(/\bincapacidad(?:es)?\b/.test(v) && /\b(cobrar|cobro|cobran|cobra|pagan|paga|pagarian|cubre|cubren|incluye|agarr\w*|agarias|dan|tengo derecho|aplica|manejan|tienen|saber|requiere|se requiere)\b/.test(v)){
    return {type:'disability',priority:'high',answerKey:'disability',maternity:/\b(maternidad|embaraz\w*|parto)\b/.test(v)};
  }
  if(/\bcomo (?:puedo|le hago|hago|se hace|seria|es) (?:para )?(?:cotizar|empezar|iniciar|darme de alta|dar de alta|afiliarme|contratar|inscribirme|el tramite|el proceso)\b|\bcomo me (?:doy|dan|puedo dar) de alta\b|\bcomo (?:se puede|puedo|podria) hacer(?:lo| eso| el tramite)?\b(?! (?:esas |las |mis )?aportaciones)|\bque (?:hay|tengo) que hacer\b|\bcomo (?:es|funciona) el (?:tramite|proceso)\b|\bque (?:tengo|debo) que hacer para (?:empezar|iniciar|afiliarme|darme de alta)\b/.test(v)){
    return {type:'how_to_start',priority:'high',answerKey:'how_to_start'};
  }
  // Preguntas sobre jubilación o pensión: dependen del caso; se responde con honestidad
  // y se ofrece seguir sumando semanas, en vez de un respaldo genérico.
  // 30-nov (#12561, #12570): "busco la forma para pensarme" (pensionarme), "ustedes ven los trámites para pensionarse".
  const pv=v.replace(/\bpara pensarme\b/g,'para pensionarme');
  const pensionWord=/\b(jubil\w*|pension\w*)\b/.test(pv);
  const pensionAsk=/\b(que pasa si|que sucede si|informacion|ayudar|ayuda|ayudarme|puedo|podre|podria|voy a poder|me toca|cuando|cuanto|cuantos|que edad|a que edad|requisitos|ya tengo las semanas|me falta|me faltan|tendria que|tengo que|la forma|la manera|tramites?|asesoria)\b/.test(pv);
  if(pensionWord && pensionAsk) return {type:'pension_general',priority:'high',answerKey:'pension_general'};
  // Las preguntas por un plan concreto conservan el contexto del plan.
  // "Ok y por curiosidad el plan 2 cuál sería" (caso real 21-oct: recibió la cobertura del Plan 1).
  if(/\b(?:y\s+)?(?:el\s+)?plan\s*(?:2|dos)\s+(?:cual|como|que)\s+(?:seria|es|sera|incluye|trae)\b|\b(?:como|cual|que)\s+(?:es|seria)\s+el\s+plan\s*(?:2|dos)\b|^(?:y\s+)?(?:el\s+)?plan\s*(?:2|dos)\s*\?/.test(v+(/[?¿]/.test(String(text))?' ?':''))) return {type:'services',priority:'high',answerKey:'services',plan:'plan_2'};
  if(/\b(?:y\s+)?(?:el\s+)?plan\s*(?:1|uno)\s+(?:cual|como|que)\s+(?:seria|es|sera|incluye|trae)\b|\b(?:como|cual|que)\s+(?:es|seria)\s+el\s+plan\s*(?:1|uno)\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_1'};
  // "¿Y lo del Infonavit dónde queda?" (caso real 21-oct: recibió la ubicación de la oficina).
  if(/\b(?:lo del|y el|y la|el|la)\s+(?:infonavit|afore)\b.{0,25}\b(?:donde queda|donde entra|como queda|que pasa|no viene|no incluye|no entra|tambien)\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_2'};
  // "¿Dónde pagaría?" / "¿cómo se paga?" antes de iniciar (caso real 21-oct, sin respuesta).
  if(!/\b(?:pago|pagar|pagaria)\s+menos\b/.test(v)&&/\b(?:donde|como|en donde|por donde|de que forma|en que forma)\s+(?:se\s+)?(?:pagaria|pago|paga|pagaria yo|tengo que pagar|hago el pago|deposito|pagar)\b|\b(?:formas?|metodos?|medios?)\s+de\s+pago\b/.test(v)) return {type:'payment_method',priority:'high',answerKey:'payment_method'};
  // "Me va a cotizar con muy poco" (salario registrado de $480, caso real 21-oct).
  if(/\bcotizar?\w*\s+con\s+(?:muy\s+)?poco\b|\b(?:salario|sueldo)\s+(?:muy\s+)?(?:bajo|poquito|poco)\b|\bcotiza\w*\s+(?:muy\s+)?bajo\b/.test(v)) return {type:'salary_pension',priority:'high',answerKey:'salary_pension'};
  if(/\bbeneficios?\s+(?:del|de el|de|que (?:tiene|da|incluye) el)\s+plan\s*(?:2|dos)\b|\bplan\s*(?:2|dos)\b.{0,15}\bbeneficios?\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_2'};
  if(/\bbeneficios?\s+(?:del|de el|de|que (?:tiene|da|incluye) el)\s+plan\s*(?:1|uno)\b|\bplan\s*(?:1|uno)\b.{0,15}\bbeneficios?\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_1'};
  if(/\bque incluye (?:el )?plan\s*(1|uno)\b|\bplan\s*(?:1|uno)\b.{0,12}\b(?:que (?:me )?incluye|incluye|que trae|que tiene)\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_1'};
  if(/\bque incluye (?:el )?plan\s*(2|dos)\b|\bplan\s*(?:2|dos)\b.{0,12}\b(?:que (?:me )?incluye|incluye|que trae|que tiene)\b/.test(v)) return {type:'services',priority:'high',answerKey:'services',plan:'plan_2'};
  // Solo es pregunta de servicios cuando el cliente realmente pregunta por ellos.
  // Menciones declarativas como "me quedo con el Plan 1" o "quiero el Plan 1"
  // pertenecen al commitment-flow y no deben convertirse en catálogo de planes.
  // "Me interesa mucho el servicio que ofrecen" (13-nov, #11692) es interés, no pregunta por los planes.
  if(!/[?¿]/.test(String(text))&&/^(?:(?:si|pues|pero|y)\s+)?me interesa(?:\s+(?:mucho|bastante))?\s+(?:el|su)\s+servicio(?:\s+que\s+(?:ofrecen|ofreces|manejan))?[ .!]*$/.test(v)) return null;
  if(/\b(que beneficios|beneficios (?:me |nos )?(?:ofrece|ofrecen|tiene|tienen|incluye|da|dan)|que ofrecen|que incluye|que manejan|cuales? (?:son )?(?:los )?(?:paquetes|planes|servicios)|que (?:paquetes|planes|servicios|plan|paquete) (?:tienen|manejan|ofrecen|hay)|no se que plan(?:es)?|diferencia entre (?:el |los )?plan(?:es)?|que diferencia(?:s)? (?:hay|tienen|tiene)|cual es la diferencia|en que (?:es|son|seria) diferentes?|en que (?:se )?diferencian?|que tiene de diferente|explicame (?:los )?(?:dos|ambos)|explicar (?:los )?(?:dos|ambos)|(?:los )?dos planes|ambos planes)\b/.test(v)) return {type:'services',priority:'high',answerKey:'services'};
  // ¿El pago es mensual? Va antes que el precio general para responder la frecuencia.
  // 7-dic (#12886): "me están dando este dinero por mes" (cuenta su pensión) recibió "Sí, el pago es mensual".
  // 14-dic (#13177): "¿Cuántas semanas cotiza cada mes de pago?" recibió "sí, el pago es mensual".
  if(/\bcuantas semanas\b.{0,40}\b(?:cada mes|al mes|por mes|mensual\w*|en un mes|cada pago|por pago|cada mensualidad)\b|\b(?:cada mes|en un mes|cada mensualidad|con cada (?:mes|pago))\b.{0,30}\bcuantas semanas\b/.test(v)) return {type:'weeks_per_month',priority:'high',answerKey:'weeks_per_month'};
  if(/\b(?:es mensual|son mensuales|pago mensual|mensualmente|cada mes|al mes|por mes|cada cuanto (?:se paga|pago|se cobra|hay que pagar)|un solo pago|pago unico|es anual|se paga una vez)\b/.test(v) && !(!/[?¿]/.test(String(text)) && /\b(?:me (?:estan )?(?:dan|dando|pagan|pagando|depositan)|recibo|cobro|gano|me llega)\b/.test(v))) return {type:'payment_frequency',priority:'high',answerKey:'payment_frequency'};
  if(/\b(es gratis|es gratuito|seria gratuito|seria gratis|sin costo|no tiene costo)\b/.test(v)) return {type:'not_free',priority:'high',answerKey:'not_free'};
  if(/\b(tengo que pagar|hay que pagar|se paga|tiene costo|tiene algun costo)\b/.test(v)) return {type:'payment_frequency',priority:'high',answerKey:'payment_frequency'};
  // "¿Te paso mi número de IMSS para que me cotice?" (caso real 20-oct): es el precio; no se necesita el NSS.
  if(/\b(?:me|nos|le)\s+cotic?(?:e|en|es|ce|cen)\b|\buna cotizacion\b|\bcotizarme\b|\bme (?:das|da|pasas|haces|hace) (?:una |la )?cotizacion\b/.test(v)) return {type:'price',priority:'high',answerKey:'price',quote:/\b(?:nss|numero (?:de )?(?:imss|seguro|afiliacion)|curp)\b/.test(v)};
  // "El plan uno, ¿qué costo tiene?", "¿Cuánto me saldría el Plan 2?" (casos reales 26 y 27-oct): solo ese plan.
  {
    const asksPrice=/\b(precio|costo|cuanto cuesta|que cuesta|cuanto sale|cuanto saldria|cuanto me saldria|cuanto es|cuanto seria|cuanto vale)\b/.test(v);
    const one=/\bplan\s*(?:1|uno)\b/.test(v), two=/\bplan\s*(?:2|dos)\b/.test(v);
    if(asksPrice && one!==two) return {type:'services',priority:'high',answerKey:'services',plan:one?'plan_1':'plan_2'};
  }
  if(/\bcuanto (?:seria|es|sale)\s+(?:en|de)\s+(?:tiempo|meses|anos|semanas|pension)\b|\bcuanto tiempo\b/.test(v) && !/\b(precio|costo|cuesta|cobran|mensualidad|pagar|pago)\b/.test(v)) return null;
  // 30-nov (#12460): "el precio está muy accesible" es un comentario, no una pregunta.
  const priceComment=/\bprecio (?:esta|es|me parece) (?:muy )?(?:accesible|bueno|barato|justo|bien)\b/.test(v)&&!/\b(?:cuanto|cual)\b/.test(v)&&!/[?¿]/.test(String(text||''));
  // 17-dic (#13248): "Primero quiero saber todos los pasos, costo y tiempo" recibió dos veces solo los precios.
  if(/\b(?:pasos|proceso|procedimiento|requisitos|tiempo|cuanto tarda|cuanto se tarda|como funciona|como es el tramite)\b/.test(v) && /\b(?:costo|costos|precio|precios|cuanto cuesta|cuanto cobran|cuanto cobra|cuanto sale)\b/.test(v)) return {type:'process_and_price',priority:'high',answerKey:'process_and_price'};
  if(!priceComment&&/\b(precio|precios|costos|honorarios|cuanto cuesta|que cuesta|cuanto cobra|cuanto cobran|cuanto cobrarian|cuanto cobraria|cuanto me cobrarian|mensualidad|costo|cuota|tarifa|cuanto sale|cuanto es|cuanto vale|cuanto seria|cuanto (?:se |le |te )?pagaria|cuanto pago|cuanto (?:tengo|tendria|hay) que (?:aportar|pagar|dar|depositar))\b/.test(v)) return {type:'price',priority:'high',answerKey:'price'};
  if(/\b(quiero vender|quiero revender|quiero comercializar|quiero distribuir|quiero ofrecer (el|su) servicio|vender las afiliaciones|vender afiliaciones|ser distribuidor|ser proveedor|quiero ser asesor|ser asesor comercial|trabajar como asesor|integrarme como asesor|alianza comercial|trabajar con ustedes vendiendo|comercializar afiliaciones|ofrecer afiliaciones a (mis )?clientes|generar afiliaciones para terceros)\b/.test(v)) return {type:'b2b',priority:'critical',answerKey:'b2b'};
  return null;
}

export function directAnswerText(request){
  if(!request) return null;
  if(request.answerKey==='about_us') return 'Somos MARTCOM, una consultoría privada en afiliaciones al IMSS (no somos el IMSS ni una oficina de gobierno). '+SOCIAL_PROOF+' Te damos de alta ante el IMSS como trabajador con un salario diario registrado de $480 MXN: tienes servicio médico y sigues sumando semanas, y con el Plan 2 también aportas a AFORE e INFONAVIT. Todo el trámite es por este medio y el primer pago se hace hasta que tu alta ya aparece vigente.';
  if(request.answerKey==='pension_in_process') return 'Gracias por contarme. Mientras tu pensión está en trámite, lo correcto es que no te afilies: para la solicitud de tu pensión necesitas estar dado de baja, y si te damos de alta se reactiva tu registro y podrías perder el proceso de tu pensión. Te recomiendo esperar a que te la resuelvan. Si tienes otra duda, con gusto te ayudo.';
  if(request.answerKey==='no_afore_needed') return 'No es requisito tener AFORE ni INFONAVIT para afiliarte. El Plan 1 ($1,100 MXN mensuales) te da servicio médico del IMSS y sigues sumando semanas cotizadas; el Plan 2 ($1,500 MXN mensuales) además incluye aportaciones a AFORE y puntos INFONAVIT. ¿Qué te interesa más: servicio médico y semanas, o también AFORE e INFONAVIT?';
  if(request.answerKey==='afore_lookup') return 'Puedes consultar en qué AFORE estás y tu saldo en la página AforeWeb o en la app AforeMóvil, solo con tu CURP; también te lo dicen por teléfono en SAR (SARTEL). Si quieres seguir aportando a tu AFORE, con nosotros el Plan 2 ($1,500 MXN mensuales) incluye aportaciones a tu AFORE, servicio médico del IMSS y semanas cotizadas. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='pension_not_paid') return 'Lamento mucho la situación. Si ya tienes tu pensión y no te la han depositado, eso se aclara directamente con el IMSS, en tu subdelegación o en el área de pensiones que te corresponde, con tu identificación y tu resolución de pensión. Nosotros no gestionamos pagos de pensión: lo que hacemos es la afiliación al IMSS para quien quiere servicio médico o seguir sumando semanas. Si tienes otra duda, con gusto te ayudo.';
  if(request.answerKey==='pension_purpose') return 'Sí, también te ayuda con tu pensión: con nosotros sigues sumando semanas cotizadas ante el IMSS, que es lo que cuenta para pensionarte, y además tienes servicio médico. Cuánto te falta depende de tu caso (en qué año empezaste a cotizar, tus semanas y tu edad). ¿Quieres que lo revisemos?';
  if(request.answerKey==='identity') return 'Me llamo Mia, soy la asistente virtual de MARTCOM.';
  if(request.answerKey==='missed_payment') return 'Si en tu fecha de pago no puedes cubrir la mensualidad, puedes pedir una prórroga de unos días dejando un anticipo de $200. Si el pago no se registra, tu servicio queda en riesgo de baja ante el IMSS. Lo ideal es que tu pago quede registrado antes de la 1:00 p. m. de tu fecha de pago. Y recuerda: el primer pago es hasta que compruebas en el IMSS que tu alta ya está vigente. ¿Te puedo ayudar en algo más?';
  if(request.answerKey==='imss_uninsured_cost') return `${IMSS_UNINSURED_COSTS_TEXT} ${IMSS_EMERGENCY_TEXT} Con el Plan 1, de $1,100 MXN mensuales, tienes el servicio médico del IMSS (consultas, especialistas, estudios, medicamentos y hospitalización) y además sigues sumando semanas. ¿Quieres que te explique cómo funciona?`;
  if(request.answerKey==='beneficiary_timing') return 'A tus beneficiarios los puedes registrar en cuanto tu alta aparezca vigente: el registro se hace en tu clínica del IMSS, en la ventanilla de Afiliación, y ahí te indican los documentos de cada uno. Tu alta, con documentos completos, suele quedar en aproximadamente 48 horas hábiles. ¿Te puedo ayudar en algo más?';
  if(request.answerKey==='process_time') return 'Una vez que recibimos la documentación completa, el proceso suele tomar aproximadamente 48 horas hábiles. El tiempo puede variar según la revisión del caso.';
  if(request.answerKey==='medical_access_scope') return 'Sí. Una vez que tu alta esté vigente, tienes acceso al servicio médico del IMSS como trabajador asegurado: consultas, atención médica, medicamentos, estudios, hospitalización y cirugías cuando sean indicados por el personal médico del IMSS, conforme a sus procesos y reglas. También puedes registrar beneficiarios cuando corresponda. Si tienes una atención específica en mente, dime cuál y te explico cómo aplica.';
  if(request.answerKey==='medical_benefit_followup') return 'Sí. Una vez que tu alta esté vigente, puedes recibir medicamentos y también atención quirúrgica a través del IMSS. En el caso de una cirugía, primero debes ser valorado por el personal médico del Instituto y la cirugía debe ser indicada y programada conforme a sus procesos médicos. Los medicamentos igualmente se entregan cuando son prescritos dentro de la atención del IMSS. Si ya tienes un diagnóstico o sabes qué cirugía necesitas, puedo orientarte sobre el siguiente paso.';
  if(request.answerKey==='medical_specific_procedure') return 'Sí, ese tipo de atención puede realizarse a través del IMSS una vez que tu alta esté vigente. El IMSS te valora y determina médicamente la atención necesaria; la indicación y realización del procedimiento dependen del personal médico del Instituto. Si se trata de una urgencia, no esperes a completar un trámite: acude directamente a Urgencias.';
  if(request.answerKey==='plan_2_contributions') return 'En el Plan 2, la aportación a AFORE se maneja de forma alternada: un mes es de 5.5% y el siguiente de 10%, repitiendo ese esquema. En INFONAVIT, la acumulación estimada es de entre 200 y 250 puntos. Si quieres, también puedo explicarte cómo se integra este beneficio con el resto del Plan 2.';
  if(request.answerKey==='are_you_imss') return 'No, no somos el IMSS. Soy Mia de MARTCOM, una consultoría que realiza tu afiliación ante el IMSS: tu alta queda registrada en el IMSS y, cuando esté vigente, puedes verificarla tú mismo en la app IMSS Digital o en tu clínica.';
  if(request.answerKey==='website') return 'Claro, nuestra página es https://martcom-econtact.mx/ y ahí encuentras nuestros datos de contacto. Además, cuando tu alta esté vigente puedes comprobarla tú mismo directamente con el IMSS, en la app IMSS Digital o en tu clínica.';
  if(request.answerKey==='missing_weeks') return `Las semanas que no te aparecen se aclaran directamente en tu clínica del IMSS, y para hacerlo necesitas estar dado de alta: ya activo con nosotros, acudes a tu clínica a solicitar la aclaración de tus semanas. Mientras tanto, con tu alta sigues sumando semanas nuevas y tienes servicio médico del IMSS.${request.pre1997 ? ' Como empezaste a cotizar antes del 1 de julio de 1997, tu caso se revisa con la Ley 73: necesitas al menos 13 meses de afiliación antes de tramitar tu pensión para reactivar tus derechos.' : ''} ¿Quieres que te explique cómo funciona el Plan 1, de $1,100 MXN mensuales?`;
  if(request.answerKey==='working_no_imss') return 'Sí se puede: aunque trabajes, si tu patrón no te tiene dado de alta en el IMSS, con nosotros puedes afiliarte, tener servicio médico y seguir sumando semanas. El Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='fees') return 'Nuestros honorarios son la mensualidad del plan: $1,100 MXN al mes en el Plan 1 o $1,500 MXN al mes en el Plan 2. No cobramos una cuota de activación aparte, y el primer pago se hace hasta que tu alta esté vigente ante el IMSS. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='missing_docs'){
    const parts=[];
    if(request.noNss) parts.push('si no tienes tu NSS, con tu CURP lo podemos localizar, y si nunca has tenido uno, se puede tramitar uno nuevo');
    if(request.noIne) parts.push('si todavía no tienes tu INE, podemos empezar con tu CURP y la INE la envías cuando la tengas');
    return `No te preocupes: ${parts.join('; ')}. Para iniciar me basta con tu CURP. ¿Quieres que iniciemos tu trámite?`;
  }
  if(request.answerKey==='few_weeks_left'){
    const months=Math.max(1,Math.ceil(request.weeks/4.3));
    return `Con nosotros sumas alrededor de 4 semanas cotizadas por cada mes, así que ${request.weeks} semanas se completan en aproximadamente ${months} ${months===1?'mes':'meses'}.${request.pre1997?' Como empezaste a cotizar antes del 1 de julio de 1997 (Ley 73), además necesitas al menos 13 meses de afiliación antes de tramitar tu pensión para reactivar tus derechos.':' Si empezaste a cotizar antes del 1 de julio de 1997 (Ley 73), además necesitas al menos 13 meses de afiliación antes de tramitar tu pensión.'} El Plan 1 cuesta $1,100 MXN mensuales e incluye servicio médico del IMSS. ¿Quieres que iniciemos tu trámite?`;
  }
  if(request.answerKey==='beneficiary'&&request.employed) return 'Si ya estás cotizando con tu patrón, a tu pareja la registras como beneficiaria directamente en tu clínica del IMSS (en la ventanilla de Afiliación), aunque vivan en unión libre; ese trámite no lo hacemos nosotros. Si más adelante dejas de trabajar, con nosotros puedes seguir cotizando y mantener a tus beneficiarios. ¿Te puedo ayudar en algo más?';
  if(request.answerKey==='beneficiary') return `Sí. Con tu alta con nosotros puedes registrar como beneficiarios a ${request.partner?'tu pareja (aunque vivan en unión libre)':'tu pareja'}, a tus hijos menores de 16 años y a tus padres, sujeto a validación del IMSS. Está incluido desde el Plan 1, de $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?`;
  if(request.answerKey==='info_free') return 'No, la información no tiene ningún costo: con gusto te resuelvo tus dudas por aquí. Solo pagas la mensualidad del plan si decides afiliarte: el Plan 1 cuesta $1,100 MXN al mes y el Plan 2 $1,500 MXN al mes. ¿Qué te gustaría saber?';
  if(request.answerKey==='plan1_no_afore'&&request.feature==='incapacidades') return 'Al contrario: el Plan 1 ($1,100 MXN mensuales) sí incluye incapacidad por enfermedad, conforme a las reglas del IMSS, además de servicio médico y semanas cotizadas. Lo que no manejamos en ningún plan es la incapacidad por accidente o riesgo de trabajo, porque no trabajas para nosotros. El Plan 2 ($1,500 MXN mensuales) suma además AFORE e INFONAVIT. ¿Cuál te interesa más?';
  if(request.answerKey==='testimonials') return 'Claro. Puedes ver lo que opinan nuestros clientes en nuestra página de Facebook, Consultoría en Afiliaciones Martcom, en la sección de recomendaciones. Llevamos 5 años en el mercado y más de 5,000 clientes afiliados en toda la República. Y tu mejor respaldo es que primero queda tu alta, la compruebas tú mismo en la app IMSS Digital o en tu clínica, y hasta entonces haces tu primer pago. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='what_is_martcom') return 'MARTCOM es una consultoría privada que gestiona afiliaciones ante el IMSS: te damos de alta para que tengas servicio médico del IMSS y sigas sumando semanas cotizadas, con un salario diario registrado de $480 MXN. Llevamos 5 años en el mercado y más de 5,000 clientes afiliados en toda la República. Yo soy Mia, la asistente virtual de MARTCOM. ¿Quieres que te explique cómo funciona el Plan 1?';
  if(request.answerKey==='send_weeks') return 'Claro, envíame por aquí tu reporte de semanas cotizadas (foto o PDF) y lo revisamos para decirte cómo te conviene continuar.';
  if(request.answerKey==='data_correction') return `Entiendo. Corregir datos como tu nombre o tu fecha de nacimiento ante el IMSS depende de cada caso, así que es mejor que lo revise un asesor contigo. ${CALL_OFFER_TEXT}`;
  if(request.answerKey==='process_time_urgent') return 'Con tus documentos completos, el alta suele quedar en aproximadamente 48 horas hábiles. Si me compartes hoy tu CURP, NSS e INE, la iniciamos de inmediato para que llegues a tiempo. El primer pago se hace hasta que tu alta ya aparece vigente. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='pension_amount') return 'El monto exacto de tu pensión lo calcula el IMSS, no nosotros. En Ley 73 depende de tus semanas cotizadas, de tu edad al pensionarte y de tu salario promedio de los últimos 5 años; en Ley 97, de lo que tengas ahorrado en tu AFORE. Con nosotros sigues sumando semanas con un salario diario registrado de $480 MXN y recuperas tu derecho a pensionarte. Para darte un estimado con tus datos, ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.';
  if(request.answerKey==='office_visit') return 'Atendemos en línea a clientes de todo el país, por eso no manejamos citas en oficina: nuestra operación está en la Ciudad de México y todo el trámite se hace por este WhatsApp, sin que tengas que trasladarte. '+PAY_AFTER+' '+SOCIAL_PROOF+' Si quieres platicar tus dudas a detalle, ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.';
  if(request.answerKey==='company_workers') return 'El costo es por persona: el Plan 1 es de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales (el Plan 2 además contempla AFORE e INFONAVIT). Para afiliar a varios trabajadores y ver lo de la facturación, lo mejor es que un asesor lo revise contigo directamente: ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.';
  if(request.answerKey==='invoice') return 'Para darte el dato correcto sobre la facturación prefiero que te lo confirme un asesor: ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.';
  if(request.answerKey==='registration_how') return 'Quedas dado de alta ante el IMSS como trabajador de una empresa: manejamos varias y una te queda asignada al momento de tu afiliación. La puedes verificar en tu documento de vigencia, en la app IMSS Digital o en tu clínica. Los pagos son mensuales, por transferencia o depósito, y las cuentas te las comparte Cobranza cuando tu alta ya aparece vigente. ¿Tienes alguna otra duda o quieres que iniciemos tu trámite?';
  if(request.answerKey==='contact_channels') return 'Este número no recibe llamadas, pero todo el trámite se hace por este WhatsApp: aquí te atendemos Mia y el equipo de MARTCOM, y por aquí mismo recibes tu documento de vigencia. Si te queda mejor que te expliquen por teléfono, ¿prefieres que un asesor te llame unos minutos? Dime sí y a qué hora te queda bien, y te marcamos a este número.';
  if(request.answerKey==='drop_guarantee') return 'Es una duda muy válida. Primero va tu alta: cuando ya aparece vigente ante el IMSS te enviamos tu documento de vigencia y tú mismo lo puedes comprobar en la app IMSS Digital o en tu clínica. Hasta entonces haces tu primer pago, así que primero compruebas y después pagas. Mientras sigas al corriente con tu mensualidad, tu alta se mantiene activa. '+SOCIAL_PROOF+' ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='tax_certificate') return 'No te preocupes: para iniciar no necesitas la Constancia de Situación Fiscal, aunque seas ama de casa o no trabajes. Solo necesitamos tu CURP, NSS e INE. La constancia se pide hasta que llevas 3 meses con nosotros y, para entonces, te decimos cómo obtenerla. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='still_covered') return `No hay problema, no tienes que esperar a que se venza. Podemos dejar tu trámite listo desde ahora y programar tu alta para que empiece justo cuando termine tu vigencia actual, así no te quedas sin servicio ni pagas doble. El primer pago se hace hasta que tu nueva alta ya aparece vigente. ${SCHEDULE_OFFER_MARK}`;
  if(request.answerKey==='plan1_afore_question') return 'El Plan 1 ($1,100 MXN mensuales) cubre el servicio médico del IMSS y tus semanas cotizadas, pero no incluye aportaciones a AFORE ni puntos INFONAVIT. Si quieres que también se aporte a tu AFORE, eso lo incluye el Plan 2, de $1,500 MXN mensuales. ¿Cuál te interesa más?';
  if(request.answerKey==='weeks_status'){
    const n=request.weeks, ley=request.ley;
    const time=missing=>{const months=Math.max(1,Math.ceil(missing/4.3));return months>=24?`unos ${Math.round(months/12)} años`:`unos ${months} ${months===1?'mes':'meses'}`;};
    const plan='Con el Plan 1 ($1,100 MXN mensuales) te damos de alta ante el IMSS con un salario diario registrado de $480 MXN: sigues sumando semanas y tienes servicio médico.';
    if(ley===73&&n>=500) return `¡Buena noticia! Con ${n} semanas en Ley 73 ya cumples las 500 semanas mínimas. Para tramitar tu pensión te falta reactivar tus derechos: necesitas al menos 13 meses de afiliación, y eso es justo lo que hacemos. ${plan} ¿Quieres que iniciemos tu trámite?`;
    if(ley===73) return `Con ${n} semanas en Ley 73 te faltan unas ${500-n} para las 500 mínimas. Con nosotros sumas alrededor de 4 semanas por mes, así que te tomaría ${time(500-n)}; además necesitas al menos 13 meses de afiliación antes de tramitar tu pensión. ${plan} ¿Quieres que iniciemos tu trámite?`;
    if(ley===97&&n>=800) return `Con ${n} semanas ya tienes las 800 semanas mínimas de la Ley 97. Mientras llegas a la edad para pensionarte, puedes seguir sumando semanas y tener servicio médico. ${plan} ¿Quieres que iniciemos tu trámite?`;
    if(ley===97) return `Con ${n} semanas en Ley 97 te faltan unas ${800-n} para las 800 mínimas. Con nosotros sumas alrededor de 4 semanas por mes, así que te tomaría ${time(800-n)}. ${plan} ¿Quieres que iniciemos tu trámite?`;
    return `Gracias por el dato: ${n} semanas. Si empezaste a cotizar antes del 1 de julio de 1997 (Ley 73) se necesitan 500 semanas, y si fue después (Ley 97), 800. ¿Recuerdas en qué año empezaste a cotizar? Con eso te digo cuánto te falta.`;
  }
  if(request.answerKey==='plan1_confirm') return 'Sí, el Plan 1 ($1,100 MXN mensuales) incluye la continuación de tus semanas cotizadas con un salario diario registrado de $480 MXN, además del servicio médico del IMSS para ti y tus beneficiarios. Lo único que no incluye son las aportaciones a AFORE e INFONAVIT, que van en el Plan 2. ¿Quieres que iniciemos tu trámite con el Plan 1?';
  if(request.answerKey==='pay_to_imss') return 'No, tú no le pagas directo al IMSS. Pagas solo tu mensualidad a MARTCOM ($1,100 MXN en el Plan 1 o $1,500 MXN en el Plan 2) y con eso quedas dado de alta ante el IMSS con un salario diario registrado de $480 MXN. El primer pago se hace hasta que tu alta ya aparece vigente, por transferencia, depósito u OXXO. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='plan1_no_afore') return 'Correcto: el Plan 1 ($1,100 MXN mensuales) incluye servicio médico del IMSS y semanas cotizadas, pero no aportaciones a AFORE ni puntos INFONAVIT. Si quieres que también se aporte a tu AFORE, eso lo incluye el Plan 2, de $1,500 MXN mensuales. ¿Cuál te interesa más?';
  if(request.answerKey==='are_you_ai') return 'Sí, soy Mia, la asistente virtual de MARTCOM. Con gusto te resuelvo tus dudas por aquí, y si prefieres hablar con una persona del equipo, también te puedo comunicar con un asesor. ¿En qué te ayudo?';
  // 17-nov (pedido de Dirección): Mia sigue la conversación en vez de pasarla al equipo.
  if(request.answerKey==='weeks_review') return 'Con gusto revisamos tu caso. Para saber qué opciones tienes, ¿hace cuánto dejaste de cotizar y, más o menos, en qué año empezaste a cotizar?';
  if(request.answerKey==='nss_lookup') return 'No te preocupes: para empezar no necesitas tener tu NSS a la mano. Con tu CURP podemos localizarlo, y también lo puedes consultar en la app IMSS Digital o en la página del IMSS. ¿Quieres que te explique cómo funciona el plan?';
  if(request.answerKey==='other_services') return 'Nuestro servicio es la afiliación al IMSS: te damos de alta para que tengas servicio médico y sigas sumando semanas cotizadas. Tenemos dos planes: el Plan 1 de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales, que además aporta a AFORE e INFONAVIT. Si buscas algo distinto, cuéntame qué necesitas y con gusto lo reviso.';
  if(request.answerKey==='financing') return 'No, no manejamos financiamiento. El pago es mensual: el Plan 1 cuesta $1,100 MXN y el Plan 2 $1,500 MXN, y el primer pago se hace hasta que tu alta ya esté vigente ante el IMSS. ¿Quieres que te explique cuál te conviene?';
  if(request.answerKey==='pension_letter') return 'Sí, te damos la carta patronal para tu solicitud de pensión, una vez que tu alta esté vigente con nosotros. Recuerda que si tu caso es Ley 73 necesitas al menos 13 meses de afiliación antes de tramitar tu pensión. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='employer_letter') return 'Sí brindamos carta patronal, pero para el trámite de pensión y el trámite de guardería. Para la Modalidad 40 no se ocupa, ya que son trámites independientes entre la clínica y la empresa. ¿Quieres que te explique cómo funciona nuestro servicio?';
  if(request.answerKey==='advisor_topic') return 'Ese tema lo revisa directamente un asesor para darte la información correcta de tu caso. ¿Quieres que te comunique con un asesor?';
  if(request.answerKey==='higher_salary') return 'Por el momento manejamos dos planes, ambos con un salario diario registrado de $480 MXN: el Plan 1 de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales. Si necesitas cotizar con un salario más alto, un asesor te puede orientar. ¿Quieres que te comunique con un asesor?';
  if(request.answerKey==='preexisting') return 'No, no hay ningún problema: con tu alta vigente el IMSS te atiende también por enfermedades que ya tengas, sin limitaciones por ser preexistentes. El Plan 1 cuesta $1,100 MXN mensuales y el Plan 2 $1,500 MXN mensuales. ¿Quieres que te explique cuál te conviene?';
  if(request.answerKey==='employment_proof') return 'Te soy transparente: eso no es posible con nuestro servicio. Comprobantes como recibos de nómina, contrato o domicilio del patrón, o la garantía de permanecer años con la misma empresa, los puede solicitar quien labora de manera normal para una empresa. Con nosotros no trabajas para la empresa: rentas el servicio de afiliación. Tu alta queda registrada ante el IMSS, sigues sumando semanas y tienes servicio médico, y la puedes comprobar en la app IMSS Digital o en tu clínica. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='has_doubts') return 'Claro, dime tus dudas y con gusto te las resuelvo.';
  if(request.answerKey==='rights_recovery') return 'Para recuperar tu vigencia de derechos con la Ley 73 necesitas mantener tu afiliación al menos 13 meses antes de tramitar tu pensión. Con nosotros quedas dado de alta ante el IMSS, sigues sumando semanas y además tienes servicio médico; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='credit_price') return INFONAVIT_CREDIT_PRICE_TEXT;
  if(request.answerKey==='credit_plan2') return INFONAVIT_CREDIT_PLAN2_TEXT;
  if(request.answerKey==='credit_payment') return INFONAVIT_CREDIT_PAYMENT_TEXT;
  if(request.answerKey==='pension_already_granted') return 'Entiendo tu situación. Si ya estás pensionado, nosotros no podemos cambiar el monto de tu pensión ni corregir periodos que el IMSS no te reconoció: eso se aclara directamente en tu subdelegación del IMSS, con tus comprobantes de esos años. Nuestro servicio es la afiliación al IMSS para quien quiere servicio médico o seguir sumando semanas. Si quieres, un asesor puede orientarte sobre tu caso. ¿Quieres que te comunique con un asesor?';
  if(request.answerKey==='business_hours') return 'Atendemos de lunes a domingo de 7:00 a.m. a 9:00 p.m. por este WhatsApp. Si ahorita no puedes, no te preocupes: ¿prefieres que un asesor te llame más tarde? Dime a qué hora te queda bien y te marcamos a este número.';
  if(request.answerKey==='infonavit_credit_eligibility') return 'Con el Plan 2 acumulas puntos INFONAVIT mientras estés dado de alta. El crédito lo otorga directamente el INFONAVIT cuando cumples sus requisitos (como los puntos y el tiempo cotizando), así que nosotros no podemos garantizarlo; lo que sí hacemos es que sigas sumando. ¿Quieres que iniciemos tu trámite con el Plan 2?';
  if(request.answerKey==='afore_statement') return 'El estado de cuenta de tu AFORE lo pides directamente con tu AFORE, en su app o en la app AforeMóvil; nosotros no hacemos ese trámite. Lo que hacemos es darte de alta ante el IMSS para que tengas servicio médico, sigas sumando semanas y, con el Plan 2, también se aporte a tu AFORE. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='advice_cost') return 'La asesoría no tiene costo: revisar tu caso y resolver tus dudas es gratis. Solo pagas la mensualidad del plan que elijas (Plan 1 de $1,100 MXN o Plan 2 de $1,500 MXN), y el primer pago es hasta que tu alta ya aparece vigente ante el IMSS. ¿Me cuentas tu caso para orientarte?';
  if(request.answerKey==='voice_note_ok') return 'Claro, puedes mandarme una nota de voz y la escucho. Cuéntame con calma tu situación y te oriento.';
  // 10-dic (#13012, regla del equipo): las semanas descontadas por el retiro por desempleo se recuperan devolviendo
  // completo lo que se recibió; el trámite es directo en el IMSS.
  if(request.answerKey==='unemployment_withdrawal' && request.recover) return 'Sí se pueden recuperar: las semanas que te descontaron por el retiro por desempleo se recuperan si devuelves la cantidad completa que recibiste. Ese trámite se hace directamente en el IMSS, porque solo ellos pueden hacer ese ajuste. Mientras tanto, con nosotros puedes seguir sumando semanas nuevas y tener servicio médico del IMSS; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='unemployment_withdrawal' && request.narrative) return 'Gracias por contarme. Ten en cuenta que al hacer un retiro por desempleo de tu AFORE se descuentan semanas cotizadas, así que conviene revisar tu constancia de semanas actualizada. Lo que sí puedes hacer es seguir sumando semanas nuevas: con nosotros te damos de alta ante el IMSS mes a mes y además tienes servicio médico; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='unemployment_withdrawal') return 'Sí afecta: al hacer un retiro por desempleo de tu AFORE se descuentan semanas cotizadas, y esas semanas ya no se toman en cuenta para tu pensión. Lo que sí puedes hacer es seguir sumando semanas nuevas: con nosotros te damos de alta ante el IMSS mes a mes y además tienes servicio médico; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='infonavit_withdrawal') return 'Nosotros no hacemos retiros del ahorro de vivienda del INFONAVIT: ese trámite se hace directamente con el INFONAVIT, normalmente cuando te pensionas o si nunca usaste tu crédito. Lo que hacemos es darte de alta ante el IMSS como trabajador para que tengas servicio médico y sigas sumando semanas; con el Plan 2 además se hacen aportaciones a tu AFORE y acumulas puntos INFONAVIT. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='afore_withdrawal') return 'Nosotros no hacemos retiros de AFORE: ese trámite lo haces directamente con tu AFORE. Lo que hacemos es darte de alta ante el IMSS como trabajador, para que tengas servicio médico y sigas sumando semanas. Ojo: el retiro parcial por desempleo normalmente pide que no estés dado de alta como trabajador, así que si piensas hacerlo, conviene hacerlo antes de afiliarte. ¿Quieres que te explique cómo funciona la afiliación?';
  if(request.answerKey==='payment_method') return 'El pago es mensual y se hace hasta que tu alta esté vigente: primero iniciamos tu trámite con tu CURP, NSS e INE, te enviamos tu documento de vigencia para que lo compruebes y después nuestra área de Cobranza te comparte por aquí los datos para pagar por transferencia, depósito u OXXO. Así no pagas nada antes de ver tu alta. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='min_weeks') return `Para pensionarte se necesitan como mínimo 500 semanas cotizadas si eres Ley 73 (empezaste a cotizar antes del 1 de julio de 1997) y 800 semanas si eres Ley 97.${request.pre1997?' Como empezaste a cotizar antes de 1997, tu caso es Ley 73: además necesitas al menos 13 meses de afiliación antes de tramitar tu pensión.':''} Con nosotros sigues sumando semanas y tienes servicio médico del IMSS; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?`;
  if(request.answerKey==='retroactive') return 'No manejamos altas con fecha retroactiva: tu alta cuenta a partir de que se realiza. Lo que sí hacemos es darte de alta ante el IMSS para que tengas servicio médico y sigas sumando semanas desde ahora; el Plan 1 cuesta $1,100 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='needs_weeks') return 'Te podemos ayudar a seguir sumando las semanas que te faltan: te damos de alta ante el IMSS y sigues cotizando, además con servicio médico. Para revisar tu caso, ¿hace cuánto dejaste de cotizar y, más o menos, en qué año empezaste a cotizar?';
  if(request.answerKey==='daycare') return 'Sí. Con tu alta vigente puedes usar la guardería del IMSS cuando corresponda, y nosotros te proporcionamos la carta patronal que el IMSS pide para el trámite de la guardería. El Plan 1, de $1,100 MXN mensuales, incluye servicio médico del IMSS y guardería. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='process_and_price') return 'Así funciona: 1) Me compartes por aquí tu CURP, NSS e INE. 2) Con tus documentos completos, tu alta suele quedar en unas 48 horas hábiles. 3) Te enviamos tu documento de vigencia del IMSS para que lo compruebes. 4) Ya con tu alta vigente haces tu primer pago: el Plan 1 cuesta $1,100 MXN al mes y el Plan 2 $1,500 MXN (agrega AFORE e INFONAVIT); ambos con salario diario registrado de $480 MXN. Así que no pagas nada hasta que compruebes tu alta. ¿Te aparto tu lugar y empezamos?';
  if(request.answerKey==='weeks_per_month') return 'Cada mes que estás dado de alta suma alrededor de 4.3 semanas cotizadas: el IMSS cuenta los días que estás dado de alta (cada 7 días es una semana), así que en un año sumas 52 semanas. ¿Te gustaría que iniciemos tu trámite?';
  if(request.answerKey==='already_insured_ok') return 'No te perjudica en nada. Si ya estás vigente ante el IMSS por tu trabajo, esta alta te beneficia, porque se incrementa tu salario registrado. ¿Seguimos con tu trámite?';
  // 16-dic (#13192): sigue trabajando y pregunta cuántas semanas tiene: primero cómo consultarlas.
  if(request.answerKey==='employed' && request.checkWeeks) return 'Puedes consultar cuántas semanas tienes en la app IMSS Digital o en la página del IMSS, en la opción "Constancia de Semanas Cotizadas"; solo necesitas tu CURP, tu NSS y un correo electrónico. Y mientras trabajes, tu patrón te da el IMSS; cuando dejes de trabajar, con nosotros puedes seguir cotizando sin perder tu servicio médico. ¿Te gustaría que te explique cómo funciona para cuando lo necesites?';
  if(request.answerKey==='employed') return 'Mientras trabajes, tu patrón te da el IMSS. Cuando dejes de trabajar, con nosotros puedes seguir cotizando sin perder tu servicio médico. ¿Te gustaría que te explique cómo funciona para cuando lo necesites?';
  if(request.answerKey==='check_weeks') return 'Puedes consultarlo tú mismo en la app IMSS Digital o en la página del IMSS, en la opción "Constancia de Semanas Cotizadas"; solo necesitas tu CURP, tu NSS y un correo electrónico. Ahí ves cuántas semanas tienes reconocidas y si estás dado de alta actualmente. ¿Quieres que te explique cómo podemos ayudarte a seguir sumando semanas?';
  if(request.answerKey==='already_pensioned') return 'Gracias por contarme. Como ya cuentas con una pensión, tu caso necesita una revisión especial para saber qué te conviene y qué permite el IMSS en tu situación. ¿Quieres que te comunique con un asesor para revisarlo?';
  if(request.answerKey==='which_plan'){
    if(request.plan==='plan_2') return 'Por lo que me cuentas, te conviene el Plan 2 ($1,500 MXN mensuales): además del servicio médico del IMSS y tus semanas, suma aportaciones a tu AFORE y puntos para INFONAVIT. ¿Quieres que iniciemos tu trámite?';
    if(request.plan==='plan_1') return 'Por lo que me cuentas, te conviene el Plan 1 ($1,100 MXN mensuales): tienes servicio médico del IMSS y sigues sumando semanas cotizadas. Si además quisieras aportar a AFORE e INFONAVIT, sería el Plan 2. ¿Quieres que iniciemos tu trámite?';
    return 'Depende de lo que buscas: si quieres servicio médico del IMSS y seguir sumando semanas, el Plan 1 ($1,100 MXN mensuales) es suficiente; si además quieres aportar a tu AFORE y sumar puntos para INFONAVIT, te conviene el Plan 2 ($1,500 MXN mensuales). ¿Te interesa también AFORE e INFONAVIT?';
  }
  if(request.answerKey==='modality_40') return 'La Modalidad 40 es un trámite que haces por tu cuenta directamente ante el IMSS para seguir cotizando, y no incluye servicio médico. Lo nuestro es distinto: tu alta se realiza con una empresa, sigues sumando semanas con un salario diario registrado de $480 MXN y además tienes servicio médico del IMSS; el Plan 1 cuesta $1,100 MXN mensuales. Cuál te conviene más depende de tu caso (si empezaste a cotizar antes o después del 1 de julio de 1997, tus semanas y tus salarios registrados). ¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?';
  if(request.answerKey==='payment_order') return `Primero va tu alta: con tu CURP, NSS e INE realizamos tu registro y, cuando ya aparece vigente ante el IMSS, te enviamos tu documento de vigencia para que puedas comprobarlo. Después de eso realizas tu primer pago.${request.fixed?' La mensualidad es fija: $1,100 MXN en el Plan 1 o $1,500 MXN en el Plan 2, cada mes.':''} ¿Quieres que iniciemos tu trámite?`;
  if(request.answerKey==='salary_pension') return 'Es una buena pregunta. En ambos planes el salario diario registrado es de $480 MXN. Lo que te da el plan es seguir sumando semanas cotizadas. Cuánto sería tu pensión depende de tu caso: si empezaste a cotizar antes o después del 1 de julio de 1997, cuántas semanas tienes y los salarios registrados en tu historial; por eso no puedo asegurarte un monto. Con tu constancia de semanas cotizadas, un asesor puede revisar cómo te conviene. ¿Quieres que te comunique con un asesor?';
  if(request.answerKey==='registered_salary') return 'Ambos planes manejan un salario diario registrado de $480 MXN.';
  if(request.answerKey==='pension_impact') return 'Seguir cotizando semanas puede ayudarte a continuar construyendo tu historial ante el IMSS, pero no puedo asegurarte que tu pensión aumente solo por contratar la afiliación. El monto de una pensión depende de varios datos de tu historial y régimen. Si tu objetivo es pensión, podemos revisar primero tu caso para orientarte sin prometer un incremento que todavía no conocemos.';
  // 19-nov (#11967): antes pedía el NSS para "revisar el caso" sin haber explicado nada; ahora pregunta lo que importa.
  if(request.answerKey==='case_review') return 'Con gusto revisamos tu caso. Para saber qué opciones tienes, ¿hace cuánto dejaste de cotizar y, más o menos, en qué año empezaste a cotizar?';
  if(request.answerKey==='case_review_curp') return 'Perfecto, ya tengo tu CURP. Con este dato podemos localizar tu NSS y continuar con la revisión de tu caso. No necesitas volver a enviarme la información anterior.';
  if(request.answerKey==='requirements'&&request.intent) return 'Para iniciar necesitamos CURP, NSS e INE del titular; la Constancia de Situación Fiscal se pide hasta los 3 meses de que ya estés con nosotros. Cuando los tengas a la mano, envíamelos por aquí y arrancamos tu trámite.';
  if(request.answerKey==='requirements') return 'Para iniciar necesitamos CURP, NSS e INE del titular. La Constancia de Situación Fiscal es opcional al inicio y se solicitará a los 3 meses de que ya estés con nosotros. Si todavía estás revisando la opción, no necesitas enviar tus documentos aún.';
  if(request.answerKey==='services' && request.plan==='plan_1') return 'El Plan 1 tiene un costo de $1,100 MXN mensuales e incluye:\n• Servicio médico del IMSS: consultas, medicamentos, estudios clínicos, cirugías, hospitalización, especialidades, maternidad y guardería cuando corresponda.\n• Seguir cotizando semanas con un salario diario registrado de $480 MXN.\n• Registrar como beneficiarios a tu pareja, hijos menores de 16 años y padres, sujeto a validación del IMSS.\nTodo conforme a las reglas del IMSS. ¿Hay algún beneficio en particular que quieras que te explique?';
  if(request.answerKey==='services' && request.plan==='plan_2') return 'El Plan 2 tiene un costo de $1,500 MXN mensuales e incluye todo lo del Plan 1 (servicio médico del IMSS, semanas cotizadas con salario diario de $480 MXN, beneficiarios e incapacidad por enfermedad) y además:\n• Aportaciones a tu AFORE, alternando un mes 5.5% y el siguiente 10%.\n• Puntos para crédito INFONAVIT, conforme a sus reglas (no garantiza la aprobación ni el monto del crédito).\n¿Quieres que te explique cómo funcionan las aportaciones a AFORE?';
  if(request.answerKey==='services') return 'Tenemos dos opciones: Plan 1 por $1,100 MXN mensuales, enfocado en servicio médico, semanas cotizadas y beneficiarios; y Plan 2 por $1,500 MXN mensuales, que además contempla AFORE e INFONAVIT. Ambos manejan un salario diario registrado de $480 MXN e incluyen incapacidad por enfermedad.';
  if(request.answerKey==='payment_frequency') return 'Sí, el pago es mensual: el Plan 1 cuesta $1,100 MXN al mes y el Plan 2 $1,500 MXN al mes.';
  if(request.answerKey==='price'&&request.quote) return 'No necesito tu número de IMSS para darte el precio: los planes tienen un costo fijo. El Plan 1 cuesta $1,100 MXN mensuales (servicio médico del IMSS y semanas cotizadas) y el Plan 2 $1,500 MXN mensuales (además AFORE e INFONAVIT). Ambos manejan un salario diario registrado de $480 MXN e incluyen incapacidad por enfermedad.';
  if(request.answerKey==='payment_duration') return 'El Plan 1 cuesta $1,100 MXN mensuales y el Plan 2 $1,500 MXN mensuales. Se paga mes a mes, sin plazo mínimo ni forzoso: tú decides cuántos meses mantienes tu afiliación, y cada mes que pagas sigues sumando semanas. Si lo que buscas es pensionarte, el tiempo depende de las semanas que te falten; si me dices cuántas tienes y en qué año empezaste a cotizar, te oriento.';
  if(request.answerKey==='afore_balance') return 'Tu saldo de AFORE no lo podemos consultar nosotros: lo ves en la app AforeMóvil o directamente con tu Afore, con tu CURP. Si quieres que tu AFORE siga creciendo, con el Plan 2 ($1,500 MXN al mes) te damos de alta ante el IMSS y aportas a tu AFORE e INFONAVIT, además de tener servicio médico.';
  if(request.answerKey==='weeks_per_year') return 'Un año tiene 52 semanas: cada mes que estás dado de alta suma más o menos 4 semanas cotizadas. Con nosotros sigues sumando semanas mes a mes; el Plan 1 cuesta $1,100 MXN al mes.';
  if(request.answerKey==='same_company') return 'Tu alta se mantiene con la misma empresa mientras realices tu pago mensual en tiempo y forma, en día hábil; no te cambiamos de empresa cada mes. Además contamos con una empresa de respaldo, y cuando tu alta esté vigente puedes comprobarla tú mismo en la app IMSS Digital o en tu clínica.'+(request.payroll?' Lo que no hacemos es timbrar recibos de nómina.':'');
  if(request.answerKey==='price') return 'El Plan 1 tiene un costo de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales. Ambos manejan un salario diario registrado de $480 MXN; el Plan 2 además contempla AFORE e INFONAVIT. Los dos incluyen incapacidad por enfermedad.';
  if(request.answerKey==='disability') return `Los dos planes incluyen incapacidad por enfermedad, conforme a las reglas del IMSS: el Plan 1 de $1,100 MXN mensuales y el Plan 2 de $1,500 MXN mensuales.${request.maternity ? " Para la incapacidad por maternidad, el IMSS pide haber cotizado cierto número de semanas antes del parto, así que conviene revisarlo con anticipación." : ""} Lo que no manejamos es la incapacidad por accidente o riesgo de trabajo, porque no trabajas para nosotros, ni incapacidades permanentes. ¿Quieres que te explique cuál plan te conviene?`;
  if(request.answerKey==='no_need_to_work') return 'No necesitas tener otro trabajo: con nosotros quedas dado de alta ante el IMSS como trabajador, y con tu mensualidad sigues sumando semanas y tienes servicio médico. Si más adelante consigues un empleo, ahí tu patrón te da el IMSS. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='how_to_start') return 'Es sencillo y todo se hace por este medio: eliges tu plan (Plan 1 de $1,100 MXN mensuales o Plan 2 de $1,500 MXN mensuales), nos compartes CURP, NSS e INE del titular y, cuando se confirme tu expediente, realizas tu pago mensual. Con la documentación completa, el alta suele quedar en aproximadamente 48 horas hábiles. ¿Quieres que iniciemos tu trámite?';
  if(request.answerKey==='not_free') return 'El servicio no es gratuito: tiene un costo mensual. El Plan 1 cuesta $1,100 MXN al mes y el Plan 2 $1,500 MXN al mes, e incluyen tu alta ante el IMSS con servicio médico y semanas cotizadas.';
  if(request.answerKey==='location') return 'Nuestra operación está en la Ciudad de México y atendemos a clientes de todo el país. Todo el trámite se hace por este medio, no necesitas acudir a ninguna oficina. '+PAY_AFTER;
  if(request.answerKey==='legitimacy') return 'Entiendo la duda. Tu alta queda registrada ante el IMSS con una empresa y, además, contamos con una empresa de respaldo. Cuando tu alta esté vigente puedes comprobarla tú mismo directamente con el IMSS, por ejemplo en la app IMSS Digital o en tu clínica. Mientras tu pago mensual esté al corriente, no deberías tener ningún inconveniente. '+SOCIAL_PROOF+(request.offerAdvisor?' Si prefieres que una persona te atienda y resuelva tus dudas, ¿quieres que te comunique con un asesor?':'');
  if(request.answerKey==='company_name') return 'Manejamos una variedad de empresas, y una te queda asignada de forma aleatoria al momento de tu afiliación. Así la puedes verificar en tu documento de vigencia cuando salga, y también en la app IMSS Digital o en tu clínica. ¿Tienes alguna otra duda o quieres que iniciemos tu trámite?';
  if(request.answerKey==='operational_model') return OPERATIONAL_MODEL_ANSWER;
  // Confirmado 26-oct: nuestra alta no es como la Modalidad 10; es mejor porque tiene los beneficios de un trabajador.
  if(request.answerKey==='modality') return 'Nuestra alta no es como la Modalidad 10: es mejor, porque quedas registrado con los beneficios de un trabajador. Tienes servicio médico del IMSS, sigues sumando semanas cotizadas y puedes registrar a tus beneficiarios e incapacidad por enfermedad; con el Plan 2 además sumas AFORE e INFONAVIT. El Plan 1 cuesta $1,100 MXN mensuales y el Plan 2 $1,500 MXN mensuales. ¿Quieres que te explique cómo funciona?';
  if(request.answerKey==='payroll_receipts') return 'No, nosotros no timbramos recibos de nómina. Lo que hacemos es tu alta ante el IMSS para que tengas servicio médico y sigas sumando semanas; cuando esté vigente puedes comprobarla en la app IMSS Digital o en tu clínica. ¿Tienes alguna otra duda?';
  if(request.answerKey==='other_price') return 'El precio que manejamos es de $1,100 MXN mensuales en el Plan 1 y $1,500 MXN mensuales en el Plan 2. Lo que nos distingue es la gran calidad de nuestro servicio y nuestra atención al cliente: te acompañamos en todo tu trámite por este medio y cuando tu alta esté vigente puedes comprobarla tú mismo en la app IMSS Digital o en tu clínica. '+SOCIAL_PROOF+' ¿Quieres que te explique cómo funciona?';
  if(['pension_general','pension_orientation','pension_min_term'].includes(request.answerKey)){
    const plan2=request.plan==='plan_2';
    const offer=plan2?'el Plan 2, de $1,500 MXN mensuales, que además incluye servicio médico del IMSS y aportaciones a AFORE e INFONAVIT':'el Plan 1, de $1,100 MXN mensuales, que además incluye servicio médico del IMSS';
    const regime=request.pre1997?' Como empezaste a cotizar antes del 1 de julio de 1997, tu caso se revisa con las reglas de la Ley 73: necesitas al menos 13 meses de afiliación antes de tramitar tu pensión para reactivar tus derechos.':'';
    // 04-nov: estas respuestas cerraban solo con "¿te comunico con un asesor?"; ahora proponen iniciar y dejan la opción del asesor.
    if(request.answerKey==='pension_min_term') return request.pre1997
      ? `Como empezaste a cotizar antes del 1 de julio de 1997, tu caso es Ley 73: necesitas mantener tu afiliación al menos 13 meses antes de tramitar tu pensión, para reactivar tus derechos. Cuánto te falta en semanas y cuánto sería tu pensión depende de tu historial; con tu constancia de semanas cotizadas, un asesor puede revisarlo contigo. ¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?`
      : `Si empezaste a cotizar antes del 1 de julio de 1997 (Ley 73), necesitas mantener tu afiliación al menos 13 meses antes de tramitar tu pensión, para reactivar tus derechos. Si empezaste después, depende de tus semanas cotizadas. Con tu constancia de semanas, un asesor puede revisar tu caso. ¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?`;
    if(request.answerKey==='pension_orientation') return `Con gusto. Para orientarte bien sobre tu pensión hay que revisar tu historial: cuántas semanas tienes reconocidas, tu edad y cuándo empezaste a cotizar.${regime} Con tu constancia de semanas cotizadas, un asesor puede decirte cuánto te falta y cómo te conviene avanzar. Mientras tanto, con ${offer.split(',')[0]} sigues sumando semanas desde ahora. ¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?`;
    // Texto confirmado (15-oct); si el plan ya se explicó no se vuelve a ofrecer explicarlo.
    return `Eso depende de tu caso: principalmente de si empezaste a cotizar antes o después del 1 de julio de 1997, de cuántas semanas tienes reconocidas y de tu edad.${regime} Con tu constancia de semanas cotizadas se puede revisar cuánto te falta. Lo que nosotros hacemos es ayudarte a seguir sumando semanas con ${offer}. ${request.explained?'¿Quieres que iniciemos tu trámite o prefieres que un asesor revise tu caso primero?':'¿Quieres que te explique cómo funciona?'}`;
  }
  if(request.answerKey==='trust') return 'Entiendo la duda. Nuestra operación está en la Ciudad de México y atendemos a clientes de todo el país; todo el trámite se hace por este medio. Tu alta queda registrada ante el IMSS con una empresa y, además, contamos con una empresa de respaldo. Cuando tu alta esté vigente puedes comprobarla tú mismo directamente con el IMSS, por ejemplo en la app IMSS Digital o en tu clínica. '+SOCIAL_PROOF+(request.offerAdvisor?' Si prefieres que una persona te atienda y resuelva tus dudas, ¿quieres que te comunique con un asesor?':'');
  if(request.answerKey==='b2b') return 'Claro. Si buscas vender u ofrecer nuestras afiliaciones como asesor o proveedor, voy a revisar tu solicitud comercial para darle continuidad.';
  return null;
}

// Preguntas de catálogo ("¿qué planes tienen?", "¿qué ofrecen?", "diferencia entre planes")
// piden ambos planes. "¿Qué incluye?" / "explícame lo que incluye" sin número se refiere
// al plan del que ya se está hablando: antes respondía el catálogo genérico de dos planes
// justo después de que Mia ofreciera explicar el Plan 1.
function asksPlanCatalog(text){
  const v=norm(text);
  return /\b(planes|paquetes|opciones|que ofrecen|que manejan|diferencia|diferencias|cuales son|comparar|compara)\b/.test(v);
}

// Contexto de pensión del cliente: si ya habló de pensión o Mia le ofreció orientarlo.
function pensionContext(memory={}){
  const last=norm(memory?.ultima_respuesta_agente||'');
  return Boolean(memory?.commercial_need?.retirement)||/\b(pension|orientarte|semanas cotizadas)\b/.test(last);
}
// ¿Empezó a cotizar antes del 1 de julio de 1997? ("Trabajé del 86 al 90", "empecé en el 87").
export function startedBefore1997(text=''){
  const v=norm(text);
  // Un año 1950-1996 escrito completo, o abreviado tras "del", "en el", "desde" ("del 86 al 90").
  // "tengo 57 años" no cuenta: es la edad.
  const full=/\b19(?:[5-8]\d|9[0-6])\b/.test(v);
  const short=/\b(?:del|en el|desde el|desde|en)\s+(?:[5-8]\d|9[0-6])\b(?!\s*a(?:n|ñ)os)/.test(v);
  return (full||short)&&/\b(trabaje|cotice|cotize|empece|empeze|inicie|estuve|labore|cotizaba|trabajaba|cotizar|trabajar|alta|afilie|afiliaron|registre|registraron|di de alta|dieron de alta)\b/.test(v);
}

// Enriquecer una pregunta con el contexto del cliente (plan, Ley 73, si ya se le explicó, confianza).
function enrich(direct,text,memory){
  if(!direct) return direct;
  // Ficha del cliente (9-nov): "¿Puedo cotizar para completar las 500 semanas?" con sus semanas y ley ya dichas.
  const prof=memory?.profile||{};
  if(direct.answerKey==='weeks_status'&&!direct.ley&&prof.ley) return {...direct,ley:prof.ley};
  if(['min_weeks','needs_weeks'].includes(direct.answerKey)&&prof.weeks&&prof.ley&&!/\b(?:esposa?|mama|papa|hij\w*|mi (?:pareja|marido))\b/.test(norm(text))) return {type:'weeks_status',priority:'high',answerKey:'weeks_status',weeks:prof.weeks,ley:prof.ley};
  if(direct.answerKey==='weeks_status'&&!direct.ley){
    const pre=memory?.pension_data?.cotizo_antes_1997;
    if(pre===true) return {...direct,ley:73};
    if(pre===false) return {...direct,ley:97};
  }
  // Crédito INFONAVIT activo: no se ofrece el Plan 2 (22-oct).
  if(memory?.sales_cycle?.infonavit_credit){
    if(['price','payment_frequency','not_free','fees','payment_duration','pay_to_imss'].includes(direct.answerKey)) return {...direct,type:'credit_price',answerKey:'credit_price'};
    if(['plan_2_contributions','disability','plan1_no_afore','plan1_afore_question','plan1_confirm'].includes(direct.answerKey)||(direct.answerKey==='services'&&direct.plan==='plan_2')) return {...direct,type:'credit_plan2',answerKey:'credit_plan2'};
    if(direct.answerKey==='services') return {...direct,plan:'plan_1'};
    if(direct.answerKey==='which_plan') return {...direct,plan:'plan_1'};
  }
  if(direct.answerKey==='services'&&!direct.plan&&!asksPlanCatalog(text)){
    const plan=effectivePlan(memory);
    if(plan==='plan_1'||plan==='plan_2') direct={...direct,plan,planFrom:'conversation'};
  }
  if(direct.answerKey==='which_plan'){
    const need=memory?.commercial_need||{};
    const plan=memory?.sales_cycle?.selected_plan||(need.afore_infonavit?'plan_2':(need.service_medical||need.weeks||need.retirement)?'plan_1':null);
    direct={...direct,plan};
  }
  if(['pension_general','pension_orientation','pension_min_term'].includes(direct.answerKey)){
    const plan=effectivePlan(memory)||'plan_1';
    direct={...direct,plan,explained:(memory?.sales_cycle?.explained_plans||[]).includes(plan),pre1997:Boolean(memory?.pension_data?.cotizo_antes_1997)||startedBefore1997(String(text||''))};
  }
  // Vuelve a preguntar el precio justo después de recibirlo ("Sus honorarios", caso real 22-oct): no se repite.
  if(direct.answerKey==='price'&&!direct.quote&&/^El Plan 1 tiene un costo de \$1,100/.test(String(memory?.ultima_respuesta_agente||''))) direct={...direct,type:'fees',answerKey:'fees'};
  if(direct.answerKey==='same_company'&&/\btimbr\w*|recibos? de nomina\b/.test(norm(text))) direct={...direct,payroll:true};
  if(direct.answerKey==='min_weeks') direct={...direct,pre1997:Boolean(memory?.pension_data?.cotizo_antes_1997)||startedBefore1997(String(text||''))};
  if(direct.answerKey==='few_weeks_left') direct={...direct,pre1997:Boolean(memory?.pension_data?.cotizo_antes_1997)||startedBefore1997(String(text||''))};
  // Ya quiere iniciar ("puedo enviarle papeles mañana", "podemos iniciar el lunes", caso real 21-oct).
  if(direct.answerKey==='requirements'&&/\b(?:envi\w*|mand\w*|pas\w*|busc\w*|iniciar|empezar|comenzar)\b.{0,30}\b(?:papeles|documentos|tramite|lunes|manana)\b|\b(?:papeles|documentos)\b.{0,20}\b(?:manana|luego|despues|al rato)\b/.test(norm(text))) direct={...direct,intent:true};
  if(direct.answerKey==='missing_weeks') direct={...direct,pre1997:Boolean(memory?.pension_data?.cotizo_antes_1997)||startedBefore1997(String(text||''))};
  // Segunda vez que duda de la legitimidad: además de la respuesta, ofrecer un asesor (caso 17-oct).
  if(['legitimacy','trust'].includes(direct.answerKey)&&memory?.sales_cycle?.trust_answered) direct={...direct,offerAdvisor:true};
  return direct;
}

// Varias preguntas en un mensaje ("¿qué incluye el plan 2? / ¿cuánto tengo que aportar? / ¿qué
// garantía tengo?"): se contestan todas, en orden, con una sola pregunta al final.
function multiQuestion(text,memory){
  // "¿Cuánto cuesta, cambian de patrón?" (caso real 27-oct): dos preguntas separadas por coma.
  const raw=String(text||'');
  const parts=raw.split(/\n+|(?<=\?)\s+/).flatMap(p=>/[?¿]/.test(raw)?p.split(/,\s+(?=[¿a-záéíóúñ])/i):[p]).map(p=>p.trim()).filter(p=>p.length>=4);
  if(parts.length<2) return null;
  const seen=new Set(); const answers=[];
  for(const part of parts){
    let d=detectDirectRequest(part);
    if(!d&&/\b(orientame|asesorame)\b/.test(norm(part))) continue;
    d=enrich(d,part,memory);
    const key=d?.answerKey;
    if(!key||seen.has(key)||!FACT_LOCKED_TYPES.has(d.type||key)) continue;
    const answer=directAnswerText(d);
    if(!answer) continue;
    seen.add(key); answers.push(answer);
  }
  // "¿Eso pagaría cada mes? ¿Por cuántos meses?" (23-nov): la respuesta del plazo ya dice que es mensual.
  if(seen.has('payment_duration')&&seen.has('payment_frequency')){const i=[...seen].indexOf('payment_frequency');answers.splice(i,1);seen.delete('payment_frequency');}
  if(answers.length<2) return null;
  const strip=a=>a.replace(/\s*[^.!?]*\?\s*$/,'').trim();
  let combined=answers.slice(0,-1).map(strip).concat(answers.at(-1)).join('\n\n');
  // El respaldo (5,000 clientes, 5 años) es lo primero que se quita si no cabe todo (9-nov).
  if(combined.length>840){for(let i=0;i<answers.length;i++) answers[i]=answers[i].replace(' '+SOCIAL_PROOF,'');combined=answers.slice(0,-1).map(strip).concat(answers.at(-1)).join('\n\n');}
  while(combined.length>840&&answers.length>2){answers.splice(-2,1);combined=answers.slice(0,-1).map(strip).concat(answers.at(-1)).join('\n\n');}
  if(combined.length>840) return null;
  // Cerrar con un siguiente paso si la última respuesta no trae pregunta.
  if(!/\?\s*$/.test(combined)&&combined.length<790) combined+=' ¿Tienes alguna otra duda o quieres que iniciemos tu trámite?';
  return {type:'multi',priority:'high',answerKey:'multi',combined,parts:[...seen]};
}

export function orchestrateConversation(text,memory={}){
  const multi=multiQuestion(text,memory);
  if(multi) return { directRequest:multi, directAnswer:multi.combined, shouldHandoffB2B:false, label:null, events:[{type:'direct_request_detected',request:{type:'multi',parts:multi.parts}}] };
  let direct=detectDirectRequest(text);
  // "Sí" a "¿Te quedó alguna duda sobre el Plan 1?" (caso real 27-oct: se le volvió a recomendar el plan).
  if(!direct&&/te quedo alguna duda/.test(norm(memory?.ultima_respuesta_agente||''))&&/^(?:si+|sip|claro|si tengo(?: una| unas| algunas)?|tengo una|una)[ ,.!]*$/.test(norm(text))) direct={type:'has_doubts',priority:'high',answerKey:'has_doubts'};
  // "Oriéntame por favor" con contexto de pensión: orientación + asesor (caso real: Silvia, 16-oct).
  if(!direct&&/\b(orientame|orienteme|orientenme|asesorame|asesoreme|ayudame a entender|que me recomiendas|que me recomienda)\b/.test(norm(text))&&pensionContext(memory)){
    direct={type:'pension_orientation',priority:'high',answerKey:'pension_orientation'};
  }
  // "¿Por cuánto tiempo?" / "¿cuántos meses tengo que pagar?" en contexto de pensión (caso Silvia).
  if((!direct||direct.answerKey==='pension_general')&&/\b(?:por cuanto tiempo|cuanto tiempo (?:tengo|tendria|debo|hay) que|cuantos meses (?:tengo|tendria|debo|hay)|tiempo minimo|minimo de (?:meses|tiempo)|cuanto tiempo (?:debo|tengo que) (?:estar|pagar|cotizar|quedarme))\b/.test(norm(text))&&(pensionContext(memory)||/\bpension/.test(norm(text)))){
    direct={type:'pension_min_term',priority:'high',answerKey:'pension_min_term'};
  }
  // 19-nov (#11950): ya se le preguntó cuándo dejó de cotizar y contestó ("no he cotizado en 4 años… no sé cuántas
  // semanas tengo"); repetirle la misma pregunta no sirve: lo contesta el diagnóstico o la IA.
  // "¿En cuánto tiempo quedaría pensionado?" recibía "48 horas hábiles" (es el tiempo del alta, no de la pensión).
  if(direct?.answerKey==='process_time'&&/\b(?:pension\w*|pencion\w*|jubil\w*)\b/.test(norm(text))) direct={type:'pension_general',priority:'high',answerKey:'pension_general'};
  if(['weeks_review','case_review','needs_weeks'].includes(direct?.answerKey)&&/hace cuanto dejaste de cotizar/.test(norm(memory?.ultima_respuesta_agente||''))) direct=null;
  // 23-nov (#12151): "Pero para pensionarme, ¿cuántas semanas tendría que tener?" después del diagnóstico recibía otra
  // vez "¿hace cuánto dejaste de cotizar…?". Es una pregunta de requisitos de pensión.
  if(direct?.answerKey==='weeks_review'&&/\bpara (?:pensionarme|pensionar|jubilarme|la pension|mi pension)\b|\b(?:tendria|tengo|debo|necesito) que tener\b/.test(norm(text))) direct={type:'pension_general',priority:'high',answerKey:'pension_general'};
  // "¿Por cuánto tiempo tendría que pagar?" con contexto de pensión: lo de los 13 meses de Ley 73.
  if(direct?.answerKey==='payment_duration'&&(/\bpension|pensionar|ley 73|jubil/.test(norm(text))||(pensionContext(memory)&&/\bpension|ley 73|jubil/.test(norm(memory?.ultima_respuesta_agente||''))))) direct={type:'pension_min_term',priority:'high',answerKey:'pension_min_term',pre1997:direct.pre1997};
  direct=enrich(direct,text,memory);
  return {
    directRequest:direct,
    directAnswer:directAnswerText(direct),
    shouldHandoffB2B:direct?.type==='b2b',
    label:direct?.type==='b2b'?'proveedor':null,
    events:direct?[{type:'direct_request_detected',request:direct}]:[]
  };
}
