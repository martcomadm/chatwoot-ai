import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { parsePhoneList, OutreachStore, OutreachService, OUTREACH_TEMPLATE } from "../src/operations/outreach/outreach-service.js";

// 16-dic: Admin sube una lista de números nuevos; Mia manda la plantilla nuevaconversacion y, cuando contestan,
// arranca la venta normal. Números ficticios (formato válido, no reales).

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "outreach-")), "outreach.json");
// 9:30 a. m. en CDMX (UTC-6) = 15:30 UTC.
const AT_930 = new Date("2026-12-17T15:30:00Z");

function fakeChatwoot({ existing = {}, phones = [] } = {}) {
  const calls = { contacts: [], conversations: [], templates: [], inboxes: [] };
  let seq = 500;
  return {
    calls,
    async searchContacts(q) { return { payload: Object.values(existing).filter(c => c.phone_number.endsWith(q)) }; },
    async contactConversations(id) { return { payload: existing[id]?.conversations || [] }; },
    async createContact(body) { calls.contacts.push(body); const id = ++seq; return { payload: { contact: { id, phone_number: body.phone_number, contact_inboxes: [{ source_id: `whatsapp:${body.phone_number}`, inbox: { id: body.inbox_id } }] } } }; },
    async createContactInbox(contactId, body) { calls.inboxes.push([contactId, body]); return { source_id: `whatsapp:${existing[contactId].phone_number}`, inbox: { id: body.inbox_id } }; },
    async createConversation(body) { calls.conversations.push(body); return { id: ++seq + 9000 }; },
    async listConversations() { return { data: { payload: phones.map(p => ({ meta: { sender: { phone_number: p } } })) } }; },
  };
}
const fakeTemplates = (fail = false) => ({ sent: [], async sendNamed(id, name) { if (fail) return { sent: false, reason: "template_not_synced", name }; this.sent.push([id, name]); return { sent: true, name }; } });

test("la lista acepta 10 dígitos, +52, +521, espacios y guiones; nombre opcional; marca inválidos y repetidos", () => {
  const r = parsePhoneList("55 1234 5678\n+52 33-1234-5678, Rosa Prueba\n5215598765432\tJuan Prueba\n12345\n55 1234 5678\n\nhola");
  assert.deepEqual(r.items.map(i => i.phone10), ["5512345678", "3312345678", "5598765432"]);
  assert.equal(r.items[1].name, "Rosa Prueba");
  assert.equal(r.items[2].name, "Juan Prueba");
  assert.deepEqual(r.invalid, ["12345", "hola"]);
  assert.equal(r.duplicates, 1);
});

test("manda la plantilla: crea contacto y conversación asignada a Mia en el inbox, y anota la campaña en la memoria", async () => {
  const store = new OutreachStore(tmp());
  const chatwoot = fakeChatwoot({ phones: ["+5215511112222", "+5215533334444", "+523312340000"] });
  const templates = fakeTemplates(); const merged = [];
  const svc = new OutreachService({ store, chatwoot, templates, memories: { async merge(id, v) { merged.push([id, v]); } }, inboxId: 7, miaAgentId: 53 });
  const c = store.create({ name: "Lista prueba", perHour: 10, items: parsePhoneList("5512345678, Rosa Prueba").items, by: "admin" });
  await svc.tick(AT_930);
  assert.equal(chatwoot.calls.contacts[0].phone_number, "+5215512345678", "usa el formato de los contactos que ya existen (+521)");
  assert.equal(chatwoot.calls.contacts[0].name, "Rosa Prueba");
  assert.equal(chatwoot.calls.contacts[0].inbox_id, 7);
  assert.deepEqual({ ...chatwoot.calls.conversations[0], contact_id: undefined }, { source_id: "whatsapp:+5215512345678", inbox_id: 7, contact_id: undefined, assignee_id: 53, status: "open" });
  assert.equal(templates.sent[0][1], OUTREACH_TEMPLATE.name);
  const item = store.get(c.id).items[0];
  assert.equal(item.status, "sent");
  assert.ok(item.conversation_id);
  assert.equal(merged[0][0], item.conversation_id);
  assert.equal(merged[0][1].outreach.campaign_id, c.id);
  assert.equal(store.get(c.id).status, "done");
});

