import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { InspectorEventStore } from "../src/inspector/event-store.js";
import { MemoryStore } from "../src/memory/memory-store.js";
import { MiaConsole } from "../src/inspector/mia-console.js";
import { localClock } from "../src/core/business-hours.js";

// 15-dic: el Inspector tardaba ~13 s en "Hoy" con 8 mil chats (un Intl.DateTimeFormat por evento). Datos ficticios.
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "insp-perf-"));

test("el índice que se actualiza con cada evento es igual al que se rehace desde cero (también al recortar)", async () => {
  const store = new InspectorEventStore(path.join(tmp(), "e.json"), 5, { persistDelayMs: 10_000 });
  for (let i = 0; i < 3; i++) await store.record(100 + i, "customer_message", { text: "hola" });
  store.index();
  for (let k = 0; k < 40; k++) await store.record(k === 20 ? 50 : 100 + (k % 4), k % 2 ? "ai_reply_sent" : "customer_message", { n: k });
  const incremental = store.index();
  const plain = x => JSON.stringify({ all: x.all, by: [...x.byConversation.entries()] });
  store.touch();
  assert.equal(plain(incremental), plain(store.index()));
  assert.equal(store.get(101).length, 5);
  store.flushSync();
});

test("guardar memorias juntas no pierde ninguna: al terminar cada set, el archivo ya la tiene", async () => {
  const file = path.join(tmp(), "m.json");
  const store = new MemoryStore(file);
  const v0 = store.version;
  await Promise.all(Array.from({ length: 25 }, (_, i) => store.merge(200 + i, { nombre: `Prueba ${i}` })));
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  for (let i = 0; i < 25; i++) assert.equal(saved[200 + i]?.nombre, `Prueba ${i}`);
  await store.set(300, { nombre: "Última" });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8"))[300].nombre, "Última");
  assert.ok(store.version > v0);
});

test("el día local en caché por hora es igual al cálculo directo (incluye horario de verano y media hora)", () => {
  for (const tz of ["America/Mexico_City", "America/New_York", "Asia/Kolkata", "America/St_Johns"]) {
    const mia = new MiaConsole({ config: { ai: { timezone: tz }, inspector: {} }, memories: { list: () => [] }, inspectorEvents: { index: () => ({ all: [], byConversation: new Map() }) } });
    for (let t = Date.UTC(2026, 2, 1); t < Date.UTC(2026, 11, 1); t += 37 * 60000 + 13000) assert.equal(mia.dayKey(new Date(t).toISOString()), localClock(new Date(t), tz).date, `${tz} ${new Date(t).toISOString()}`);
  }
});

test("'Hoy' no crea un formateador de fecha por evento", () => {
  const byConversation = new Map(); const all = [];
  const now = Date.now();
  for (let i = 0; i < 400; i++) {
    const list = Array.from({ length: 25 }, (_, k) => ({ conversationId: 1000 + i, id: `${i}-${k}`, timestamp: new Date(now - (400 - i) * 3600e3 + k * 60e3).toISOString(), type: k % 2 ? "ai_reply_sent" : "customer_message", details: { reply: "r" + (k % 3) } }));
    byConversation.set(1000 + i, list); all.push(...list);
  }
  all.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1));
  const mia = new MiaConsole({ config: { ai: {}, inspector: {} }, memories: { list: () => [], version: 1 }, inspectorEvents: { version: 1, index: () => ({ all, byConversation }) } });
  const Real = Intl.DateTimeFormat; let created = 0;
  Intl.DateTimeFormat = function (...a) { created++; return new Real(...a); };
  try { mia.live(new Date(now)); } finally { Intl.DateTimeFormat = Real; }
  assert.ok(created < 1000, `se crearon ${created} formateadores para 10 mil eventos`);
});
