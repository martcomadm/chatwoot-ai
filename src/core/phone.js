// Teléfono para que el asesor pueda llamar. Se escribe con lada para copiarlo y marcar directo.
export function formatPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.length === 10) return `+52${digits}`;
  // WhatsApp guarda los celulares de México como 521…; para llamar ya no se usa ese 1.
  if (digits.length === 13 && digits.startsWith("521")) return `+52${digits.slice(3)}`;
  return `+${digits}`;
}

export function contactPhone(conversation) {
  const contact = conversation?.meta?.sender || {};
  const whatsapp = String(contact.identifier || "").match(/^(\d{10,15})(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/)?.[1];
  return formatPhone(contact.phone_number) || formatPhone(whatsapp);
}

// Número de 10 dígitos que el cliente escribió en el chat ("márquenme al 55 1234 5678"). Un NSS tiene 11.
export function phoneInText(text) {
  const match = String(text ?? "").match(/(?<!\d)(?:\+?52[\s.-]?(?:1[\s.-]?)?)?\(?(?:\d[\s.()-]{0,2}){9}\d(?!\d|[\s.-]\d\b)/);
  return match ? formatPhone(match[0]) : null;
}