test("no le manda a quien ya tiene conversación; si el contacto existe sin conversación, usa ese contacto", async () => {
  const store = new OutreachStore(tmp());
  const chatwoot = fakeChatwoot({ existing: {
    11: { id: 11, phone_number: "+5215512345678", conversations: [{ id: 3001 }] },
    12: { id: 12, phone_number: "+5215598765432", conversations: [], contact_inboxes: [] },
  } });
  const templates = fakeTemplates();
  const svc = new OutreachService({ store, chatwoot, templates, memories: { async merge() {} }, inboxId: 7, miaAgentId: 53, mxPrefix: "+521" });
  const c = store.create({ name: "x", perHour: 10, items: parsePhoneList("5512345678\n5598765432").items });
  await svc.tick(AT_930);
  const [a, b] = store.get(c.id).items;
  assert.equal(a.status, "existing");
  assert.equal(a.conversation_id, 3001);
  assert.equal(b.status, "sent");
  assert.equal(chatwoot.calls.contacts.length, 0, "no crea otro contacto");
  assert.deepEqual(chatwoot.calls.inboxes[0], [12, { inbox_id: 7 }]);
  assert.equal(templates.sent.length, 1);
});

test("respeta el ritmo por hora y solo envía de 9:00 a 19:00 (CDMX)", async () => {
  const store = new OutreachStore(tmp());
  const chatwoot = fakeChatwoot();
  const templates = fakeTemplates();
  const svc = new OutreachService({ store, chatwoot, templates, memories: { async merge() {} }, inboxId: 7, miaAgentId: 53, mxPrefix: "+52" });
  const list = Array.from({ length: 8 }, (_, i) => `55000000${String(i).padStart(2, "0")}`).join("\n");
  const c = store.create({ name: "x", perHour: 3, items: parsePhoneList(list).items });
  await svc.tick(new Date("2026-12-17T14:59:00Z")); // 8:59 CDMX
  assert.equal(templates.sent.length, 0);
  await svc.tick(new Date("2026-12-17T01:30:00Z")); // 19:30 CDMX del día anterior
  assert.equal(templates.sent.length, 0);
  await svc.tick(AT_930);
  await svc.tick(new Date(AT_930.getTime() + 60_000));
  assert.equal(templates.sent.length, 3, "máximo 3 en la hora");
  await svc.tick(new Date(AT_930.getTime() + 61 * 60_000));
  assert.equal(templates.sent.length, 6);
  assert.equal(store.summary(store.get(c.id)).pending, 2);
});

test("pausar, reanudar y cancelar; si la plantilla no está en Chatwoot se pausa solo y no recorre toda la lista", async () => {
  const store = new OutreachStore(tmp());
  const svc = new OutreachService({ store, chatwoot: fakeChatwoot(), templates: fakeTemplates(true), memories: { async merge() {} }, inboxId: 7, miaAgentId: 53, mxPrefix: "+52" });
  const c = store.create({ name: "x", perHour: 10, items: parsePhoneList("5512345678\n5598765432").items });
  store.setStatus(c.id, "paused");
  await svc.tick(AT_930);
  assert.equal(store.summary(store.get(c.id)).pending, 2);
  store.setStatus(c.id, "active");
  await svc.tick(AT_930);
  const s = store.summary(store.get(c.id));
  assert.equal(s.failed, 1);
  assert.equal(s.pending, 1, "el resto no se toca");
  assert.match(store.get(c.id).items[0].error, /template_not_synced/);
  assert.equal(store.get(c.id).status, "paused");
  assert.match(store.get(c.id).last_error, /Se pausó solo/);
  store.setStatus(c.id, "cancelled");
  assert.throws(() => store.setStatus(c.id, "active"), /cancelad/);
});

