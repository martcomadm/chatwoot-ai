import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConversationProcessor } from "../src/core/conversation-processor.js";
import { MemoryStore } from "../src/memory/memory-store.js";
import { ageFrom, birthDateFromCurp } from "../src/core/capture.js";
import { asksForAdvisor, asksForCall, isUpset, reportsPayment } from "../src/core/immediate-handoff.js";
import { formatPhone, phoneInText } from "../src/core/phone.js";
import { cleanDocument, sniffType } from "../src/ai/documents.js";

const CURP = "LOAA900101MDFPNN09";
function chat({ advisor = { id: 7, name: "Pamela Montiel" }, documents = [], audio = null, ai = {} } = {}) {
  const memories = new MemoryStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mia-")), "m.json"));
  const state = { public: [], private: [], labels: [], assigned: null, advisor, documents, audio, assignee: 12 };
  let next = 1;
  const config = { chatwoot: { inboxId: 6, agentId: 12 }, ai: { timezone: "America/Mexico_City", startHour: 0, endHour: 24, maxReplyChars: 850, assignedLabel: "asignado", unattendedLabel: "sin_atender", validationLabel: "validacion" } };
  const conversation = () => ({ inbox_id: 6, status: "open", meta: { assignee: { id: state.assignee }, sender: state.sender }, messages: [] });
  const processor = new ConversationProcessor({
    config, memories,
    chatwoot: {
      async getConversation() { return conversation(); }, async getLabels() { return { payload: state.labels }; },
      async sendMessage(_id, text, priv) { (priv ? state.private : state.public).push(text); },
    },
    labels: { async mergeSafe(_id, add) { state.labels = [...new Set([...state.labels, ...add])]; return state.labels; } },
    ai: {
      async extractAmbiguous() { return {}; },
      async generateDecision() { throw new Error("sin IA: usa la pregunta fija"); },
      async transcribeAudio() { return state.audio ? { ok: true, text: state.audio } : { ok: false, reason: "error" }; },
      async readDocuments() { return { documentos: state.documents.map(cleanDocument), fallos: 0 }; },
      ...ai,
    },
    inspectorEvents: { async record() {} },
    handoffRouter: { async arrive() { return state.share || null; }, async hasAdvisor() { return Boolean(state.advisor); }, async route(options) {
      state.route = options;
      if (options.only && state.directFails) return { status: "failed", error: "x" };
      if (options.only) { state.assigned = options.reserved; return { status: "completed", agent: state.share, assigned_at: new Date().toISOString() }; }
      if (!state.advisor) return { status: "skipped", reason: "no_agents_configured" };
      state.assigned = state.advisor.id; return { status: "completed", agent: state.advisor, assigned_at: new Date().toISOString() };
    } },
  });
  const send = async (content, attachments = []) => {
    const id = String(next++);
    await processor.process(1, { ids: [id], sources: [], webhookMessages: new Map([[id, { id, content, attachments, message_type: "incoming", created_at: next }]]) });
    return state.public.at(-1);
  };
  return { send, state, processor, memory: () => memories.get(1) };
}
const photo = [{ file_type: "image", data_url: "https://x/1.jpg" }], voice = [{ file_type: "audio", data_url: "https://x/1.ogg" }];
async function untilCurp(c) {
  await c.send("Hola, quiero servicio médico"); await c.send("Ana López Aguilar"); await c.send("36"); return c.send("Soy comerciante");
}

