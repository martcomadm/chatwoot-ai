import test from "node:test";
import assert from "node:assert/strict";
import { teamNoteContent, toConversationItems } from "../src/operations/conversation-items.js";
import { canLeaveNote } from "../src/operations/access/areas.js";

// 30-nov: botón "Dejar nota interna" en el expediente (todas las áreas), Atención a Clientes y Chats de Mia.
// La nota se guarda en Chatwoot como nota interna desde la cuenta de Mia, con el nombre de quien la escribió.
test("la nota lleva el nombre de quien la escribe y en Operaciones se muestra con su autor", () => {
  const content = teamNoteContent({ name: "Brenda Prueba", username: "brenda" }, "  Cliente pide llamada el lunes a las 10  ");
  assert.equal(content, "📝 Nota de Brenda Prueba (desde Operaciones):\nCliente pide llamada el lunes a las 10");
  const items = toConversationItems([
    { id: 1, message_type: 0, content: "hola", created_at: 1 },
    { id: 2, message_type: 1, private: true, content, created_at: 2, sender: { id: 53, type: "user" } },
  ], { agentId: 53, includeNotes: true });
  assert.equal(items[1].who, "nota");
  assert.equal(items[1].name, "Brenda Prueba");
  assert.equal(items[1].text, "Cliente pide llamada el lunes a las 10");
});

test("todas las áreas pueden dejar nota; Observador no", () => {
  for (const a of ["captura", "validacion", "vigencia", "cobranza", "atencion", "supervision", "admin", "chats_mia", "calidad"]) assert.equal(canLeaveNote({ areas: [a] }), true, a);
  assert.equal(canLeaveNote({ areas: ["observador"] }), false);
  assert.equal(canLeaveNote({ areas: [] }), false);
});
