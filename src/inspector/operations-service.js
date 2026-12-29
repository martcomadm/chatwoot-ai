import { dayOfWeek } from "../handoff/handoff-router.js";
function arr(v){ return Array.isArray(v) ? v : []; }

// A quién le toca hoy, en orden.
export function rotationOverview(advisors, timezone, now=new Date()){
  const agents = advisors.queueFor(dayOfWeek(now, timezone));
  const last = agents.filter(a=>a.last_assigned_at).at(-1) || null;
  return [{ group:'today', agents, nextIndex:agents.length?0:null, nextAgent:agents[0]||null, lastAgentName:last?.name||null, lastAssignedAt:last?.last_assigned_at||null }];
}

export function handoffMetrics(items=[]){
  const completed = items.filter(x => x.handoffStatus === 'completed');
  const pending = items.filter(x => x.handoffStatus === 'pending');
  const failed = items.filter(x => x.handoffStatus === 'failed');
  const byAgent = {};
  for(const item of completed){
    const key = item.handoffAgent || `ID ${item.handoffAgentId || '?'}`;
    byAgent[key] = (byAgent[key] || 0) + 1;
  }
  const total = completed.length;
  return {
    completed: total,
    pending: pending.length,
    failed: failed.length,
    byAgent: Object.entries(byAgent).map(([name,count]) => ({ name, count, percentage: total ? Math.round(count*1000/total)/10 : 0 })).sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name)),
  };
}

export function conversationProgress(memory={}){
  const handoffDone = memory?.handoff?.status === 'completed';
  const hasSummary = Boolean(memory?.handoff?.summary_created_at) || handoffDone || ['transferencia','validacion'].includes(memory?.flujo?.fase);
  const dataReady = Boolean(memory?.nombre || memory?.edad != null || memory?.actividad || memory?.tiene_imss != null || memory?.necesidad_principal);
  return [
    { id:'entrada', label:'Entrada', done:true },
    { id:'diagnostico', label:'Diagnóstico', done:Boolean(memory?.intent?.id || memory?.necesidad_principal) },
    { id:'datos', label:'Datos', done:dataReady },
    { id:'validacion', label:'Validación', done:Boolean(memory?.curp_recibida || memory?.nss_recibido || memory?.slots?.curp_estado || memory?.slots?.nss_estado || hasSummary) },
    { id:'resumen', label:'Resumen', done:hasSummary },
    { id:'handoff', label:'Handoff', done:handoffDone },
  ];
}

export function slotStates(memory={}){
  const resolved = new Set(arr(memory?.resolved_questions));
  const state = (key,value,unavailable=false,inferred=false) => ({ key, value, status: unavailable ? 'no_disponible' : resolved.has(key) || value !== null && value !== undefined && value !== '' ? (inferred ? 'inferido' : 'confirmado') : 'pendiente' });
  return [
    state('nombre', memory.nombre),
    state('edad', memory.edad),
    state('actividad', memory.actividad || memory.tipo_trabajo),
    state('tiene_imss', memory.tiene_imss),
    state('curp', memory.curp_valor || (memory.curp_recibida ? 'Recibida' : null), memory?.slots?.curp_disponible === false),
    state('nss', memory.nss_recibido ? 'Recibido' : null, memory?.slots?.nss_disponible === false),
    state('necesidad', memory.necesidad_principal, false, Boolean(memory.necesidad_principal && !resolved.has('necesidad_principal'))),
  ];
}
