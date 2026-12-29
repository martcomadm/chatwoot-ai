import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationProgress, handoffMetrics, rotationOverview, slotStates } from '../src/inspector/operations-service.js';

test('muestra siguiente asesor de hoy', () => {
  const advisors = { queueFor: day => day === 0 ? [{ id: 2, name: 'Beto' }, { id: 1, name: 'Ana', last_assigned_at: '2026-08-09T10:00:00Z' }] : [] };
  const [today] = rotationOverview(advisors, 'America/Mexico_City', new Date('2026-08-09T18:00:00Z'));
  assert.equal(today.nextAgent.name, 'Beto'); assert.equal(today.lastAgentName, 'Ana');
});
test('calcula distribucion de handoffs',()=>{
  const m=handoffMetrics([{handoffStatus:'completed',handoffAgent:'Elizabeth'},{handoffStatus:'completed',handoffAgent:'Elizabeth'},{handoffStatus:'completed',handoffAgent:'Jonathan'},{handoffStatus:'pending'}]);
  assert.equal(m.completed,3); assert.equal(m.pending,1); assert.equal(m.byAgent[0].count,2);
});

test('marca slot no disponible',()=>{
  const slots=slotStates({slots:{curp_disponible:false},resolved_questions:[]});
  assert.equal(slots.find(x=>x.key==='curp').status,'no_disponible');
});

test('embudo completa handoff',()=>{
  const p=conversationProgress({intent:{id:'SERVICIO'},nombre:'Ana',curp_recibida:true,flujo:{fase:'transferencia'},handoff:{status:'completed'}});
  assert.equal(p.at(-1).done,true);
});