test("el resumen cuenta quién respondió (mensaje del cliente después del envío)", () => {
  const store = new OutreachStore(tmp());
  const c = store.create({ name: "x", perHour: 10, items: parsePhoneList("5512345678\n5598765432").items });
  store.updateItem(c.id, 0, { status: "sent", conversation_id: 9101, at: "2026-12-17T15:30:00Z" });
  store.updateItem(c.id, 1, { status: "sent", conversation_id: 9102, at: "2026-12-17T15:31:00Z" });
  const events = { get: id => id === 9101 ? [{ timestamp: "2026-12-17T16:00:00Z", type: "ai_reply_sent", details: { customer_text: "Hola, sí me interesa" } }] : [] };
  const s = store.summary(store.get(c.id), { inspectorEvents: events });
  assert.equal(s.sent, 2);
  assert.equal(s.replied, 1);
});

test("cada número dice si respondió, cuándo y qué escribió primero (18-dic)", () => {
  const store = new OutreachStore(tmp());
  const c = store.create({ name: "x", perHour: 10, items: parsePhoneList("5512345678\n5598765432\n5511112222").items });
  store.updateItem(c.id, 0, { status: "sent", conversation_id: 9101, at: "2026-12-17T15:30:00Z" });
  store.updateItem(c.id, 1, { status: "sent", conversation_id: 9102, at: "2026-12-17T15:31:00Z" });
  const events = { get: id => id === 9101 ? [
    { timestamp: "2026-12-17T16:05:00Z", type: "ai_reply_sent", details: { customer_text: "Cuánto cuesta", customer_at: "2026-12-17T16:04:00Z" } },
    { timestamp: "2026-12-17T16:00:00Z", type: "ai_reply_sent", details: { customer_text: "Hola, sí me interesa", customer_at: "2026-12-17T15:59:00Z" } },
  ] : id === 9102 ? [{ timestamp: "2026-12-17T15:00:00Z", type: "ai_reply_sent", details: { customer_text: "antes del envío", customer_at: "2026-12-17T15:00:00Z" } }] : [] };
  const r = store.replies(store.get(c.id), { inspectorEvents: events });
  assert.deepEqual(r[0], { replied: true, replied_at: "2026-12-17T15:59:00.000Z", reply_text: "Hola, sí me interesa" });
  assert.equal(r[1].replied, false);
  assert.equal(r[2].replied, false);
  assert.equal(store.summary(store.get(c.id), { inspectorEvents: events }).replied, 1);
});

test("la plantilla es nuevaconversacion con su SID y texto aprobados", () => {
  assert.equal(OUTREACH_TEMPLATE.name, "nuevaconversacion");
  assert.equal(OUTREACH_TEMPLATE.sid, "HX742e5d87d971e422c7ccbd2cbba20423");
  assert.equal(OUTREACH_TEMPLATE.text, "Hola, te contactamos de Afiliaciones Martcom para darte información sobre el servicio del IMSS.");
});

test("Admin tiene la pestaña Envíos y las rutas son solo de admin", () => {
  const ui = fs.readFileSync(new URL("../src/operations/ui/app.client.js", import.meta.url), "utf8");
  const router = fs.readFileSync(new URL("../src/operations/operations-router.js", import.meta.url), "utf8");
  assert.match(ui, /\["outreach", "Envíos"\]/);
  assert.match(ui, /if \(state\.adminTab === "outreach"\) return renderOutreach\(body\);/);
  for (const r of [/router\.get\("\/operations\/api\/admin\/outreach", admin,/, /router\.post\("\/operations\/api\/admin\/outreach", admin,/, /router\.post\("\/operations\/api\/admin\/outreach\/:id\/:action", admin,/]) assert.match(router, r);
});
