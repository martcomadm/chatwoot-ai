import { planIntentFlow } from "../intent/flows.js";
import { planCapture } from "../core/capture.js";

export function analyzeSales(memory){
  const interests=memory.intereses||{};
  const plan=(interests.infonavit||interests.afore||memory.necesidad_principal==="plan_2")?"plan_2":
    (interests.servicio_medico||interests.imss||["servicio_medico","afiliacion_imss"].includes(memory.necesidad_principal))?"plan_1":null;
  const score=[memory.nombre,memory.edad,memory.actividad,memory.tiene_imss!==null,plan].filter(Boolean).length;
  const temperature=memory.curp_recibida||memory.nss_recibido?"muy_caliente":score>=4?"caliente":score>=2?"templado":"frio";
  let problem=null;
  if(memory.contexto_laboral?.empleador_no_afilia) problem="empleador_no_afilia";
  else if(memory.tipo_trabajo==="desempleado"||memory.actividad==="desempleado") problem="sin_empleo";
  else if(memory.tiene_imss===false) problem="sin_imss";
  return {plan_recomendado:plan,temperatura:temperature,problema:problem};
}

// Mía solo junta datos: primero los flujos especiales y después nombre, edad, ocupación, necesidad, CURP y NSS.
export function planNext(memory){
  return planIntentFlow(memory) || planCapture(memory);
}

export function answered(memory,key){
  if((memory.resolved_questions||[]).includes(key)) return true;
  const map={
    nombre:memory.nombre,edad:memory.edad,actividad:memory.actividad,
    tiene_imss:memory.tiene_imss,ultima_cotizacion:memory.ultima_cotizacion,
    necesidad_principal:memory.necesidad_principal,curp:memory.curp_recibida,nss:memory.nss_recibido,
    afiliado_imss_al_fallecer:memory.caso_fallecimiento?.afiliado_imss_al_fallecer,
    afore_contactada:memory.caso_fallecimiento?.afore_contactada,
    motivo_negativa:memory.caso_fallecimiento?.motivo_negativa,
    beneficiarios_fallecimiento:(memory.caso_fallecimiento?.beneficiarios||[]).length?true:null
  };
  if(!(key in map)) return false;
  return map[key]!==null&&map[key]!==undefined&&map[key]!=="";
}
