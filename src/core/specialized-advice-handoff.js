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
  const unifyNss=/\bunific\w*\b.{0,40}\b(?:semanas|nss|numeros?|cuentas?)\b|\b(?:numero|nss)\b.{0,30}\b(?:viejo|anterior|perdido|antiguo)\b.{0,60}\b(?:encontrar|localizar|recuperar|unific\w*|juntar)\b|\b(?:dos|2) (?:numeros de seguro|nss)\b|\b(?:tengo|me salen|aparecen) (?:dos|2) (?:numeros? (?:de|del) seguro\w*|seguros? social\w*|nss|numeros? de afiliacion)\b|\bno (?:me )?(?:sale|aparece) mi (?:curp|nss)\b.{0,30}\b(?:seguro|imss)\b/.test(v);
  // 8-dic (#12943): "como no puedo comprobar cotización antes de 1997 no me la aceptaron (la jubilación)": pensión
  // negada; la revisa una persona, no se responde con la explicación general ni con un plan.
  const pensionDenied=/\b(?:pension\w*|jubilacion|jubilarme|pensionarme)\b/.test(v)
    && /\b(?:no me la (?:aceptaron|dieron|autorizaron|otorgaron|quisieron dar)|me la (?:negaron|rechazaron)|me (?:negaron|rechazaron) (?:la|mi) (?:pension|jubilacion)|negativa de (?:pension|jubilacion)|me dieron (?:la |una )?negativa|(?:pension|jubilacion) (?:denegada|negada|rechazada))\b/.test(v);
  // 9-dic (#13021): quiere seguir pagando su crédito INFONAVIT "bajo descuento" (vía nómina) con el alta: lo explica
  // una persona; Mia le había contestado "no manejamos descuentos" y la clienta terminó molesta.
  if(/\bcredito\b.{0,80}\b(?:bajo|por|via|con)\s+descuento\b|\bdescuento\s+(?:de|por|via|en)\s+(?:nomina|credito|infonavit)\b/.test(v)) return {reason:"Quiere seguir pagando su crédito INFONAVIT por descuento vía nómina con el alta: requiere que una persona le explique.",kind:"specialized_infonavit"};
  if(pensionDenied) return {reason:"Al cliente le negaron la pensión: requiere revisión de su caso.",kind:"specialized_pension"};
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
