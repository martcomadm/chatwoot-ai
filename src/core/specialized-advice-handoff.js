function norm(value=""){
  return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
}

export function specializedAdviceHandoff(text="", memory={}){
  const v=norm(text);
  if(!v) return null;

  // Mia keeps general education and ordinary sales questions. Escalation is
  // reserved for individualized analysis that would require records, a
  // calculation, interpretation, verification or a specialist conclusion.
  const pensionTopic=/\b(?:pension|pensionarme|jubilacion|modalidad 40|ley 73|ley 97)\b/.test(v);
  const personalCalculation=/\b(?:cuanto me (?:queda|quedaria|darian|dara|tocaria)|calcula(?:r|me)?|calculo|proyeccion|proyecta(?:r|me)?|monto exacto|cuanto voy a recibir|cuanto recibiria)\b/.test(v);
  const recordAnalysis=/\b(?:mis semanas|semanas cotizadas|historial|conservacion de derechos|regimen|salario promedio|promedio salarial|semanas reconocidas)\b/.test(v)
    && /\b(?:revis|analiz|calcul|verific|checa|evalua|cuanto|conviene|afecta)\w*\b/.test(v.replace(/\bcuanto (?:me |te |le )?(?:cuesta|cobran|cobra|sale|costaria|pagaria|pago|seria el costo)\b/g, " "));
  // "Me faltan semanas" (para pensionarse) es una venta, y las semanas que no aparecen se aclaran en la
  // clínica del IMSS ya activo con nosotros (respuesta confirmada 20-oct): ninguna de las dos se canaliza.
  // "Desconozco totalmente ese tema" (caso real 21-oct) no es una inconsistencia.
  // "Inconsistencia" solo cuenta si habla de sus datos o semanas, no de que le cambiaban de patrón (caso real 26-oct).
  const imssDiscrepancy=/\b(?:no coincide|desconozco (?:esas |las |unas |ese |el )?(?:semanas|periodo|patron|empresa|alta|movimiento)|duplicad|homonim|correccion de datos|regularizar|error en (?:mi )?(?:nss|curp|semanas|vigencia))\w*\b/.test(v)
    || /\binconsisten\w*\b.{0,40}\b(?:nss|curp|semanas|datos|nombre|historial|registro)\b|\b(?:nss|curp|semanas|datos|nombre|historial|registro)\b.{0,40}\binconsisten\w*\b/.test(v);
  // 8-dic (#12900): "Si te paso el número del seguro social y una copia de mi INE, ¿puedes investigar eso?".
  const verificationNeeded=/\b(?:puedes (?:consultar|revisar|verificar|investigar|checar|buscar)|pueden (?:investigar|checar|buscar)|(?:me|que me) (?:investigue|investiguen|busque|busquen|localice|localicen)\b|revisa (?:mi|mis)|consulta (?:mi|mis)|verifica (?:mi|mis))\b/.test(v)
    && /\b(?:nss|curp|vigencia|semanas|historial|pension|imss|seguro social|cotizaciones)\b/.test(v);

  // Pensión por invalidez y unificación de números de seguridad social: los revisa una persona
  // (casos reales 24 y 25-oct: recibieron tres veces la respuesta de cirugías o solo los precios).
  // 10-dic (#13077): "mi pensión del seguro social por discapacidad".
  const disabilityPension=/\b(?:pension\w*|pensionarme)\b.{0,40}\b(?:invalidez|incapacidad permanente|discapacidad)\b|\binvalidez\b/.test(v)
    // "No tengo ni 300 semanas, ya no puedo trabajar, traigo prótesis en la cadera" (caso real 27-oct).
    || /\b(?:ya no puedo|no puedo) trabajar\b/.test(v) && /\b(?:semanas|pension\w*|solucion)\b/.test(v);
  // "Ocupo asesoría: ¿me conviene Modalidad 40, Modalidad 10 o pensionarme ya?" (caso real 26-oct).
  const pensionStrategy=/\b(?:me conviene|conviene mas|que me conviene|cual me conviene)\b/.test(v) && /\b(?:modalidad|pension\w*|ley 73|ley 97)\b/.test(v) && /\b(?:modalidad\s*(?:10|40)|m40|pensionarme|pension)\b/.test(v) && /\b(?:asesori\w*|semanas|ley 73)\b/.test(v);
  const unifyNss=/\bunific\w*\b.{0,40}\b(?:semanas|nss|numeros?|cuentas?)\b|\b(?:numero|nss)\b.{0,30}\b(?:viejo|anterior|perdido|antiguo)\b.{0,60}\b(?:encontrar|localizar|recuperar|unific\w*|juntar)\b|\b(?:dos|2) (?:numeros de seguro|nss)\b|\b(?:tengo|me salen|aparecen) (?:dos|2|varios|mas de un) (?:numeros? (?:de|del) (?:seguro\w*|imss|imms)|seguros? social\w*|seguros\b|nss|numeros? de afiliacion)\b|\bno (?:me )?(?:sale|aparece) mi (?:curp|nss)\b.{0,30}\b(?:seguro|imss)\b/.test(v);
  // 8-dic (#12943): "como no puedo comprobar cotización antes de 1997 no me la aceptaron (la jubilación)": pensión
  // negada; la revisa una persona, no se responde con la explicación general ni con un plan.
  const pensionDenied=/\b(?:pension\w*|jubilacion|jubilarme|pensionarme)\b/.test(v)
    && /\b(?:no me la (?:aceptaron|dieron|autorizaron|otorgaron|quisieron dar)|me la (?:negaron|rechazaron)|me (?:negaron|rechazaron) (?:la|mi) (?:pension|jubilacion)|negativa de (?:pension|jubilacion)|me dieron (?:la |una )?negativa|(?:pension|jubilacion) (?:denegada|negada|rechazada))\b/.test(v);
  // 9-dic (#13021): quiere seguir pagando su crédito INFONAVIT "bajo descuento" (vía nómina) con el alta: lo explica
  // una persona; Mia le había contestado "no manejamos descuentos" y la clienta terminó molesta.
  if(/\bcredito\b.{0,80}\b(?:bajo|por|via|con)\s+descuento\b|\bdescuento\s+(?:de|por|via|en)\s+(?:nomina|credito|infonavit)\b/.test(v)) return {reason:"Quiere seguir pagando su crédito INFONAVIT por descuento vía nómina con el alta: requiere que una persona le explique.",kind:"specialized_infonavit"};
  // 15-dic (#13115, decisión del equipo): familiar de una persona que falleció ("cuando la persona falleció, yo como
  // mamá ¿qué puedo hacer?", "¿se puede seguir aportando en su lugar?"). Mia la mandó a preguntar qué buscaba; lo
  // atiende Captura.
  const deceased=/\b(?:fallec\w*|murio|muerto|muerta|finad[oa]|difunt[oa]|perdi a mi|deceso|defuncion)\b/.test(v);
  const aboutTheirRights=/\b(?:(?:que|q|k) (?:puedo|podemos|se puede|c puede) (?:hacer|aser|acer|lograr)|(?:que|q|k) (?:me|nos|le) (?:toca|corresponde|queda)|pension\w*|afore|beneficiari\w*|aport\w*|cotiz\w*|semanas|su dinero|su cuenta|su ahorro|cobrar|reclamar|tramit\w*|viudez|orfandad|ascendencia|herencia)\b/.test(v);
  const onTheirBehalf=/\b(?:seguir |puedo |se puede |puedo seguir )?(?:aportando|aportar|cotizando|cotizar|pagando|pagar)\b.{0,15}\b(?:en su lugar|a su nombre|por (?:el|ella|mi hij[oa]|mi espos[oa]))\b/.test(v);
  if((deceased && aboutTheirRights) || onTheirBehalf) return {reason:"Familiar de una persona que falleció pregunta qué puede hacer (pensión, AFORE o seguir aportando en su lugar): requiere revisión de su caso.",kind:"specialized_deceased"};
  // 16-dic (#13220): después de explicarle cómo sacar su Constancia de Semanas Cotizadas dice que le marca error: lo
  // revisa el equipo con su CURP (puede ser un NSS duplicado o sin asignar).
  if(/constancia de semanas cotizadas/i.test(String(memory?.ultima_respuesta_agente||"")) && /\b(?:error|no me deja|no (?:me )?sale|no (?:me )?aparece|no puedo|me marca|me sale (?:que|un))\b/.test(v)) return {reason:"No puede descargar su Constancia de Semanas Cotizadas (marca error): revisar su NSS con su CURP.",kind:"specialized_nss_unification"};
  // 17-dic (#13266, #13255): "no he podido pensionarme" (perdió sus papeles) y "el IMSS se niega a reconocerme esas
  // semanas": recibían los requisitos de afiliación. Lo revisa el equipo.
  if(/\bno\s+(?:he|e|eh|hemos)\s+podido\s+(?:pensionarme|jubilarme|pensionarnos|tramitar mi pension|sacar mi pension)\b|\bno\s+me\s+(?:han\s+)?(?:quieren|quisieron|han querido)\s+(?:pensionar|dar (?:la|mi) pension)\b/.test(v)) return {reason:"No ha podido pensionarse: requiere revisión de su caso.",kind:"specialized_pension"};
  if(/\b(?:se niegan|no quieren|no me quieren|se negaron|no me quisieron)\s+(?:a\s+)?reconoc\w*|\breconoc\w*\s+(?:esos|mis|los)\s+(?:periodos|semanas|anos)\s+(?:trabajad\w*|cotizad\w*)/.test(v)) return {reason:"El IMSS no le reconoce semanas o periodos trabajados: requiere revisión de su caso.",kind:"specialized_pension"};
  if(pensionDenied) return {reason:"Al cliente le negaron la pensión: requiere revisión de su caso.",kind:"specialized_pension"};
  // 14-dic (#13129): trabaja y tiene IMSS, y pregunta si le pueden ayudar a jubilarse: Mia le repitió dos veces la
  // explicación general y le ofreció el plan; el cliente terminó insultando. Lo revisa una persona.
  const employedNow=/\b(?:tengo|cuento con) (?:trabajo|empleo|seguro\w*|imss)\b|\b(?:estoy|sigo|ando) (?:trabajando|laborando|cotizando)\b/.test(v);
  const asksPensionHelp=/\b(?:ayud\w*|apoy\w*|asesor\w*|orient\w*)\b.{0,20}\b(?:a |con |para )?(?:jubilarme|pensionarme|mi (?:pension|jubilacion))\b/.test(v);
  if(employedNow && asksPensionHelp) return {reason:"El cliente trabaja y tiene IMSS; pide asesoría para jubilarse: requiere revisión de su caso.",kind:"specialized_pension"};
  if(disabilityPension) return {reason:"El cliente pregunta por una pensión por invalidez: requiere revisión de su caso.",kind:"specialized_disability_pension"};
  if(pensionStrategy) return {reason:"El cliente pide asesoría sobre su estrategia de pensión (modalidades o cuándo pensionarse).",kind:"specialized_pension"};
  if(unifyNss) return {reason:"El cliente necesita localizar o unificar números de seguridad social.",kind:"specialized_nss_unification"};
  if(pensionTopic && personalCalculation) return {reason:"El cliente requiere una proyección o cálculo individual de pensión.",kind:"specialized_pension"};
  // 17-nov (pedido de Dirección): "Quiero revisar mis semanas" (opción de las plantillas de Marketing) ya no se
  // canaliza: Mia sigue la conversación y orienta. Solo se canaliza si pide un análisis o cálculo concreto.
  const plainReview=v.length<=70 && !/\d/.test(v) && !/\b(?:analiz|calcul|conviene|afecta|cuanto me|historial|conservacion|regimen|promedio|reconoc)\w*/.test(v);
  if(recordAnalysis && !plainReview) return {reason:"El cliente requiere análisis individual de semanas o historial ante el IMSS.",kind:"specialized_record_review"};
  if(imssDiscrepancy) return {reason:"El cliente reporta una inconsistencia que requiere revisión especializada.",kind:"specialized_discrepancy"};
  if(verificationNeeded) return {reason:"La consulta requiere verificar datos individuales que Mía no puede consultar directamente.",kind:"specialized_verification"};

  return null;
}