test("se presenta como Mía, junta los datos, pide el NSS una vez y asigna", async () => {
  const c = chat();
  const first = await c.send("Hola, quiero servicio médico");
  assert.match(first, /^Hola, soy Mía, asistente virtual de MARTCOM\./);
  assert.match(first, /nombre completo/);
  assert.match(await c.send("Ana López Aguilar"), /años/);
  assert.match(await c.send("36"), /dedicas/);
  assert.match(await c.send("Soy comerciante"), /CURP/);
  assert.match(await c.send(CURP), /Seguridad Social/);
  assert.equal(c.state.assigned, null);
  assert.match(await c.send("no lo tengo"), /Pamela Montiel/);
  assert.equal(c.state.assigned, 7);
  assert.equal(c.state.public.filter(t => t.includes("soy Mía")).length, 1);
  assert.equal(c.state.public.filter(t => t.includes("Seguridad Social")).length, 1);
  const note = c.state.private.at(-1);
  for (const part of ["Ana López Aguilar", "36", "independiente", "Servicio médico", CURP, "no lo tiene"]) assert.ok(note.includes(part), `falta ${part} en:\n${note}`);
  assert.ok(c.state.labels.includes("validacion"));
});
test("nunca pregunta si ya tiene IMSS", async () => {
  const c = chat(); await untilCurp(c);
  assert.ok(c.state.public.every(t => !/alta activa|tienes IMSS/i.test(t)));
});
test("con el NSS también asigna y lo pone en la nota", async () => {
  const c = chat(); await untilCurp(c); await c.send(CURP); await c.send("12345678901");
  assert.equal(c.state.assigned, 7); assert.match(c.state.private.at(-1), /NSS: 12345678901/);
});
test("cualquier respuesta al NSS que no sea una pausa termina en asignación", async () => {
  for (const answer of ["no sé cuál es", "mañana te lo mando", "ok"]) {
    const c = chat(); await untilCurp(c); await c.send(CURP); await c.send(answer);
    assert.equal(c.state.assigned, 7, answer);
  }
});
test("si no contesta lo del NSS, se asigna solo a los 10 minutos", async () => {
  const c = chat(); await untilCurp(c); await c.send(CURP);
  await c.processor.sweep(Date.now() + 5 * 60000); assert.equal(c.state.assigned, null);
  await c.processor.sweep(Date.now() + 11 * 60000); assert.equal(c.state.assigned, 7);
});
test("el repaso no toca chats que ya tiene una persona", async () => {
  const c = chat(); await untilCurp(c); await c.send(CURP); c.state.assignee = 40;
  await c.processor.sweep(Date.now() + 11 * 60000); assert.equal(c.state.assigned, null);
});
test("CURP antes de tiempo: guarda edad y sigue con lo que falta", async () => {
  const c = chat(); assert.match(await c.send(`Quiero afiliarme al IMSS, mi curp es ${CURP}`), /nombre/);
  assert.equal(c.state.assigned, null);
  assert.match(await c.send("Ana López Aguilar"), /dedicas/);
});
test("CURP incompleta: la pide de nuevo", async () => {
  const c = chat(); await untilCurp(c); assert.match(await c.send("LOAA900101MDFPNN"), /18/); assert.equal(c.state.assigned, null);
});
test("no tiene CURP: asigna y lo avisa", async () => {
  const c = chat(); await untilCurp(c); await c.send("no tengo curp"); await c.send("tampoco");
  assert.equal(c.state.assigned, 7); assert.match(c.state.private.at(-1), /CURP: No la tiene/);
});
test("pausa cuando la está buscando", async () => {
  const c = chat(); await untilCurp(c); assert.match(await c.send("espérame, la estoy buscando"), /tómate tu tiempo/); assert.equal(c.state.assigned, null);
  assert.match(await c.send(CURP), /Seguridad Social/);
});
test("audio: usa lo que dijo y no asigna por ser audio", async () => {
  const c = chat({ audio: "Hola, quiero servicio médico" });
  assert.match(await c.send("", voice), /nombre completo/); assert.equal(c.state.assigned, null);
  assert.match(c.state.private[0], /servicio médico/);
});
test("audio pidiendo un asesor: asigna", async () => {
  const c = chat({ audio: "Quiero hablar con un asesor" }); await c.send("", voice); assert.equal(c.state.assigned, 7);
});
test("audio que no se entiende: pide escribirlo; al segundo, asigna", async () => {
  const c = chat(); assert.match(await c.send("", voice), /escribir/); assert.equal(c.state.assigned, null);
  await c.send("", voice); assert.equal(c.state.assigned, 7);
});
test("foto de INE: toma nombre, CURP y edad, y pide lo que falta", async () => {
  const c = chat({ documents: [{ tipo: "ine", nombre: "ANA LOPEZ AGUILAR", curp: CURP, fecha_nacimiento: "1990-01-01" }] });
  await c.send("Hola, quiero servicio médico"); assert.match(await c.send("", photo), /dedicas/);
  assert.equal(c.state.assigned, null); assert.equal(c.memory().curp_valor, CURP); assert.ok(c.memory().edad >= 36);
});
test("comprobante de pago: asigna de inmediato", async () => {
  const c = chat({ documents: [{ tipo: "comprobante_pago", nombre: "Banco Juan Perez" }] });
  const text = await c.send("", photo); assert.equal(c.state.assigned, 7); assert.match(text, /^Hola, soy Mía.*pago/); assert.equal(c.memory().nombre, null);
});
test("foto cualquiera no asigna; foto borrosa pide el dato", async () => {
  const c = chat({ documents: [{ tipo: "otro" }] }); await untilCurp(c);
  assert.match(await c.send("", photo), /CURP/); assert.equal(c.state.assigned, null);
  c.state.documents = [{ tipo: "curp", legible: false }]; assert.match(await c.send("", photo), /No alcancé a leer/); assert.equal(c.state.assigned, null);
});
test("pide asesor, reporta pago o se molesta: asigna de inmediato", async () => {
  for (const text of ["Quiero hablar con un asesor", "Ya hice el pago", "Estoy muy molesto con ustedes", "pésimo servicio", "me pueden llamar"]) {
    const c = chat(); await c.send(text); assert.equal(c.state.assigned, 7, text); assert.match(c.state.private.at(-1), /Motivo/);
  }
});
test("sin asesores: avisa una vez, no pone validacion y asigna cuando haya alguien", async () => {
  const c = chat({ advisor: null }); await c.send("Quiero un asesor");
  assert.match(c.state.public.at(-1), /en cuanto esté disponible/); assert.ok(!c.state.labels.includes("validacion"));
  await c.send("hola?"); await c.send("sigues ahí?");
  assert.equal(c.state.private.filter(t => t.includes("⚠️")).length, 1);
  c.state.advisor = { id: 9, name: "Vicente" }; await c.processor.sweep(Date.now() + 6 * 60000);
  assert.equal(c.state.assigned, 9); assert.ok(c.state.labels.includes("validacion"));
});
test("después de asignar ya no contesta", async () => {
  const c = chat(); await c.send("Quiero un asesor"); const n = c.state.public.length; await c.send("hola"); assert.equal(c.state.public.length, n);
});
test("la duda de precio se contesta sin cantidades y no se toma como ocupación", async () => {
  const c = chat(); await c.send("quiero servicio médico"); await c.send("Ana López Aguilar"); await c.send("36");
  const text = await c.send("cuanto cuesta"); assert.match(text, /costos te los da.*asesor/); assert.match(text, /dedicas/); assert.equal(c.memory().actividad, null);
});
test("si la IA inventa un precio o dice ser asesora, no se manda", async () => {
  for (const reply of ["Cuesta $1,500 al mes. ¿Cuál es tu nombre?", "Soy asesora de MARTCOM. ¿Cuál es tu nombre?"]) {
    const c = chat({ ai: { async generateDecision() { return { reply }; }, async repairDecision() { return { reply }; } } });
    assert.doesNotMatch(await c.send("quiero servicio médico"), /1,500|asesora/);
  }
});
test("respuesta de la IA con saludo propio no se presenta dos veces", async () => {
  const c = chat({ ai: { async generateDecision() { return { reply: "¡Hola! Soy Mía, asistente virtual de MARTCOM. ¿Me compartes tu nombre completo?" }; } } });
  assert.equal(await c.send("quiero servicio médico"), "Hola, soy Mía, asistente virtual de MARTCOM. ¿Me compartes tu nombre completo?");
});
test("frases que piden asesor y frases que no", () => {
  for (const t of ["asesor", "Me comunica con alguien por favor", "páseme con un ejecutivo", "márcame", "necesito un asesor"]) assert.ok(asksForAdvisor(t), t);
  for (const t of ["necesito asegurar a una persona", "quiero dar de alta a alguien", "necesito asesoría", "no quiero que me llamen", "háblenme de los planes", "eres una persona?"]) assert.ok(!asksForAdvisor(t), t);
  for (const t of ["ya pagué", "te mando el comprobante", "acabo de hacer la transferencia"]) assert.ok(reportsPayment(t), t);
  for (const t of ["cómo hago el pago?", "mando comprobante de domicilio", "cuánto pago"]) assert.ok(!reportsPayment(t), t);
  assert.ok(!isUpset("disculpa la molestia"));
});
test("edad desde la CURP", () => {
  assert.equal(birthDateFromCurp(CURP), "1990-01-01"); assert.equal(birthDateFromCurp("LOAA050101MDFPNNA9"), "2005-01-01");
  assert.equal(ageFrom("1990-06-15", new Date(2026, 5, 14)), 35); assert.equal(ageFrom("1990-06-15", new Date(2026, 5, 15)), 36);
});
test("solo se analizan imágenes y PDF reales", () => {
  assert.equal(sniffType(Buffer.from("%PDF-1.7 aaaaaaa")), "application/pdf"); assert.equal(sniffType(Buffer.from("<html><body></body>")), null);
});
test("si el cliente deja de contestarle a Mía 20 minutos, pasa al asesor en turno", async () => {
  const c = chat(); await c.send("Hola, quiero servicio médico"); await c.send("Ana López Aguilar");
  await c.processor.sweep(Date.now() + 19 * 60000); assert.equal(c.state.assigned, null);
  await c.processor.sweep(Date.now() + 21 * 60000); assert.equal(c.state.assigned, 7);
  assert.match(c.state.public.at(-1), /no dejarte esperando, Ana.*Pamela Montiel/); assert.match(c.state.private.at(-1), /dejó de contestar por 20 min\. Faltó: edad, ocupación, CURP/);
  const n = c.state.public.length; await c.processor.sweep(Date.now() + 60 * 60000); assert.equal(c.state.public.length, n);
});
test("si el cliente vuelve a escribir, los 20 minutos empiezan de nuevo", async () => {
  const c = chat(); await c.send("Hola, quiero servicio médico"); await c.processor.memories.merge(1, { esperando_desde: new Date(Date.now() - 19 * 60000).toISOString() });
  await c.send("Ana López Aguilar"); await c.processor.sweep(Date.now() + 5 * 60000); assert.equal(c.state.assigned, null);
});
test("los chats anteriores a esta versión no se mueven de golpe", async () => {
  const c = chat(); await c.processor.memories.merge(1, { nombre: "Vieja" }); await c.processor.sweep(Date.now() + 60 * 60000); assert.equal(c.state.assigned, null);
});
test("lo que llega fuera de horario se asigna al abrir", async () => {
  const c = chat(); Object.assign(c.processor.config.ai, { startHour: 0, endHour: 0 }); await c.send("Hola"); assert.equal(c.state.public.length, 0);
  c.processor.config.ai.endHour = 24; await c.processor.sweep(Date.now() + 30 * 60000); assert.equal(c.state.assigned, 7);
});
test("porcentaje directo: asigna sin que Mía escriba, también fuera de horario", async () => {
  for (const endHour of [24, 0]) {
    const c = chat(); c.processor.config.ai.endHour = endHour; c.state.share = { id: 9, name: "Adjutor", percent: 50, directo: true }; await c.send("Hola, quiero servicio médico");
    assert.equal(c.state.assigned, 9); assert.deepEqual([c.state.public, c.state.private], [[], []]); assert.equal(c.memory().handoff.kind, "directo");
  }
});
test("porcentaje sin directo: Mía junta los datos y luego se lo pasa a él", async () => {
  const c = chat(); c.state.share = { id: 9, name: "Adjutor", percent: 50, directo: false }; await c.send("Hola"); assert.equal(c.state.public.length, 1); await c.send("quiero un asesor"); assert.equal(c.state.route.reserved, 9);
});
test("si falla la asignación directa, Mía atiende al cliente", async () => {
  const c = chat(); c.state.share = { id: 9, name: "Adjutor", percent: 50, directo: true }; c.state.directFails = true; await c.send("Hola"); assert.equal(c.state.public.length, 1); assert.equal(c.memory().reparto, 0);
});
test("un chat que ya estaba con Mía no entra al reparto", async () => {
  const c = chat(); await c.send("Hola"); c.state.share = { id: 9, name: "Adjutor", percent: 50, directo: true }; await c.send("quiero servicio médico"); assert.equal(c.state.assigned, null);
});
test("si pide llamada, la nota empieza con su número", async () => {
  const c = chat(); c.state.sender = { phone_number: "+5215512345678" };
  await c.send("Hola, me pueden llamar por favor"); assert.equal(c.state.assigned, 7);
  assert.match(c.state.private.at(-1), /^📞 QUIERE QUE LE LLAMEN: \+525512345678\n📋/); assert.match(c.state.private.at(-1), /Motivo: El cliente pidió que le llamen/);
});
test("si da otro número para la llamada, salen los dos", async () => {
  const c = chat(); c.state.sender = { phone_number: "+525512345678" };
  await c.send("Márquenme al 81 2345 6789"); assert.match(c.state.private.at(-1), /^📞 .*\+528123456789 \(lo dio en el chat\) · Su WhatsApp: \+525512345678\n/);
});
test("el número también sale al pedir llamada en un audio, si se quedó pendiente y sin teléfono avisa", async () => {
  const voz = chat({ audio: "llámeme por favor" }); voz.state.sender = { identifier: "5215512345678@s.whatsapp.net" };
  await voz.send("", voice); assert.match(voz.state.private.at(-1), /LLAMEN: \+525512345678\n/);
  const c = chat({ advisor: null }); c.state.sender = { phone_number: "+525512345678" };
  await c.send("quiero una llamada"); c.state.advisor = { id: 7, name: "Pamela Montiel" };
  await c.send("al 8123456789"); assert.match(c.state.private.at(-1), /LLAMEN: \+528123456789 /);
  const sin = chat(); await sin.send("llámenme"); assert.match(sin.state.private.at(-1), /no tiene número registrado/);
});
test("pedir asesor muestra el teléfono y los demás casos no", async () => {
  const c = chat(); c.state.sender = { phone_number: "+525512345678" }; await c.send("quiero un asesor"); assert.match(c.state.private.at(-1), /^📞 Teléfono: \+525512345678\n/);
  const p = chat(); p.state.sender = { phone_number: "+525512345678" }; await p.send("ya pagué"); assert.ok(!p.state.private.at(-1).includes("📞"));
});
test("distingue pedir una llamada", () => {
  for (const t of ["llámeme", "márqueme por favor", "me puede marcar", "quiero que me llamen", "necesito una llamada", "prefiero hablar por teléfono", "favor de llamar", "¿me marcas?"]) assert.ok(asksForCall(t), t);
  for (const t of ["no me llamen", "no me marquen por favor", "no quiero que me llamen", "me llamo Ana", "me marca error", "recibí una llamada", "me dijeron por teléfono que sí", "quiero información"]) assert.ok(!asksForCall(t), t);
  assert.equal(phoneInText("mi nss es 12345678901"), null); assert.equal(phoneInText("tel (55) 1234-5678, gracias"), "+525512345678"); assert.equal(phoneInText("+52 1 55 1234 5678"), "+525512345678"); assert.equal(formatPhone("+13105551234"), "+13105551234");
});
