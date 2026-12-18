// 7-dic: "Clientes" — seguimiento de clientes completados (antes Atención a Clientes; ahora lo lleva Captura).
// Cada cliente completado tiene una fecha de pago mensual (el día del mes en que Cobranza validó su primer pago;
// Captura la puede cambiar), un responsable (quien hizo su captura), el historial de pagos del mes y los
// recordatorios que se le han mandado. Las fechas se cuentan en la hora del centro de México.

export const BILLING_TZ = "America/Mexico_City";
export const DUE_SOON_DAYS = 3;
const PLAN_PRICES = { plan_1: 1100, plan_2: 1500 };

const pad = n => String(n).padStart(2, "0");

// "YYYY-MM-DD" de un instante en la hora del centro de México.
export function localDate(value = new Date(), timeZone = BILLING_TZ) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month 1-12

// Fecha con el día de pago en el mes de `ymd` + n meses; si el mes es más corto, el último día (31 → 28/30).
export function monthWithDay(ymd, n, day) {
  const [y, m] = String(ymd).split("-").map(Number);
  const index = (y * 12 + (m - 1)) + n;
  const year = Math.floor(index / 12), month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(Number(day), daysInMonth(year, month)))}`;
}

export function daysBetween(fromYmd, toYmd) {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 864e5);
}

export const planPrice = sale => Number(sale?.sale?.precio) || PLAN_PRICES[sale?.sale?.plan] || null;

// Datos de cobro de un expediente completado (los guardados o, si es de antes del 7-dic, calculados).
// Para los completados de antes (sin datos guardados) se supone que van al corriente: la próxima fecha es la
// siguiente ocurrencia de su día de pago a partir de hoy (Captura la ajusta si debe algo).
export function currentBilling(sale, now = new Date()) {
  if (sale?.billing?.next_due) return sale.billing;
  const base = initialBilling(sale);
  const today = localDate(now);
  let n = 1, next = base.next_due;
  while (next < today && n < 600) next = monthWithDay(base.first_payment_date, ++n, base.due_day);
  return { ...base, next_due: next, legacy: true };
}

export function initialBilling(sale) {
  const first = localDate(sale?.payment?.validated_at || sale?.completed_at || sale?.updated_at || new Date());
  const day = Number(first.slice(8, 10));
  const who = sale?.capture?.assigned_to ? { username: sale.capture.assigned_to, name: sale.capture.assigned_name || sale.capture.assigned_to } : null;
  return { due_day: day, first_payment_date: first, next_due: monthWithDay(first, 1, day), assignee: who, payments: [], reminders: [] };
}

// Estado para la lista: al corriente, por vencer (≤3 días) o vencido.
export function billingView(sale, now = new Date()) {
  const billing = currentBilling(sale, now);
  const today = localDate(now);
  const days = daysBetween(today, billing.next_due);
  const status = days < 0 ? "overdue" : days <= DUE_SOON_DAYS ? "due_soon" : "ok";
  const last = (billing.reminders || []).at(-1) || null;
  return { ...billing, amount: planPrice(sale), days_to_due: days, status, last_reminder: last };
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const longDate = ymd => { const [y, m, d] = String(ymd).split("-").map(Number); return `${d} de ${MONTHS[m - 1]}`; };
const money = n => `$${Number(n).toLocaleString("en-US")} MXN`;

// Texto del recordatorio cuando la ventana de 24 h está abierta (fuera de ella va una plantilla aprobada).
export function reminderText(sale, now = new Date()) {
  const view = billingView(sale, now);
  const name = String(sale?.customer?.nombre || "").trim().split(/\s+/)[0] || "";
  const hello = name ? `Hola, ${name}.` : "Hola.";
  const amount = view.amount ? ` de ${money(view.amount)}` : "";
  if (view.status === "overdue") return `${hello} Te recuerdo que tu pago mensual${amount} venció el ${longDate(view.next_due)}. Para mantener tu servicio activo, por favor realízalo y envíame tu comprobante por aquí. Si ya lo hiciste, compárteme el comprobante y lo registro.`;
  return `${hello} Te recuerdo que tu pago mensual${amount} es el ${longDate(view.next_due)}. Cuando lo realices, envíame tu comprobante por aquí y lo registro.`;
}

// Plantillas aprobadas para recordar el pago fuera de la ventana de 24 h.
export const REMINDER_TEMPLATES = Object.freeze({
  cobrodia1: "Recordatorio: tu pago pronto vence (menciona \"Evita recargos\"; úsala solo si aplica)",
  seguimientocobro1: "Seguimiento: no ha respondido y es importante registrar su pago",
});
