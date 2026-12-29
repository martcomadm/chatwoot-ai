/* MARTCOM Inspector 1.7 — UI reorganizada */
var active=null,current=null,alertsOnly=false,listSeq=0;
var TOKEN_KEY='martcom_ai_inspector_token';
var GROUP_LABEL={today:'Hoy',weekday:'Lunes a viernes',saturday:'Sábado',sunday:'Domingo'};
function groupLabel(g){return GROUP_LABEL[g]||g}

function el(id){return document.getElementById(id)}
function esc(v){return String(v==null?'No informado':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function isBlank(v){return v==null||v===''||(Array.isArray(v)&&!v.length)}
function val(v){return isBlank(v)?'<span class="nil">—</span>':esc(v)}
function token(){var v=el('token').value.trim();if(v)sessionStorage.setItem(TOKEN_KEY,v);return v}
function restoreToken(){var v=sessionStorage.getItem(TOKEN_KEY)||'';if(v)el('token').value=v}
function pct(v){return v==null?null:Math.round(Number(v)*100)+'%'}
function fmtDate(v){if(!v)return null;var d=new Date(v);return isNaN(d)?String(v):d.toLocaleString('es-MX',{dateStyle:'short',timeStyle:'short'})}
function yesNo(v){return v===true?'Sí':v===false?'No':null}
async function api(path){var r=await fetch(path,{headers:{'x-inspector-token':token()}});if(!r.ok){var d=await r.json().catch(function(){return {}});throw new Error(d.error||('HTTP '+r.status))}return r.json()}
function row(k,v){return '<div class="row"><div class="key">'+esc(k)+'</div><div class="val">'+val(v)+'</div></div>'}
function rowHtml(k,html){return '<div class="row"><div class="key">'+esc(k)+'</div><div class="val">'+html+'</div></div>'}
function panel(title,body){return '<div class="panel"><h3>'+esc(title)+'</h3><div class="inner">'+body+'</div></div>'}
function kpi(label,value,sub,tone){return '<div class="kpi'+(tone?' '+tone:'')+'"><span>'+esc(label)+'</span><b>'+esc(value==null?0:value)+'</b>'+(sub?'<em>'+esc(sub)+'</em>':'')+'</div>'}
function fillSelect(id,items){var s=el(id),v=s.value;s.innerHTML='<option value="">'+({intent:'Todas las intenciones',advisor:'Todos los asesores',phase:'Todas las fases',temperature:'Todas las temperaturas'}[id]||'Todos')+'</option>'+(items||[]).map(function(x){return '<option value="'+esc(x)+'">'+esc(x)+'</option>'}).join('');s.value=v}
function queryString(){var p=new URLSearchParams();if(el('search').value.trim())p.set('search',el('search').value.trim());['intent','advisor','phase','temperature'].forEach(function(k){if(el(k).value)p.set(k,el(k).value)});if(alertsOnly)p.set('alerts','1');if(el('fromDate').value)p.set('from',el('fromDate').value);if(el('toDate').value)p.set('to',el('toDate').value);if(el('sort').value)p.set('sort',el('sort').value);return p.toString()}
function setTokenStatus(text,kind){el('health').innerHTML='<span class="'+(kind||'warn')+'"><i class="dot"></i>'+esc(text)+'</span>'}

/* ---------- Conversaciones ---------- */
async function loadHealth(){
  try{
    var d=await api('/inspector/api/health');
    var age=d.lastEventAt?Math.max(0,Math.round((Date.now()-new Date(d.lastEventAt).getTime())/1000)):null;
    var kind=d.overall==='ok'?'ok':d.overall==='warning'?'warn':'bad';
    var label=d.overall==='ok'?'Sistema activo':d.overall==='warning'?'Con avisos':'Requiere atención';
    el('health').innerHTML='<span class="'+kind+'" title="Core '+esc(d.version)+' · Inspector '+esc(d.inspectorVersion)+'"><i class="dot"></i>'+esc(label)+(age!=null?' · último evento hace '+esc(ago(age)):'')+'</span>';
  }catch(e){setTokenStatus('Token inválido o sin acceso','bad')}
}
function ago(s){if(s<60)return s+' s';if(s<3600)return Math.round(s/60)+' min';if(s<86400)return Math.round(s/3600)+' h';return Math.round(s/86400)+' d'}
function rotationStrip(rotations){
  if(!rotations||!rotations.length)return '<div class="empty compact">Sin rotaciones configuradas.</div>';
  return rotations.map(function(r){
    var chips=(r.agents||[]).map(function(a,idx){return '<span class="chip'+(idx===r.nextIndex?' next':'')+'">'+esc(a.name)+' <small>#'+esc(a.id)+'</small></span>'}).join('');
    return '<div class="rotation-line"><b>'+esc(groupLabel(r.group))+'</b><div class="chips">'+(chips||'<span class="nil">Sin asesores</span>')+'</div><small>Último: '+esc(r.lastAgentName||'—')+' · Siguiente: '+esc(r.nextAgent?r.nextAgent.name:'—')+'</small></div>';
  }).join('');
}
function advisorShares(h){
  if(!h||!h.byAgent||!h.byAgent.length)return '<div class="empty compact">Aún no hay transferencias completadas.</div>';
  return h.byAgent.map(function(a){var p=Math.max(0,Math.min(100,Number(a.percentage)||0));return '<div class="share-row"><span>'+esc(a.name)+'</span><div class="meter"><i style="width:'+p+'%"></i></div><span>'+esc(a.count)+' · '+esc(a.percentage)+'%</span></div>'}).join('');
}
async function loadDashboard(){
  try{
    var d=await api('/inspector/api/dashboard?'+queryString()),s=d.stats||{};
    el('dashboard').innerHTML=
      kpi('Memorias',s.total)+kpi('Activas en 24 h',s.recent24h)+kpi('Transferidas',s.handoffsCompleted)+
      kpi('Transferencia pendiente',s.handoffsPending,null,s.handoffsPending?'warn':'')+
      kpi('Con alertas',s.withAlerts,null,s.withAlerts?'warn':'')+kpi('Errores en 24 h',s.errors24h,null,s.errors24h?'err':'');
    el('opsSummaryBody').innerHTML='<div><h4>Rotación automática</h4>'+rotationStrip(d.rotations)+'</div><div><h4>Transferencias por asesor</h4>'+advisorShares(d.handoffs)+'</div>';
    var f=d.filters||{};fillSelect('intent',f.intents);fillSelect('advisor',f.advisors);fillSelect('phase',f.phases);fillSelect('temperature',f.temperatures);
  }catch(e){el('dashboard').innerHTML='<div class="empty compact bad">'+esc(e.message)+'</div>'}
}
function itemState(x){if(x.hasErrorAlert)return 's-err';if(x.alertCount||x.handoffStatus==='pending')return 's-warn';if(x.handoffStatus==='completed')return 's-ok';return ''}
function itemHtml(x){
  var badges=(x.intent?'<span class="badge">'+esc(x.intent)+'</span>':'')+
    (x.handoffStatus==='completed'?'<span class="badge success">Transferida a '+esc(x.handoffAgent)+'</span>':'')+
    (x.handoffStatus==='pending'?'<span class="badge warn">Transferencia pendiente</span>':'')+
    (x.alertCount?'<span class="badge '+(x.hasErrorAlert?'error':'warn')+'">'+esc(x.alertCount)+(x.alertCount===1?' alerta':' alertas')+'</span>':'');
  return '<button type="button" class="item '+itemState(x)+(x.id===active?' active':'')+'" data-conversation-id="'+esc(x.id)+'">'+
    '<span class="item-top"><strong>'+esc(x.nombre||'Sin nombre')+'</strong><small>#'+esc(x.id)+'</small></span>'+
    '<small class="item-meta">'+esc(x.fase||'Sin fase')+' · '+esc(fmtDate(x.actualizado_en)||'sin fecha')+'</small>'+
    (badges?'<span class="badges">'+badges+'</span>':'')+'</button>';
}
async function loadList(){
  var seq=++listSeq;
  try{
    var d=await api('/inspector/api/conversations?'+queryString());
    if(seq!==listSeq)return; // llegó una respuesta más nueva mientras tanto
    el('count').textContent=d.items.length+(d.items.length===1?' resultado':' resultados');
    el('list').innerHTML=d.items.length?d.items.map(itemHtml).join(''):'<div class="empty">Ninguna conversación coincide con los filtros.</div>';
  }catch(e){if(seq===listSeq)el('list').innerHTML='<div class="empty bad">'+esc(e.message)+'</div>'}
}
function markActive(){document.querySelectorAll('#list .item').forEach(function(i){i.classList.toggle('active',Number(i.dataset.conversationId)===active)})}

function eventClass(e){if(['openai_error','processor_error','chatwoot_write_error','handoff_assignment_failed'].includes(e.type))return 'error';if(['chatwoot_read_fallback','quality_fallback','quality_repair','handoff_assignment_skipped','frustration_detected'].includes(e.type))return 'warning';if(['handoff_assignment_completed','question_resolved','answer_resolved'].includes(e.type))return 'success';return ''}
function eventLabel(t){var m={buffer_flush:'Mensajes procesados',chatwoot_read_fallback:'Chatwoot: lectura de respaldo',intent_classified:'Intención clasificada',decision_state:'Decisión del planner',memory_updated:'Memoria actualizada',quality_checked:'Respuesta validada',quality_repair:'Respuesta reparada',quality_fallback:'Respuesta de respaldo',ai_reply_sent:'Respuesta enviada',handoff:'Transferencia',handoff_summary_created:'Resumen de transferencia',handoff_assignment_started:'Asignación iniciada',handoff_assignment_completed:'Asignación completada',handoff_assignment_failed:'Asignación fallida',handoff_assignment_skipped:'Asignación omitida',semantic_normalized:'Texto normalizado',answer_resolved:'Respuesta resuelta',question_resolved:'Pregunta resuelta',resolved_question_blocked:'Pregunta bloqueada (ya resuelta)',frustration_detected:'Frustración detectada',ignored_out_of_schedule:'Ignorado: fuera de horario',ignored_no_usable_messages:'Ignorado: sin mensaje utilizable'};return m[t]||t}
function timelineHtml(events){
  if(!events||!events.length)return '<div class="empty">Sin eventos registrados.</div>';
  return '<div class="timeline">'+events.slice().reverse().map(function(e){
    var details=e.details&&Object.keys(e.details).length?'<details><summary>Detalles</summary><code>'+esc(JSON.stringify(e.details,null,2))+'</code></details>':'';
    return '<div class="event '+eventClass(e)+'"><div class="event-head"><strong>'+esc(eventLabel(e.type))+'</strong><time>'+esc(fmtDate(e.timestamp)||'')+'</time></div>'+details+'</div>';
  }).join('')+'</div>';
}
function alertsHtml(alerts){if(!alerts||!alerts.length)return '<div class="empty">No se detectaron alertas de calidad.</div>';return alerts.map(function(a){return '<div class="alert '+(a.level==='error'?'error':'')+'"><b>'+esc(a.code)+'</b>'+esc(a.message)+'</div>'}).join('')}
function diagnosticsHtml(d){return panel('Estado del sistema',((d&&d.components)||[]).map(function(c){return '<div class="diagnostic"><b>'+esc(c.name)+'</b><span class="status '+esc(c.status)+'">'+esc(c.status==='ok'?'Correcto':c.status==='warning'?'Aviso':c.status==='error'?'Error':c.status)+'</span><span>'+val(c.detail)+'</span></div>'}).join(''))}
function tabButton(id,label,count,tone){return '<button type="button" class="tab'+(id==='summary'?' active':'')+'" data-tab="'+id+'">'+esc(label)+(count?'<span class="count'+(tone?' '+tone:'')+'">'+count+'</span>':'')+'</button>'}
function progressHtml(items){return '<div class="progress-flow">'+(items||[]).map(function(x){return '<div class="progress-step'+(x.done?' done':'')+'"><span>'+(x.done?'✓':'')+'</span>'+esc(x.label)+'</div>'}).join('')+'</div>'}
function slotHtml(slots){if(!slots||!slots.length)return '<div class="empty compact">Sin datos capturados.</div>';return '<div class="slot-grid">'+slots.map(function(s){return '<div class="slot"><b>'+esc(s.key)+'</b><span>'+val(s.value)+'</span><small class="slot-status '+esc(s.status)+'">'+esc(String(s.status||'').replace(/_/g,' '))+'</small></div>'}).join('')+'</div>'}
function sensitiveState(v){return v===false?'No':v===true?'Sí':'Sin definir'}
function orchestratorHtml(m,d){
  var o=m.orchestration||{},f=m.flujo||{},j=m.judgment||{};
  return '<div class="cols">'+
    panel('Orquestador',row('Solicitud directa',o.direct_request&&o.direct_request.type)+row('Respuesta directa',o.direct_answer&&o.direct_answer.type||o.direct_answer)+row('Intención',m.intent&&(m.intent.label||m.intent.id))+row('Acción',d.explanation.action)+row('Siguiente paso',f.siguiente_paso)+row('Última pregunta',m.ultima_pregunta)+row('Preguntas de precio',j.price_requests)+row('Señales de confianza',j.trust_signals)+row('Última objeción',j.last_objection)+row('Prefiere humano',j.human_preference?'Sí':'No'))+
    panel('Protecciones de memoria',row('Preguntas resueltas',(m.resolved_questions||[]).join(', '))+row('Preguntas bloqueadas',(m.blocked_questions||[]).join(', '))+row('CURP disponible',sensitiveState(m.slots&&m.slots.curp_disponible))+row('NSS disponible',sensitiveState(m.slots&&m.slots.nss_disponible))+row('Frustración',m.experiencia&&m.experiencia.frustration_score||0)+row('Contradicciones',(m.contradicciones||[]).length))+
  '</div>';
}
function handoffHtml(m,d){
  var h=m.handoff||{};
  return '<div class="cols">'+
    panel('Asignación',row('Estado',h.status||'No iniciada')+row('Asesor',h.agent_name&&(h.agent_name+(h.agent_id?' (#'+h.agent_id+')':'')))+row('Motivo',h.reason)+row('Asignado',fmtDate(h.assigned_at))+row('Último intento',fmtDate(h.last_attempt_at))+row('Último error',h.last_error))+
    panel('Rotación de hoy',rotationStrip(d.rotations))+
  '</div>';
}
function renderConversation(){
  var d=current,m=d.memory||{},f=m.flujo||{},s=m.ventas||{},i=m.intent||{},h=m.handoff||{};
  var alerts=d.alerts||[],timeline=d.timeline||[];
  el('conversationTitle').innerHTML='<small>#'+esc(d.conversationId)+'</small>';
  var head='<div class="case-head"><h2>'+esc(m.nombre||'Sin nombre')+'</h2><small>'+esc(f.fase||'Sin fase')+(m.actualizado_en?' · actualizado '+esc(fmtDate(m.actualizado_en)):'')+'</small></div>';
  var tabs='<div class="tabs" role="tablist">'+tabButton('summary','Resumen')+tabButton('orchestrator','Orquestador')+tabButton('handoff','Transferencia')+tabButton('intentTab','Intención')+tabButton('planner','Por qué respondió así')+tabButton('timeline','Eventos',timeline.length)+tabButton('alerts','Alertas',alerts.length,alerts.length?'warn':'')+tabButton('memory','Memoria')+tabButton('diagnostics','Sistema')+'</div>';
  var stats=[['Intención',i.label||i.id],['Confianza',pct(i.confidence)],['Siguiente paso',f.siguiente_paso],['Asesor',h.agent_name],['Transferencia',h.status||'No iniciada'],['Temperatura',s.temperatura]];
  var summary='<div id="tab-summary" class="tabpane">'+progressHtml(d.progress)+
    '<div class="stats">'+stats.map(function(a){return '<div class="stat"><small>'+esc(a[0])+'</small><b>'+val(a[1])+'</b></div>'}).join('')+'</div>'+
    panel('Datos capturados',slotHtml(d.slots))+
    '<div class="cols topgap">'+
      panel('Perfil del cliente',row('Nombre',m.nombre)+row('Edad',m.edad)+row('Actividad',m.actividad)+row('IMSS actual',yesNo(m.tiene_imss))+row('Necesidad',m.necesidad_principal)+row('Última cotización',m.ultima_cotizacion)+row('AFORE',m.afore_actual))+
      panel('Estado comercial',row('Plan recomendado',s.plan_recomendado)+row('Temperatura',s.temperatura)+row('Problema',s.problema)+row('Caso de tercero',m.caso_sujeto&&m.caso_sujeto.tipo)+row('Relación',m.caso_sujeto&&m.caso_sujeto.relacion))+
    '</div></div>';
  var pane=function(id,html){return '<div id="tab-'+id+'" class="tabpane hidden">'+html+'</div>'};
  var intent='<div class="cols">'+
    panel('Clasificación',row('ID',i.id)+row('Etiqueta',i.label)+row('Familia',i.family)+row('Prioridad',i.priority)+row('Confianza',pct(i.confidence))+row('Fuente',i.source)+row('Evidencia',(i.evidence||[]).join(', '))+row('Alternativas',(i.alternatives||[]).map(function(a){return typeof a==='string'?a:(a.id||a.label||JSON.stringify(a))}).join(', ')))+
    panel('Flujo seleccionado',row('Fase',f.fase)+row('Siguiente paso',f.siguiente_paso)+row('Última pregunta',m.ultima_pregunta)+row('Preguntas realizadas',(m.preguntas_realizadas||[]).join(' → ')))+
  '</div>';
  var ex=d.explanation||{reasons:[]};
  var why='<div class="why"><b>Razones de la decisión</b><ul>'+(ex.reasons||[]).map(function(r){return '<li>'+esc(r)+'</li>'}).join('')+'</ul>'+row('Acción',ex.action)+row('Dato que buscaba',ex.questionKey)+'</div>';
  el('content').innerHTML=head+tabs+summary+
    pane('orchestrator',orchestratorHtml(m,d))+pane('handoff',handoffHtml(m,d))+pane('intentTab',intent)+pane('planner',why)+
    pane('timeline',timelineHtml(timeline))+pane('alerts',alertsHtml(alerts))+
    pane('memory','<pre>'+esc(JSON.stringify(m,null,2))+'</pre>')+pane('diagnostics',diagnosticsHtml(d.diagnostics));
}
function switchTab(id){
  document.querySelectorAll('#content .tabpane').forEach(function(p){p.classList.toggle('hidden',p.id!=='tab-'+id)});
  document.querySelectorAll('#content .tab').forEach(function(b){b.classList.toggle('active',b.dataset.tab===id)});
}
async function show(id){
  active=id;markActive();
  el('content').innerHTML='<div class="empty">Cargando expediente…</div>';
  try{current=await api('/inspector/api/conversations/'+id);if(active===id)renderConversation()}
  catch(e){el('content').innerHTML='<div class="empty bad">'+esc(e.message)+'</div>'}
}
function toggleAlerts(){alertsOnly=!alertsOnly;el('alertBtn').setAttribute('aria-pressed',String(alertsOnly));loadList()}
async function refreshAll(){
  await Promise.all([loadHealth(),loadDashboard(),loadList()]);
  if(active)await show(active);
}

/* ---------- Fechas ---------- */
function dateISO(d){var y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day}
function setRange(kind){
  var now=new Date(),from='',to='';
  if(kind==='today'){from=to=dateISO(now)}
  else if(kind==='yesterday'){var y=new Date(now);y.setDate(y.getDate()-1);from=to=dateISO(y)}
  else if(kind==='7'){var s=new Date(now);s.setDate(s.getDate()-6);from=dateISO(s);to=dateISO(now)}
  else if(kind==='30'){var s2=new Date(now);s2.setDate(s2.getDate()-29);from=dateISO(s2);to=dateISO(now)}
  el('fromDate').value=from;el('toDate').value=to;
  document.querySelectorAll('[data-range]').forEach(function(b){b.classList.toggle('active',b.dataset.range===kind)});
  if(token())refreshAll();
}

/* ---------- Análisis ---------- */
var ANALYTICS_STATE={loaded:false};
function setAnalyticsRange(kind){
  var n=new Date(),to=dateISO(n),from=to;
  if(kind==='7'){var d=new Date(n);d.setDate(d.getDate()-6);from=dateISO(d)}
  if(kind==='30'){var d2=new Date(n);d2.setDate(d2.getDate()-29);from=dateISO(d2)}
  if(kind==='month')from=dateISO(new Date(n.getFullYear(),n.getMonth(),1));
  el('analyticsFrom').value=from;el('analyticsTo').value=to;
  document.querySelectorAll('[data-analytics-range]').forEach(function(b){b.classList.toggle('active',b.dataset.analyticsRange===kind)});
  loadAnalytics();
}
function aDelta(v){if(v===null||v===undefined)return '<span class="delta neutral" title="Sin periodo previo para comparar">s/d</span>';var c=v>0?'up':v<0?'down':'neutral';return '<span class="delta '+c+'" title="Contra el periodo anterior">'+(v>0?'+':'')+esc(v)+'%</span>'}
function aMetric(label,value,sub,delta){return '<div class="metric-card"><span>'+esc(label)+'</span><b>'+esc(value==null?0:value)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+(delta!==false?aDelta(delta):'')+'</div>'}
// numCols: índices de columnas numéricas, alineadas a la derecha.
function aTable(h,rows,numCols){
  numCols=numCols||[];
  var cls=function(i){return numCols.indexOf(i)>=0?' class="num"':''};
  return '<div class="analytics-table-wrap"><table class="analytics-table"><thead><tr>'+h.map(function(x,i){return '<th'+cls(i)+'>'+esc(x)+'</th>'}).join('')+'</tr></thead><tbody>'+
    (rows.length?rows.map(function(r){return '<tr>'+r.map(function(c,i){return '<td'+cls(i)+'>'+esc(String(c??''))+'</td>'}).join('')+'</tr>'}).join(''):'<tr><td colspan="'+h.length+'" class="nil">Sin datos en el periodo.</td></tr>')+
  '</tbody></table></div>';
}
function aBars(items,labelKey,valueKey){
  if(!items.length)return '<div class="empty compact">Sin datos en el periodo.</div>';
  var max=Math.max(1,...items.map(function(x){return Number(x[valueKey]||0)}));
  return items.map(function(x){var v=Number(x[valueKey]||0),w=v?Math.max(2,Math.round(v/max*100)):0;return '<div class="bar-row"><span>'+esc(String(x[labelKey]))+'</span><div class="meter"><i style="width:'+w+'%"></i></div><b>'+v+'</b></div>'}).join('');
}
function card(title,body,sub){return '<section class="analytics-card"><div class="card-title"><b>'+esc(title)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</div>'+body+'</section>'}
function renderAnalytics(d){
  var k=d.kpis||{},p=d.projection||{},c=d.comparison||{},ph=p.projected_handoffs||{};
  el('analyticsContent').innerHTML=
  '<div class="analytics-kpis">'+
    aMetric('Conversaciones',k.conversations,null,c.conversations?.delta_pct)+
    aMetric('Transferencias',k.handoffs,(k.handoff_rate??0)+'% de las conversaciones',c.handoffs?.delta_pct)+
    aMetric('Alertas',k.alerts,(k.alerts_per_100??0)+' por cada 100',c.alerts?.delta_pct)+
    aMetric('Objeciones de precio',k.price_objections,null,false)+
    aMetric('Pidieron un humano',k.human_requests,null,false)+
    aMetric('CURP recibidas',k.curp_received,null,false)+
  '</div>'+
  '<div class="analytics-grid two">'+
    card('Conversaciones por día','<div class="bars">'+aBars(d.daily||[],'date','count')+'</div>')+
    card('Actividad por hora','<div class="bars cols2">'+aBars((d.hourly||[]).map(function(x){return {label:String(x.hour).padStart(2,'0')+':00',count:x.count}}),'label','count')+'</div>')+
  '</div>'+
  '<div class="analytics-grid two">'+
    card('Intenciones',aTable(['Intención','Casos','%'],(d.intents||[]).map(function(x){return [x.intent,x.count,x.share+'%']}),[1,2]))+
    card('Embudo',aTable(['Etapa','Casos','%'],(d.funnel||[]).map(function(x){return [x.stage,x.count,x.rate+'%']}),[1,2]))+
  '</div>'+
  '<div class="analytics-grid">'+
    card('Distribución por asesor',aTable(['Asesor','Conversaciones','Transferencias','Tasa','Alertas','Objeciones de precio'],(d.advisors||[]).map(function(x){return [x.advisor,x.conversations,x.handoffs,x.handoff_rate+'%',x.alerts,x.price_objections]}),[1,2,3,4,5]))+
  '</div>'+
  '<div class="analytics-grid two">'+
    card('Calidad por versión del Core',aTable(['Versión','Conversaciones','Alertas','% alertas','% transferidas'],(d.versions||[]).map(function(x){return [x.version,x.conversations,x.alerts,x.alert_rate+'%',x.handoff_rate+'%']}),[1,2,3,4]))+
    card('Proyección del mes',
      '<div class="projection-current"><b>'+Number(p.current||0)+'</b><small>conversaciones acumuladas · '+Number(p.daily_average||0)+' por día · faltan '+Number(p.remaining_days||0)+' días</small></div>'+
      '<div class="projection-scenarios">'+
        '<div><span>Conservador</span><b>'+Number(p.conservative||0)+'</b><small>≈ '+Number(ph.conservative||0)+' transferencias</small></div>'+
        '<div class="base"><span>Esperado</span><b>'+Number(p.base||0)+'</b><small>≈ '+Number(ph.base||0)+' transferencias</small></div>'+
        '<div><span>Alto</span><b>'+Number(p.high||0)+'</b><small>≈ '+Number(ph.high||0)+' transferencias</small></div>'+
      '</div><div class="projection-note">Estimación estadística'+(p.methodology?' ('+esc(p.methodology)+')':'')+'. No garantiza resultados.</div>')+
  '</div>';
}
async function loadAnalytics(){
  if(!token()){el('analyticsContent').innerHTML='<div class="empty">Escribe el token del Inspector arriba para calcular las métricas.</div>';return}
  var q=new URLSearchParams();if(el('analyticsFrom').value)q.set('from',el('analyticsFrom').value);if(el('analyticsTo').value)q.set('to',el('analyticsTo').value);
  el('analyticsContent').innerHTML='<div class="empty">Calculando métricas…</div>';
  try{var d=await api('/inspector/api/analytics?'+q.toString());ANALYTICS_STATE.loaded=true;renderAnalytics(d)}catch(e){el('analyticsContent').innerHTML='<div class="alert error">'+esc(e.message)+'</div>'}
}
function switchMainTab(tab){
  document.querySelectorAll('[data-main-tab]').forEach(function(b){b.classList.toggle('active',b.dataset.mainTab===tab)});
  el('analyticsView').classList.toggle('hidden',tab!=='analytics');
  el('conversationsView').classList.toggle('hidden',tab==='analytics');
  if(tab==='analytics'&&!ANALYTICS_STATE.loaded)setAnalyticsRange('30');
}

/* ---------- Eventos ---------- */
function bindUi(){
  restoreToken();
  document.querySelectorAll('[data-main-tab]').forEach(function(b){b.addEventListener('click',function(){switchMainTab(b.dataset.mainTab)})});
  document.querySelectorAll('[data-analytics-range]').forEach(function(b){b.addEventListener('click',function(){setAnalyticsRange(b.dataset.analyticsRange)})});
  el('analyticsRefresh').addEventListener('click',loadAnalytics);

  el('refreshBtn').addEventListener('click',function(){
    if(!token()){setTokenStatus('Escribe el token del Inspector','warn');el('token').focus();return}
    refreshAll();
  });
  el('alertBtn').addEventListener('click',toggleAlerts);
  el('token').addEventListener('keydown',function(event){
    if(event.key==='Enter'){
      event.preventDefault();
      if(!token()){setTokenStatus('Escribe el token del Inspector','warn');return}
      refreshAll();
    }
  });
  el('token').addEventListener('input',function(){var value=el('token').value.trim();if(value)sessionStorage.setItem(TOKEN_KEY,value)});

  var debounce;
  ['search','intent','advisor','phase','temperature'].forEach(function(id){
    el(id).addEventListener(id==='search'?'input':'change',function(){
      if(!token())return;
      clearTimeout(debounce);
      debounce=setTimeout(loadList,id==='search'?220:0);
    });
  });
  ['fromDate','toDate','sort'].forEach(function(id){
    el(id).addEventListener('change',function(){
      document.querySelectorAll('[data-range]').forEach(function(b){b.classList.remove('active')});
      if(token())refreshAll();
    });
  });
  document.querySelectorAll('[data-range]').forEach(function(btn){
    btn.addEventListener('click',function(){setRange(btn.dataset.range)});
  });

  el('list').addEventListener('click',function(event){
    var item=event.target.closest('[data-conversation-id]');
    if(item)show(Number(item.dataset.conversationId));
  });
  el('content').addEventListener('click',function(event){
    var tab=event.target.closest('[data-tab]');
    if(tab)switchTab(tab.dataset.tab);
  });

  if(token())refreshAll();
}

document.addEventListener('DOMContentLoaded',bindUi);
