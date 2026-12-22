"use strict";

// ═══════════════════════════════════════════════════════════════════════
// MARTCOM Operations — interfaz por áreas
// Captura · Validación · Vigencia · Cobranza trabajan su propia cola.
// Supervisión ve el flujo completo; Admin gestiona usuarios y configuración.
// ═══════════════════════════════════════════════════════════════════════

const QUEUE_AREA = { capture: "captura", validation: "validacion", validity: "vigencia", payment: "cobranza" };
const QUEUE_LABEL_TEXT = { capture: "Captura", validation: "Validación", validity: "Vigencia", payment: "Cobranza" };
const AREA_QUEUE = { captura: "capture", validacion: "validation", vigencia: "validity", cobranza: "payment" };
const WORK_AREAS = ["captura", "validacion", "vigencia", "cobranza"];
const AREA_LABELS = { captura: "Captura", validacion: "Validación", vigencia: "Vigencia", cobranza: "Cobranza", atencion: "Atención a Clientes", calidad: "Calidad de Mia", chats_mia: "Chats de Mia", observador: "Observador", supervision: "Supervisión", admin: "Admin" };
const STAGES = [["capture", "Captura"], ["validation", "Validación"], ["validity", "Vigencia"], ["payment", "Cobranza"], ["completed", "Completado"]];

const AREA_INTRO = {
  respuestas: "Enséñale a Mia sin esperar un despliegue: lo que guardes aquí lo usa desde el siguiente mensaje. Si pones frases del cliente, cuando un mensaje las contenga Mia contesta con tu texto exacto.",
  chats: "Todas las conversaciones que atiende Mia. Si ves un chat que se está perdiendo, intervén: el chat pasa a ti en Chatwoot y Mia deja de contestar hasta que lo regreses.",
  atencion: "Casos que el equipo envía con el botón \"Enviar a Atención a Clientes\". Se asignan por turnos.",
  clientes: "Clientes con su trámite completado: su fecha de pago mensual, recordatorios y el registro del pago de cada mes. Cada cliente lo sigue quien hizo su captura.",
  observador: "Sigue en qué etapa va cada venta, de Captura a Cobranza. Solo lectura: puedes ver los expedientes, pero no modificarlos.",
  captura: "Expedientes autorizados por el cliente, listos para dar de alta.",
  validacion: "Altas capturadas que esperan revisión de datos y documentos.",
  vigencia: "Expedientes validados que esperan confirmación de vigencia del IMSS.",
  cobranza: "Expedientes vigentes: solicitar pago, registrar comprobantes y validarlos.",
  supervision: "Todo el flujo, atrasos y desempeño del equipo.",
  admin: "Usuarios, bitácora, configuración y herramientas de laboratorio.",
};

const STATUS_LABELS = {
  authorized: "Autorizado", waiting_capture: "Por capturar", capture_in_progress: "En captura", alta_processed: "Alta procesada",
  waiting_validation: "Por validar", validation_in_progress: "En validación", validation_approved: "Validación aprobada", validation_rejected: "Rechazado en validación",
  waiting_validity: "Esperando vigencia", validity_confirmed: "Vigencia confirmada", payment_requested: "Pago solicitado", payment_received: "Comprobante recibido",
  payment_validated: "Pago validado", completed: "Completado", alta_issue: "Incidencia de alta", validity_issue: "Incidencia de vigencia",
  payment_issue: "Incidencia de pago", cancelled: "Cancelado", dropped_nonpayment: "Baja por falta de pago",
};

const EVENT_LABELS = {
  "sale.created": "Expediente abierto",
  "documents.synced": "Documentos sincronizados",
  "capture.nss.registered": "NSS registrado",
  "capture.curp.registered": "CURP registrada",
  "capture.call_requested": "Llamada solicitada al cliente",
  "service.sent": "Enviado a Atención a Clientes",
  "service.returned": "Regresado por Atención a Clientes",
  "supervision.plan_changed": "Plan cambiado",
  "customer.name_corrected": "Nombre corregido",
  "capture.started": "Captura iniciada",
  "capture.scheduled": "Alta agendada para otro día",
  "capture.schedule_resumed": "Se quitó la fecha agendada",
  "capture.completed": "Alta capturada",
  "validation.check.updated": "Revisión de validación actualizada",
  "validation.approved": "Validación aprobada",
  "validation.correction.requested": "Corrección solicitada",
  "validation.rejected": "Validación rechazada",
  "validation.reopened": "Validación reabierta",
  "validity.confirmed": "Vigencia confirmada",
  "validity.issue": "Incidencia de vigencia",
  "validity.reopened": "Vigencia reabierta",
  "validity.document.delivery_started": "Enviando vigencia al cliente",
  "validity.document.delivered": "Vigencia entregada al cliente",
  "validity.document.delivery_failed": "No se pudo entregar la vigencia",
  "payment.requested": "Pago solicitado",
  "payment.accounts_image.delivery_started": "Enviando cuentas al cliente",
  "payment.accounts_image.delivered": "Cuentas entregadas al cliente",
  "payment.accounts_image.delivery_failed": "No se pudieron entregar las cuentas",
  "payment.received": "Comprobante registrado",
  "payment.issue": "Incidencia de pago",
  "payment.reopened": "Pago reabierto",
  "payment.validated": "Pago validado",
  "supervision.returned": "Regresado por Supervisión",
  "supervision.cancelled": "Cancelado por Supervisión",
  "supervision.dropped_nonpayment": "Baja por falta de pago",
  "supervision.debt_settled": "Reactivado: cubrió su adeudo",
  "debt.customer_contacted": "El cliente dado de baja volvió a escribir",
  "debt.proof_received": "El cliente dado de baja envió un comprobante",
  "assignment.changed": "Responsable cambiado",
  "lab.reset": "Conversación LAB reiniciada",
  "auth.login": "Inicio de sesión",
  "auth.login_failed": "Intento fallido de inicio de sesión",
  "user.bootstrap": "Primer administrador creado",
  "user.created": "Usuario creado",
  "user.updated": "Usuario actualizado",
  "user.password_reset": "Contraseña restablecida",
  "user.password_changed": "Contraseña cambiada",
  "settings.updated": "Configuración actualizada",
  "settings.accounts_image_updated": "Imagen de cuentas actualizada",
  "settings.accounts_image_removed": "Imagen de cuentas eliminada",
  "lab.conversation_reset": "Conversación de prueba reiniciada",
  "mia.paused": "Mia pausada",
  "mia.resumed": "Mia reanudada",
};

const state = {
  me: null,
  view: null,
  sales: [],
  saleId: null,
  sale: null,
  saleLinks: {},
  filter: { assignee: "all", docs: "all", search: "", queue: "active", cobranza: "queue" },
  overview: null,
  range: defaultRange(),
  adminTab: "users",
  admin: { users: [], audit: [], settings: null, auditFilter: { from: "", to: "", actor: "", sale_id: "" } },
  events: null,
};

const app = document.getElementById("app");

// En pantallas angostas las tablas anchas se muestran como tarjetas: cada celda
// necesita el nombre de su columna (data-label), que se copia del encabezado.
function labelTables(root) {
  for (const table of root.querySelectorAll("table.table:not([data-labeled])")) {
    const heads = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
    if (heads.length >= 5) table.classList.add("stack");
    for (const row of table.querySelectorAll("tbody tr")) {
      [...row.children].forEach((cell, i) => { if (heads[i]) cell.setAttribute("data-label", heads[i]); });
    }
    table.setAttribute("data-labeled", "");
  }
}
new MutationObserver(() => labelTables(app)).observe(app, { childList: true, subtree: true });
const dialogEl = document.getElementById("dialog");
const toastEl = document.getElementById("toast");

// ── Utilidades ─────────────────────────────────────────────────────────
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function areaVar(area) { return `var(--area-${area || "admin"})`; }
function money(value) {
  return value == null ? "—" : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 }).format(value);
}
function dateOnly(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short" });
}

function dateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function duration(hours) {
  const minutes = Math.max(0, Math.round(Number(hours || 0) * 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  if (h < 48) { const m = minutes % 60; return m ? `${h} h ${m} min` : `${h} h`; }
  const d = Math.floor(h / 24);
  const rest = h % 24;
  return rest ? `${d} d ${rest} h` : `${d} d`;
}
function plural(count, one, many) { return `${count} ${count === 1 ? one : many}`; }
function planLabel(plan) { return plan === "plan_2" ? "Plan 2" : plan === "plan_1" ? "Plan 1" : "Sin plan"; }
function statusLabel(status) { return STATUS_LABELS[status] || String(status || "").replaceAll("_", " "); }
function todayISO(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return date.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
}
function defaultRange() { return { from: todayISO(-6), to: todayISO(0) }; }
// Supervisión ve y trabaja todas las áreas operativas y Atención a Clientes (27-oct); Admin, todo.
function hasArea(area) { const areas = state.me?.user?.areas || []; return areas.includes("admin") || areas.includes(area) || (areas.includes("supervision") && ["captura", "validacion", "vigencia", "cobranza", "clientes", "atencion"].includes(area)); }
function actorName(actor) {
  if (!actor) return "Sistema";
  return actor.name || actor.username;
}
function debounce(fn, ms) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; }

function toast(message, kind = "") {
  const item = document.createElement("div");
  item.className = `toast ${kind}`;
  item.textContent = message;
  toastEl.appendChild(item);
  setTimeout(() => item.remove(), kind === "bad" ? 6000 : 3200);
}

// Aviso de una notificación (10-nov: "se desaparece muy rápido"): dura 30 s (los urgentes, 60 s), se pausa con el
// mouse encima, se abre al tocarlo y se cierra con ✕. Todo queda además en la pestaña Notificaciones.
function notifyToast(n, urgent) {
  const item = document.createElement("div");
  item.className = `toast note ${urgent ? "bad" : ""}`;
  item.setAttribute("role", "status");
  const open = document.createElement("button");
  open.type = "button"; open.className = "toast-open";
  const title = document.createElement("strong"); title.textContent = n.title || "Aviso";
  open.appendChild(title);
  if (n.body) { const body = document.createElement("span"); body.textContent = n.body; open.appendChild(body); }
  const close = document.createElement("button");
  close.type = "button"; close.className = "toast-close"; close.setAttribute("aria-label", "Cerrar aviso"); close.textContent = "✕";
  item.append(open, close);
  while (toastEl.querySelectorAll(".toast.note").length >= 4) toastEl.querySelector(".toast.note").remove();
  toastEl.appendChild(item);
  let timer = null;
  const arm = () => { timer = setTimeout(() => item.remove(), urgent ? 60000 : 30000); };
  item.addEventListener("mouseenter", () => clearTimeout(timer));
  item.addEventListener("mouseleave", arm);
  close.addEventListener("click", () => item.remove());
  open.addEventListener("click", () => { item.remove(); openNotification(n); });
  arm();
}

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-ops-request": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (response.status === 401 && path !== "/operations/api/auth/login" && path !== "/operations/api/me/password") {
    state.me = null;
    stopEvents();
    renderLogin("Tu sesión terminó. Vuelve a iniciar sesión.");
    throw new Error("Sesión terminada");
  }
  if (!response.ok) throw new Error(payload.error || `Error ${response.status}`);
  return payload;
}

async function run(task, success) {
  try {
    const result = await task();
    if (success) toast(success);
    return result;
  } catch (error) {
    if (error.message !== "Sesión terminada") toast(error.message || String(error), "bad");
    return null;
  }
}

function readFileBase64(accept, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return resolve(null);
      if (file.size > maxBytes) return reject(new Error("El archivo no puede exceder 10 MB"));
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, type: file.type, base64: String(reader.result || "").split(",")[1] || "" });
      reader.onerror = () => reject(new Error("No se pudo leer el archivo"));
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

// Diálogo genérico: fields = [{name,label,type,required,options,value,placeholder,help}]
function ask({ title, text = "", fields = [], confirm = "Confirmar", danger = false, area = null }) {
  return new Promise(resolve => {
    const fieldHtml = fields.map(field => {
      const id = `f-${field.name}`;
      const required = field.required ? "required" : "";
      let control;
      if (field.type === "textarea") control = `<textarea class="textarea" id="${id}" name="${field.name}" ${required} placeholder="${esc(field.placeholder || "")}">${esc(field.value || "")}</textarea>`;
      else if (field.type === "select") control = `<select class="select" id="${id}" name="${field.name}" ${required}>${field.options.map(([value, label]) => `<option value="${esc(value)}" ${String(value) === String(field.value ?? "") ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
      else if (field.type === "checkboxes") control = `<div class="chips">${field.options.map(([value, label]) => `<label class="check"><input type="checkbox" name="${field.name}" value="${esc(value)}" ${(field.value || []).includes(value) ? "checked" : ""}> ${esc(label)}</label>`).join("")}</div>`;
      else control = `<input class="input ${field.mono ? "mono" : ""}" id="${id}" name="${field.name}" type="${field.type || "text"}" ${required} value="${esc(field.value || "")}" placeholder="${esc(field.placeholder || "")}" ${field.pattern ? `pattern="${field.pattern}"` : ""} ${field.minlength ? `minlength="${field.minlength}"` : ""} autocomplete="${field.autocomplete || "off"}">`;
      return `<label class="field" ${field.type === "checkboxes" ? "" : `for="${id}"`}><span>${esc(field.label)}</span>${control}${field.help ? `<small class="muted">${esc(field.help)}</small>` : ""}</label>`;
    }).join("");
    dialogEl.innerHTML = `<form method="dialog" style="${area ? `--area:${areaVar(area)}` : ""}">
      <h2>${esc(title)}</h2>
      ${text ? `<p>${text}</p>` : ""}
      ${fieldHtml}
      <div class="dialog-actions">
        <button class="btn quiet" value="cancel" formnovalidate>Cancelar</button>
        <button class="btn ${danger ? "danger" : "primary"}" value="ok">${esc(confirm)}</button>
      </div>
    </form>`;
    const form = dialogEl.querySelector("form");
    const close = value => { dialogEl.close(); resolve(value); };
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (event.submitter?.value === "cancel") return close(null);
      if (!form.reportValidity()) return;
      const data = {};
      for (const field of fields) {
        if (field.type === "checkboxes") data[field.name] = [...form.querySelectorAll(`input[name="${field.name}"]:checked`)].map(input => input.value);
        else data[field.name] = form.elements[field.name].value.trim();
      }
      close(data);
    });
    dialogEl.addEventListener("cancel", () => resolve(null), { once: true });
    dialogEl.showModal();
    form.querySelector("input, textarea, select")?.focus();
  });
}

// ── Acceso ─────────────────────────────────────────────────────────────
function gateMark() {
  return `<div class="gate-mark" aria-hidden="true">${["captura", "validacion", "vigencia", "cobranza"].map(area => `<i style="background:${areaVar(area)}"></i>`).join("")}</div>`;
}

function renderLogin(message = "") {
  closePanel(false);
  app.innerHTML = `<main class="gate">
    <div class="gate-card">
      ${gateMark()}
      <h1>MARTCOM Operations</h1>
      <p>Inicia sesión con tu usuario para ver tu área de trabajo.</p>
      <form id="login-form">
        ${message ? `<div class="form-error">${esc(message)}</div>` : ""}
        <label class="field"><span>Usuario</span><input class="input" name="username" autocomplete="username" required autofocus></label>
        <label class="field"><span>Contraseña</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary">Iniciar sesión</button>
      </form>
    </div>
  </main>`;
  document.getElementById("login-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await api("/operations/api/auth/login", { method: "POST", body: { username: form.username.value, password: form.password.value } });
      await start();
    } catch (error) {
      renderLogin(error.message);
    }
  });
}

function renderSetup(available) {
  app.innerHTML = `<main class="gate">
    <div class="gate-card">
      ${gateMark()}
      <h1>Crea el primer administrador</h1>
      <p>Operations todavía no tiene usuarios. ${available ? "Usa el token de Operations del servidor para crear tu cuenta de administrador." : "Configura OPERATIONS_TOKEN en el servidor y recarga esta página."}</p>
      ${available ? `<form id="setup-form">
        <label class="field"><span>Token de Operations</span><input class="input" name="token" type="password" required autocomplete="off"></label>
        <label class="field"><span>Tu nombre</span><input class="input" name="name" required autocomplete="name"></label>
        <label class="field"><span>Usuario</span><input class="input" name="username" required autocomplete="username" placeholder="ej. axel.martinez"></label>
        <label class="field"><span>Contraseña</span><input class="input" name="password" type="password" minlength="10" required autocomplete="new-password"><small class="muted">Mínimo 10 caracteres.</small></label>
        <button class="btn primary">Crear administrador</button>
      </form>` : ""}
    </div>
  </main>`;
  document.getElementById("setup-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    try {
      await api("/operations/api/auth/bootstrap", { method: "POST", body: { token: form.token.value, name: form.name.value, username: form.username.value, password: form.password.value } });
      await start();
    } catch (error) {
      const err = document.createElement("div");
      err.className = "form-error";
      err.textContent = error.message;
      form.prepend(err);
    }
  });
}

async function logout() {
  stopEvents();
  try { await api("/operations/api/auth/logout", { method: "POST" }); } catch {}
  state.me = null;
  renderLogin();
}

async function changePassword() {
  const data = await ask({
    title: "Cambiar mi contraseña",
    fields: [
      { name: "current", label: "Contraseña actual", type: "password", required: true, autocomplete: "current-password" },
      { name: "next", label: "Nueva contraseña", type: "password", required: true, minlength: 10, autocomplete: "new-password", help: "Mínimo 10 caracteres." },
    ],
    confirm: "Cambiar contraseña",
  });
  if (!data) return;
  await run(() => api("/operations/api/me/password", { method: "POST", body: data }), "Contraseña cambiada");
}

// ── Arranque y navegación ──────────────────────────────────────────────
async function boot() {
  try {
    const status = await api("/operations/api/auth/status");
    if (status.needs_setup) return renderSetup(status.setup_available);
    if (!status.user) return renderLogin();
    await start();
  } catch (error) {
    app.innerHTML = `<main class="gate"><div class="gate-card"><h1>No se pudo abrir Operations</h1><p>${esc(error.message)}</p><button class="btn" onclick="location.reload()">Reintentar</button></div></main>`;
  }
}

async function start() {
  state.me = await api("/operations/api/me");
  const params = new URLSearchParams(location.search);
  const pathSale = location.pathname.match(/^\/operations\/sales\/([^/]+)/);
  const available = [...state.me.areas.map(area => area.key), "notificaciones"];
  state.unreadNotifications = state.me.unread_notifications || 0;
  const requested = params.get("area");
  state.view = available.includes(requested) ? requested : (available.find(area => WORK_AREAS.includes(area)) || available[0]);
  state.saleId = pathSale ? decodeURIComponent(pathSale[1]) : params.get("sale");
  if (params.get("tab")) state.answersTab = params.get("tab");
  await loadSales();
  await initNotifications();
  renderShell();
  await renderView();
  if (state.saleId) await openSale(state.saleId, { push: false });
  if (params.get("case")) await openCase(params.get("case"));
  if (params.get("chat") && state.view === "chats") await openMiaChat(params.get("chat"));
  startEvents();
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.view) params.set("area", state.view);
  if (state.saleId) params.set("sale", state.saleId);
  history.replaceState(null, "", `/operations?${params.toString()}`);
}

async function go(view) {
  if (view === state.view) return;
  state.view = view;
  state.filter = { assignee: "all", docs: "all", search: "", queue: "active", clientAssignee: "me", clientStatus: "all" };
  closePanel(false);
  closeCasePanel();
  syncUrl();
  renderShell();
  await renderView();
}

async function loadSales() {
  const result = await api("/operations/api/sales");
  state.sales = result.items || [];
}

function salesForArea(area, { section = "queue" } = {}) {
  // Cobranza: además de su cola, ve completados (para dar de baja a quien deja de pagar) y las bajas.
  if (area === "cobranza" && ["completed", "dropped", "cancelled"].includes(section)) return state.sales.filter(sale => sale.queue === section);
  const queue = AREA_QUEUE[area];
  return state.sales.filter(sale => sale.queue === queue);
}

function renderShell() {
  const me = state.me;
  const nav = me.areas.map(area => {
    let count = "";
    if (WORK_AREAS.includes(area.key)) {
      const items = salesForArea(area.key);
      const late = items.filter(sale => sale.urgency === "overdue" || sale.urgency === "issue").length;
      count = late ? `<span class="nav-count alert" title="${late} atrasados o con incidencia">${items.length}</span>` : `<span class="nav-count">${items.length}</span>`;
    }
    if (area.key === "clientes") {
      const mine = clientSales().filter(sale => me.can?.supervise || sale.billing?.assignee?.username === me.user.username);
      const due = mine.filter(sale => ["overdue", "due_soon"].includes(sale.billing?.status)).length;
      count = due ? `<span class="nav-count alert" title="${due} con pago vencido o por vencer">${due}</span>` : "";
    }
    if (area.key === "atencion") {
      const late = (state.cases || []).filter(caseUnattended).length;
      count = late ? `<span class="nav-count alert" title="${late} sin atender (+10 min)">${late}</span>` : "";
    }
    const sep = area.key === "supervision" && me.areas.some(item => WORK_AREAS.includes(item.key)) ? `<div class="nav-sep" role="presentation"></div>` : "";
    return `${sep}<button class="nav-item" style="--area:${areaVar(area.key)}" data-go="${area.key}" ${state.view === area.key ? 'aria-current="page"' : ""}><span>${esc(area.label)}</span>${count}</button>`;
  }).join("");
  app.innerHTML = `<div class="shell">
    <nav class="rail" aria-label="Áreas">
      <div class="brand"><strong>MARTCOM</strong><span>Operations NEXT</span></div>
      <div class="nav">${nav}<div class="nav-sep" role="presentation"></div><button class="nav-item" data-go="notificaciones" ${state.view === "notificaciones" ? 'aria-current="page"' : ""}><span>🔔 Notificaciones</span>${state.unreadNotifications ? `<span class="nav-count alert" title="${state.unreadNotifications} sin leer">${state.unreadNotifications}</span>` : ""}</button></div>
      <div class="rail-foot">
        ${miaStatusHtml()}
        <div id="notify-box">${notifyBoxHtml()}</div>
        <div class="who">${esc(me.user.name)}<small>${esc(me.user.username)}</small></div>
        <div class="row">
          ${me.user.via === "token" ? "" : `<button class="btn quiet small" data-act="password">Contraseña</button>`}
          <button class="btn quiet small" data-act="logout">Cerrar sesión</button>
        </div>
      </div>
    </nav>
    <main class="main" id="view"></main>
  </div>`;
}

function miaStatusHtml() {
  const mia = state.me.mia || {};
  const control = state.me.can.admin ? `<button class="btn small ${mia.paused ? "primary" : "danger"}" data-act="mia-toggle">${mia.paused ? "Reanudar a Mia" : "Pausar a Mia"}</button>` : "";
  return `<div class="mia-status ${mia.paused ? "paused" : ""}" id="mia-status">
    <span><span class="mia-dot"></span>${mia.paused ? "Mia en pausa" : "Mia respondiendo"}</span>
    ${mia.paused && mia.reason ? `<small>${esc(mia.reason)}</small>` : ""}
    ${control}
  </div>`;
}

async function toggleMia() {
  const paused = !state.me.mia?.paused;
  const data = await ask(paused
    ? { title: "Pausar a Mia", text: "Mia dejará de responder a todos los clientes hasta que la reanudes. Los mensajes que lleguen mientras tanto debe atenderlos una persona; Mia no los contestará después.", fields: [{ name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. respuestas incorrectas sobre precios, revisión del equipo" }], confirm: "Pausar a Mia", danger: true, area: "supervision" }
    : { title: "Reanudar a Mia", text: "Mia volverá a responder los mensajes nuevos de los clientes.", confirm: "Reanudar a Mia", area: "supervision" });
  if (!data) return;
  const done = await run(() => api("/operations/api/mia/pause", { method: "POST", body: { paused, reason: data.reason || "" } }), paused ? "Mia está en pausa" : "Mia volvió a responder");
  if (done) {
    state.me.mia = done.mia;
    const box = document.getElementById("mia-status");
    if (box) box.outerHTML = miaStatusHtml();
  }
}

function updateNavCounts() {
  for (const button of document.querySelectorAll(".nav-item[data-go]")) {
    const area = button.dataset.go;
    if (!WORK_AREAS.includes(area)) continue;
    const items = salesForArea(area);
    const late = items.filter(sale => sale.urgency === "overdue" || sale.urgency === "issue").length;
    const count = button.querySelector(".nav-count");
    if (!count) continue;
    count.textContent = items.length;
    count.classList.toggle("alert", late > 0);
    count.title = late ? `${late} atrasados o con incidencia` : "";
  }
}

async function renderView() {
  const view = document.getElementById("view");
  if (!view) return;
  if (WORK_AREAS.includes(state.view)) return renderWorkArea(view);
  if (state.view === "supervision") return renderSupervision(view);
  if (state.view === "observador") return renderObserver(view);
  if (state.view === "atencion") return renderCustomerService(view);
  if (state.view === "clientes") return renderClients(view);
  if (state.view === "chats") return renderMiaChats(view);
  if (state.view === "respuestas") return renderMiaAnswers(view);
  if (state.view === "notificaciones") return renderNotifications(view);
  if (state.view === "admin") return renderAdmin(view);
}

// ── Clientes (7-dic): cobro mensual de clientes completados, lo lleva Captura ──────────
const BILLING_STATUS = { overdue: "Vencido", due_soon: "Por vencer", ok: "Al corriente" };
function clientSales() { return (state.sales || []).filter(sale => sale.queue === "completed" && sale.billing); }
function billingChip(b) {
  if (!b) return "";
  const days = Number(b.days_to_due);
  const when = b.status === "overdue" ? `hace ${-days} ${-days === 1 ? "día" : "días"}` : days === 0 ? "hoy" : `en ${days} ${days === 1 ? "día" : "días"}`;
  const tone = b.status === "overdue" ? "bad" : b.status === "due_soon" ? "warn" : "ok";
  return `<span class="tag ${tone}">${esc(BILLING_STATUS[b.status] || "")} · ${esc(when)}</span>`;
}
function renderClients(view) {
  const f = state.filter;
  const me = state.me.user.username;
  const all = clientSales();
  const search = String(f.search || "").toLowerCase();
  const rank = { overdue: 0, due_soon: 1, ok: 2 };
  const sup = Boolean(state.me.can.supervise);
  // 7-dic: Supervisión y Admin entran viendo todos y pueden filtrar por responsable.
  if (sup && !state.clientFilterSet) { f.clientAssignee = "all"; state.clientFilterSet = true; }
  const items = all.filter(sale => {
    const who = sale.billing?.assignee?.username || null;
    if (f.clientAssignee === "me" && who !== me) return false;
    if (f.clientAssignee.startsWith("u:") && who !== f.clientAssignee.slice(2)) return false;
    if (f.clientAssignee === "none" && who) return false;
    if (f.clientStatus !== "all" && sale.billing?.status !== f.clientStatus) return false;
    if (search && ![sale.sale_id, sale.customer?.nombre, sale.customer?.telefono, sale.customer?.curp, sale.customer?.nss].some(v => String(v || "").toLowerCase().includes(search))) return false;
    return true;
  }).sort((a, b) => (rank[a.billing.status] ?? 3) - (rank[b.billing.status] ?? 3) || String(a.billing.next_due).localeCompare(String(b.billing.next_due)));
  const overdue = all.filter(s => s.billing.status === "overdue").length;
  const soon = all.filter(s => s.billing.status === "due_soon").length;
  const summary = [`${all.length} clientes`, overdue ? `${overdue} con pago vencido` : null, soon ? `${soon} por vencer` : null].filter(Boolean).join(", ");
  view.style.setProperty("--area", areaVar("clientes"));
  // Resumen por responsable (Supervisión/Admin): cuántos clientes lleva cada quien y cuántos están vencidos o por vencer.
  const byPerson = new Map();
  for (const sale of all) {
    const key = sale.billing?.assignee?.username || "";
    const row = byPerson.get(key) || { key, name: sale.billing?.assignee?.name || "Sin asignar", total: 0, overdue: 0, soon: 0, reminders: 0 };
    row.total++;
    if (sale.billing.status === "overdue") row.overdue++;
    if (sale.billing.status === "due_soon") row.soon++;
    row.reminders += (sale.billing.reminders || []).filter(r => Date.now() - Date.parse(r.at) < 7 * 864e5).length;
    byPerson.set(key, row);
  }
  const people = [...byPerson.values()].sort((a, b) => b.overdue - a.overdue || b.soon - a.soon || a.name.localeCompare(b.name));
  const personFilter = sup ? `<select class="input" data-client-person aria-label="Responsable" style="max-width:220px"><option value="all" ${f.clientAssignee === "all" ? "selected" : ""}>Todos los responsables</option><option value="none" ${f.clientAssignee === "none" ? "selected" : ""}>Sin asignar</option>${people.filter(p => p.key).map(p => `<option value="u:${esc(p.key)}" ${f.clientAssignee === `u:${p.key}` ? "selected" : ""}>${esc(p.name)} (${p.total})</option>`).join("")}</select>` : "";
  const summaryTable = sup && people.length ? `<div class="queue" role="table" aria-label="Clientes por responsable" style="margin-bottom:16px"><div class="queue-row queue-head" role="row"><span>Responsable</span><span>Clientes</span><span>Vencidos</span><span>Por vencer</span><span>Recordatorios (7 días)</span><span></span></div>${people.map(p => `<button class="queue-row" role="row" data-client-person-row="${esc(p.key ? `u:${p.key}` : "none")}"><span class="cell-customer"><strong>${esc(p.name)}</strong></span><span>${p.total}</span><span>${p.overdue ? `<span class="tag bad">${p.overdue}</span>` : "0"}</span><span>${p.soon ? `<span class="tag warn">${p.soon}</span>` : "0"}</span><span>${p.reminders}</span><span class="muted">Ver sus clientes</span></button>`).join("")}</div>` : "";
  const head = `<div class="queue-row queue-head" role="row"><span>Cliente</span><span>Próximo pago</span><span>Plan</span><span>Último recordatorio</span><span>Responsable</span><span>Pagos registrados</span></div>`;
  const rows = items.map(sale => {
    const b = sale.billing;
    const last = b.last_reminder;
    return `<button class="queue-row" role="row" data-sale="${esc(sale.sale_id)}" style="--area:${areaVar("clientes")}" ${state.saleId === sale.sale_id ? 'aria-current="true"' : ""}>
      <span class="cell-customer"><strong>${esc(sale.customer?.nombre || "Cliente sin nombre")}</strong><small class="mono">${esc(sale.sale_id)}</small>${b.service ? `<span class="tag" title="${esc(b.service.reason)}">Atención (llamada) · ${esc(dateOnly(b.service.sent_at))}</span>` : ""}</span>
      <span>${esc(dateOnly(b.next_due + "T12:00:00"))}<span class="cell-sub">${billingChip(b)}</span></span>
      <span>${esc(planLabel(sale.sale?.plan))}<span class="cell-sub">${money(b.amount)}</span></span>
      <span>${last ? `${esc(dateTime(last.at))}<span class="cell-sub">${esc(last.by || "")}</span>` : '<span class="muted">Ninguno</span>'}</span>
      <span>${b.assignee ? esc(b.assignee.name) : '<span class="muted">Sin asignar</span>'}</span>
      <span>${esc(String((b.payments || []).length))}</span>
    </button>`;
  }).join("");
  setViewHtml(view, `
    ${pageHead("clientes", "Clientes", AREA_INTRO.clientes, `<p class="muted" style="margin:0">${esc(summary)}</p>`)}
    <div class="toolbar">
      ${sup ? personFilter : segmented("clientAssignee", f.clientAssignee, [["me", "Míos"], ["all", "Todos"], ["none", "Sin asignar"]])}
      ${segmented("clientStatus", f.clientStatus, [["all", "Todos"], ["overdue", "Vencidos"], ["due_soon", "Por vencer"], ["ok", "Al corriente"]])}
      <input class="input" type="search" placeholder="Buscar nombre, folio, CURP, NSS, teléfono" value="${esc(f.search)}" data-search aria-label="Buscar clientes">
    </div>
    ${summaryTable}
    <div class="queue" role="table" aria-label="Clientes">${items.length ? head + rows : `<div class="empty"><strong>Sin clientes con estos filtros</strong>Aquí aparecen los expedientes completados (pago validado por Cobranza).</div>`}</div>`);
}

// ── Observador: seguimiento de todas las ventas, solo lectura ──────────
function renderObserver(view) {
  view.style.setProperty("--area", areaVar("observador"));
  const active = state.sales.filter(sale => !["completed", "cancelled", "dropped"].includes(sale.queue));
  const flow = STAGES.filter(([queue]) => queue !== "completed").map(([queue, label]) => {
    const items = state.sales.filter(sale => sale.queue === queue);
    const late = items.filter(sale => sale.urgency === "overdue" || sale.urgency === "issue").length;
    return `<button class="flow-step" style="--area:${areaVar(QUEUE_AREA[queue])}" data-flow="${queue}">
      <h3>${esc(label)}</h3>
      <div class="big">${items.length}</div>
      <ul>${late ? `<li class="bad">${plural(late, "atrasado o con incidencia", "atrasados o con incidencia")}</li>` : "<li>Al día</li>"}</ul>
    </button>`;
  }).join("");
  const queueOptions = [["active", "Activos"], ["capture", "Captura"], ["validation", "Validación"], ["validity", "Vigencia"], ["payment", "Cobranza"], ["completed", "Completados"], ["cancelled", "Cancelados"], ["dropped", "Bajas por falta de pago"]];
  const search = state.filter.search.toLowerCase();
  const list = state.sales.filter(sale => (state.filter.queue === "active" ? !["completed", "cancelled", "dropped"].includes(sale.queue) : sale.queue === state.filter.queue))
    .filter(sale => !search || [sale.sale_id, sale.customer?.nombre, sale.customer?.telefono, sale.customer?.curp, sale.customer?.nss, sale.conversation_id].some(value => String(value || "").toLowerCase().includes(search)))
    .sort(["completed", "cancelled", "dropped"].includes(state.filter.queue) ? (a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) : byUrgency);
  setViewHtml(view, `
    ${pageHead("observador", "Seguimiento de ventas", AREA_INTRO.observador, `<p class="muted" style="margin:0">${plural(active.length, "venta en proceso", "ventas en proceso")}</p>`)}
    <div class="flow">${flow}</div>
    <div class="section-gap">
      <div class="toolbar">
        ${segmented("queue", state.filter.queue, queueOptions)}
        <input class="input" type="search" placeholder="Buscar nombre, folio, CURP, NSS, teléfono" value="${esc(state.filter.search)}" data-search aria-label="Buscar expedientes">
      </div>
      <div class="queue" role="table" aria-label="Todas las ventas">${list.length ? saleRows(list, { showArea: true }) : `<div class="empty"><strong>Sin expedientes</strong>No hay expedientes con estos filtros.</div>`}</div>
    </div>`);
}

function pageHead(area, title, subtitle, extra = "") {
  return `<header class="page-head" style="--area:${areaVar(area)}"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>${extra}</header>`;
}

// ── Cola de un área de trabajo ─────────────────────────────────────────
function filteredSales(items) {
  const f = state.filter;
  const me = state.me.user.username;
  const search = f.search.toLowerCase();
  return items.filter(sale => {
    if (f.assignee === "me" && sale.assignee?.username !== me) return false;
    if (f.assignee === "none" && sale.assignee) return false;
    if (f.docs === "complete" && sale.documents?.complete !== true) return false;
    if (f.docs === "incomplete" && sale.documents?.complete === true) return false;
    if (search && ![sale.sale_id, sale.customer?.nombre, sale.customer?.telefono, sale.customer?.curp, sale.customer?.nss, sale.conversation_id, sale.payment?.reference].some(value => String(value || "").toLowerCase().includes(search))) return false;
    return true;
  }).sort(byUrgency);
}

// Lo más urgente primero: incidencias, atrasados, luego por tiempo en el área.
function byUrgency(a, b) {
  const rank = { issue: 0, overdue: 1, warning: 2, ok: 3, scheduled: 4 };
  return (rank[a.urgency] ?? 3) - (rank[b.urgency] ?? 3) || (b.hours_in_queue || 0) - (a.hours_in_queue || 0);
}

function segmented(name, value, options) {
  return `<div class="segmented" role="group">${options.map(([key, label]) => `<button data-filter="${name}" data-value="${key}" aria-pressed="${value === key}">${esc(label)}</button>`).join("")}</div>`;
}

// "lun 16 nov" a partir de AAAA-MM-DD.
function shortDay(date) {
  const d = new Date(`${date}T12:00:00-06:00`);
  return Number.isNaN(d.getTime()) ? String(date || "") : new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Mexico_City" }).format(d).replace(/[.,]/g, "");
}

function clock(sale) {
  if (["completed", "cancelled", "dropped"].includes(sale.queue)) return `<span class="muted">${dateTime(sale.completed_at || sale.updated_at)}</span>`;
  // Alta agendada para otro día: no cuenta tiempo hasta esa fecha.
  if (sale.urgency === "scheduled") return `<span class="clock" data-urgency="scheduled" title="El tiempo de Captura empieza a contar ese día"><span class="clock-ring" style="--pct:0"></span><span>Agendada<small>${esc(shortDay(sale.capture?.scheduled?.date))}</small></span></span>`;
  const pct = sale.limit_hours ? Math.min(100, Math.round((sale.hours_in_queue / sale.limit_hours) * 100)) : 0;
  const hint = sale.urgency === "issue" ? "Incidencia" : sale.limit_hours ? `de ${duration(sale.limit_hours)}` : "";
  return `<span class="clock" data-urgency="${esc(sale.urgency)}" title="En el área desde ${esc(dateTime(sale.queue_entered_at))}"><span class="clock-ring" style="--pct:${sale.urgency === "issue" ? 100 : pct}"></span><span>${duration(sale.hours_in_queue)}<small>${esc(hint)}</small></span></span>`;
}

function docsCell(sale) {
  const checklist = sale.documents?.checklist;
  if (!checklist) return "—";
  const ok = sale.documents?.complete;
  return `<span class="tag ${ok ? "ok" : "warn"}">${checklist.received_count}/${checklist.required_count} datos</span>`;
}

function saleRows(items, { showArea = false } = {}) {
  if (!items.length) return "";
  const head = `<div class="queue-row queue-head" role="row"><span>Cliente</span><span>Estado</span><span>Plan</span><span>${showArea ? "Área" : "Datos para alta"}</span><span>Responsable</span><span>Tiempo en el área</span></div>`;
  return head + items.map(sale => {
    const area = QUEUE_AREA[sale.queue];
    return `<button class="queue-row" role="row" data-sale="${esc(sale.sale_id)}" style="--area:${areaVar(area || "supervision")}" ${state.saleId === sale.sale_id ? 'aria-current="true"' : ""}>
      <span class="cell-customer"><strong>${esc(sale.customer?.nombre || "Cliente sin nombre")}</strong><small class="mono">${esc(sale.sale_id)}</small></span>
      <span>${esc(statusLabel(sale.status))}</span>
      <span>${esc(planLabel(sale.sale?.plan))}<span class="cell-sub">${money(sale.sale?.precio)}</span></span>
      <span>${showArea ? `<span class="tag area" style="--area:${areaVar(area || "supervision")}">${esc(sale.queue_label)}</span>` : docsCell(sale)}</span>
      <span>${sale.assignee ? esc(sale.assignee.name) : '<span class="muted">Sin asignar</span>'}</span>
      <span>${clock(sale)}</span>
    </button>`;
  }).join("");
}

function emptyQueue(area) {
  const messages = {
    captura: "No hay expedientes por capturar. Llegarán aquí cuando un cliente autorice iniciar su trámite.",
    validacion: "No hay altas por validar. Captura las enviará aquí al completarlas.",
    vigencia: "No hay expedientes esperando vigencia.",
    cobranza: "No hay pagos pendientes.",
  };
  return `<div class="empty"><strong>Cola al día</strong>${esc(messages[area] || "Sin expedientes con estos filtros.")}</div>`;
}

function renderWorkArea(view) {
  const area = state.view;
  const section = area === "cobranza" ? state.filter.cobranza : "queue";
  const all = salesForArea(area, { section });
  const items = filteredSales(all);
  const late = all.filter(sale => sale.urgency === "overdue").length;
  const issues = all.filter(sale => sale.urgency === "issue").length;
  const mine = all.filter(sale => sale.assignee?.username === state.me.user.username).length;
  const limit = state.me.alert_hours?.[AREA_QUEUE[area]];
  const summary = [`${all.length} en la cola`, mine ? `${plural(mine, "asignado", "asignados")} a ti` : null, late ? plural(late, "atrasado", "atrasados") : null, issues ? `${issues} con incidencia` : null].filter(Boolean).join(", ");
  view.style.setProperty("--area", areaVar(area));
  setViewHtml(view, `
    ${pageHead(area, state.me.areas.find(item => item.key === area)?.label || area, `${AREA_INTRO[area]} ${limit ? `Tiempo objetivo: ${duration(limit)}.` : ""}`, `<p class="muted" style="margin:0">${esc(summary)}</p>`)}
    <div class="toolbar">
      ${segmented("assignee", state.filter.assignee, [["all", "Todos"], ["me", "Míos"], ["none", "Sin asignar"]])}
      ${area === "captura" ? segmented("docs", state.filter.docs, [["all", "Todos los datos"], ["complete", "Completos"], ["incomplete", "Incompletos"]]) : ""}
      ${area === "cobranza" ? segmented("cobranza", state.filter.cobranza, [["queue", "Por cobrar"], ["completed", "Completados"], ["dropped", "Bajas por falta de pago"], ["cancelled", "Cancelados"]]) : ""}
      <input class="input" type="search" placeholder="Buscar nombre, folio, CURP, NSS, teléfono" value="${esc(state.filter.search)}" data-search aria-label="Buscar expedientes">
    </div>
    <div class="queue" role="table" aria-label="Expedientes de ${esc(area)}">${items.length ? saleRows(items) : emptyQueue(area)}</div>`);
}

// ── Panel del expediente ───────────────────────────────────────────────
async function openSale(id, { push = true } = {}) {
  state.saleId = id;
  if (push) syncUrl();
  markCurrentRow();
  try {
    const result = await api(`/operations/api/sales/${encodeURIComponent(id)}`);
    state.sale = result.sale;
    state.saleLinks = result.links || {};
    state.saleMia = result.mia || {};
    renderPanel();
  } catch (error) {
    if (error.message !== "Sesión terminada") toast(error.message, "bad");
    closePanel();
  }
}

function closePanel(sync = true) {
  state.saleId = null;
  state.sale = null;
  document.getElementById("panel")?.remove();
  document.getElementById("scrim")?.remove();
  markCurrentRow();
  if (sync && state.me) syncUrl();
}

function markCurrentRow() {
  for (const row of document.querySelectorAll(".queue-row[data-sale]")) {
    if (row.dataset.sale === state.saleId) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

function stagesHtml(sale) {
  const order = STAGES.map(([queue]) => queue);
  const currentIndex = ["cancelled", "dropped"].includes(sale.queue) ? -1 : order.indexOf(sale.queue);
  return `<ol class="stages" aria-label="Etapas del expediente">${STAGES.map(([queue, label], index) => {
    const cls = sale.queue === "completed" || index < currentIndex ? "done" : index === currentIndex ? "current" : "";
    return `<li class="${cls}" ${index === currentIndex ? 'aria-current="step"' : ""}>${esc(label)}</li>`;
  }).join("")}</ol>`;
}

// El usuario solo observa este expediente: no trabaja su área ni supervisa.
function readOnlyFor(sale) {
  const areas = state.me?.user?.areas || [];
  return areas.includes("observador") && !hasArea("supervision") && !(QUEUE_AREA[sale.queue] && hasArea(QUEUE_AREA[sale.queue]));
}

function canAct(sale, area) { return sale.queue === AREA_QUEUE[area] && hasArea(area); }

// ── Acciones del expediente (rediseño 11-nov) ─────────────────────────────
// El paso que sigue va arriba, grande; lo demás se agrupa por para qué sirve, con ícono y una línea de ayuda.
const ACT_ICONS = {
  play: '<path d="M7 5v14l11-7z"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.6 5.4-1.6 6 0M15 10h3M15 14h3"/>',
  hash: '<path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/>',
  pencil: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>',
  phone: '<path d="M6 3h3l2 5-2 1.5a12 12 0 0 0 5.5 5.5L16 13l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z"/>',
  help: '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M20 19c0 2-2 2-5 2"/>',
  alert: '<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
  back: '<path d="M9 7l-5 5 5 5M4 12h11a5 5 0 0 1 0 10h-2"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4.5 13-4.5 14 0"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  tag: '<path d="M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01"/>',
};
// acción → [grupo, ícono, ayuda]
const ACT_META = {
  "capture-start": ["main", "play"], "capture-complete": ["main", "check"],
  "validation-reopen": ["main", "back"], "validity-confirm": ["main", "upload"], "validity-reopen": ["main", "back"],
  "payment-request": ["main", "money"], "payment-receive": ["main", "upload"], "payment-validate": ["main", "check"], "payment-reopen": ["main", "back"],
  "capture-curp": ["data", "id", "La de la foto que mandó"], "capture-nss": ["data", "hash", "Cuando lo localices"],
  "capture-name": ["data", "pencil", "Como viene en su CURP"], "documents-sync": ["data", "refresh", "Trae lo que mandó por WhatsApp"],
  "capture-call": ["client", "phone", "Mia le pide un horario"], "capture-schedule": ["client", "calendar", "No cuenta tiempo hasta ese día"],
  "capture-resume": ["client", "play", "El tiempo cuenta desde ahora"], "send-service": ["client", "help", "Dudas que no son del trámite"],
  "sale-intervene": ["client", "user", "Te asigna el chat; Mia deja de contestar"], "sale-release": ["client", "back", "Mia vuelve a contestar"], "sale-message": ["client", "pencil", "Un mensaje; Mia sigue con el chat"],
  "validation-correction-capture": ["issue", "back", "Regresa a Captura"], "validation-correction-customer": ["issue", "pencil", "Mia se lo pide al cliente"],
  "validation-reject": ["issue", "x"], "validity-issue": ["issue", "alert"], "validity-drop": ["issue", "x", "Pasa a Cancelados"], "payment-issue": ["issue", "alert"],
  "sup-reactivate": ["main", "check"], "sup-drop": ["issue", "alert", "Guarda su adeudo"], "sup-cancel": ["issue", "x"],
  "sup-assign": ["sup", "user", "Elegir responsable"], "sup-plan": ["sup", "tag", "Plan 1 ↔ Plan 2"], "sup-name": ["sup", "pencil"],
  "sup-return": ["sup", "swap", "Mover a otra etapa"],
  "billing-remind": ["main", "money", "Mia le manda el recordatorio"], "billing-payment": ["main", "upload", "La fecha pasa al mes siguiente"],
  "billing-message": ["client", "pencil", "Le llega por WhatsApp desde Mia"], "billing-day": ["data", "calendar", "Día y mes del próximo pago"], "billing-assign": ["data", "user", "Quién de Captura lo sigue"], "billing-service": ["client", "phone", "Caso especializado que necesita llamada"], "billing-intervene": ["client", "user", "Te asigna el chat en Chatwoot para mandar plantillas"],
};
const ACT_GROUPS = [["data", "Datos del expediente"], ["client", "Con el cliente"], ["issue", "Correcciones e incidencias"], ["sup", ""]];
function actIcon(name) { return `<svg class="act-ico" viewBox="0 0 24 24" aria-hidden="true">${ACT_ICONS[name] || ACT_ICONS.pencil}</svg>`; }
function actionTile(b) {
  const [, icon, hint] = ACT_META[b.action] || [];
  const sub = b.disabled || hint || "";
  return `<button class="act ${b.kind === "danger" ? "danger" : ""}" data-sale-act="${b.action}" ${b.disabled ? `disabled title="${esc(b.disabled)}"` : ""}>${actIcon(icon)}<span class="act-text"><span class="act-label">${esc(b.label)}</span>${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`;
}
function actionsHtml(list, { mainTitle = "Siguiente paso", issueTitle = null } = {}) {
  if (!list.length) return "";
  const groupOf = b => (ACT_META[b.action] || ["data"])[0];
  const main = list.filter(b => groupOf(b) === "main");
  const mainHtml = main.length ? `<div class="act-group">${mainTitle ? `<h4>${esc(mainTitle)}</h4>` : ""}<div class="act-main">${main.map(b => {
    const [, icon] = ACT_META[b.action] || [];
    return `<button class="btn ${b.kind === "primary" ? "primary" : ""} act-next" data-sale-act="${b.action}" ${b.disabled ? "disabled" : ""}>${actIcon(icon)}<span>${esc(b.label)}</span></button>`;
  }).join("")}</div>${main.filter(b => b.disabled).map(b => `<p class="act-why"><strong>${esc(b.label)}</strong> se activa al completar documentos. ${esc(b.disabled)}</p>`).join("")}</div>` : "";
  const groups = ACT_GROUPS.map(([key, title]) => {
    const items = list.filter(b => groupOf(b) === key);
    const head = key === "issue" && issueTitle ? issueTitle : title;
    return items.length ? `<div class="act-group">${head ? `<h4>${esc(head)}</h4>` : ""}<div class="act-grid">${items.map(actionTile).join("")}</div></div>` : "";
  }).join("");
  return `<div class="act-panel">${mainHtml}${groups}</div>`;
}

function areaActions(sale) {
  const buttons = [];
  const add = (action, label, kind = "", disabled = "") => buttons.push({ action, label, kind, disabled });
  // En Atención a Clientes: el área espera a que se lo regresen (Supervisión usa su sección).
  if (sale.service?.open && !(state.me?.user?.areas || []).includes("admin")) return buttons;
  // Baja por falta de pago y reactivación: también Cobranza (Supervisión los tiene en su sección).
  if (hasArea("cobranza") && !hasArea("supervision")) {
    if (sale.status === "dropped_nonpayment") add("sup-reactivate", "Reactivar (ya pagó)", "primary");
    else if (sale.status !== "cancelled" && (sale.validity?.confirmed || sale.status === "completed")) add("sup-drop", "Dar de baja por falta de pago", "danger");
    // Cancelar: los que están en su cola o dados de baja (los completados no se cancelan).
    if (["payment", "dropped"].includes(sale.queue)) add("sup-cancel", "Cancelar expediente", "danger");
  }
  if (canAct(sale, "captura")) {
    if (sale.status === "waiting_capture") add("capture-start", "Iniciar captura", "primary");
    if (["waiting_capture", "capture_in_progress"].includes(sale.status)) {
      add("capture-schedule", sale.capture?.scheduled?.date ? "Cambiar fecha del alta" : "Agendar alta para otro día");
      // 13-nov: intervenir el chat del cliente desde el expediente de Captura (sin ir a Chats de Mia).
      const intervened = state.saleMia?.intervention;
      const mine = intervened && intervened.username === state.me.user?.username;
      if (sale.conversation_id && state.me.can.intervene && !intervened) add("sale-intervene", "Intervenir chat");
      if (sale.conversation_id && state.me.can.intervene && intervened) add("sale-release", "Regresar a Mia", "", mine || state.me.can.supervise ? "" : `Lo tiene ${intervened.by || "otra persona"}; solo esa persona o Supervisión lo regresan`);
      if (sale.conversation_id && (state.me.can.message || state.me.can.intervene) && !intervened) add("sale-message", "Intervenir solo con mensaje");
      if (sale.capture?.scheduled?.date) add("capture-resume", "Quitar fecha (iniciar ya)");
      add("capture-complete", "Completar alta", sale.status === "capture_in_progress" ? "primary" : "", sale.documents?.complete ? "" : `Faltan: ${(sale.documents?.missing || []).join(", ").toUpperCase()}`);
      add("capture-curp", "Registrar CURP");
      add("capture-name", "Corregir nombre");
      add("capture-nss", "Registrar NSS");
      add("documents-sync", "Actualizar documentos");
    }
  }
  if (canAct(sale, "validacion")) {
    if (["waiting_validation", "validation_in_progress"].includes(sale.status)) {
      add("validation-correction-capture", "Pedir corrección a Captura");
      add("validation-correction-customer", "Pedir corrección al cliente");
      add("validation-reject", "Rechazar", "danger");
    }
    if (sale.status === "validation_rejected") add("validation-reopen", "Reabrir validación", "primary");
  }
  if (canAct(sale, "vigencia")) {
    if (sale.status === "waiting_validity") { add("validity-confirm", "Subir vigencia y confirmar", "primary"); add("validity-issue", "Reportar incidencia", "danger"); add("validity-drop", "Dar de baja", "danger"); }
    if (sale.status === "validity_issue") { add("validity-reopen", "Reabrir vigencia", "primary"); add("validity-drop", "Dar de baja", "danger"); }
  }
  if (canAct(sale, "cobranza")) {
    // 7-dic: si ya pagó (por ejemplo, pasado a mano desde Chats de Mia), se registra sin solicitarle el pago otra vez.
    if (sale.status === "validity_confirmed") { add("payment-request", "Solicitar pago", "primary"); add("payment-receive", "Registrar pago (ya pagó)"); }
    if (sale.status === "payment_requested") { add("payment-receive", "Registrar comprobante", "primary"); add("payment-issue", "Reportar incidencia", "danger"); }
    if (sale.status === "payment_received") { add("payment-validate", "Validar pago y cerrar", "primary"); add("payment-issue", "Reportar incidencia", "danger"); }
    if (sale.status === "payment_issue") add("payment-reopen", "Reabrir pago", "primary");
  }
  // 7-dic: Clientes — cobro mensual de completados (Captura).
  if (sale.queue === "completed" && sale.billing && (hasArea("captura") || hasArea("clientes"))) {
    add("billing-remind", "Recordar pago", "primary");
    if (sale.conversation_id) add("billing-message", "Mandar mensaje como Mia");
    add("billing-payment", "Registrar pago del mes");
    add("billing-day", "Cambiar fecha de pago");
    add("billing-assign", "Cambiar responsable");
    // 9-dic: se le asigna el chat en Chatwoot para mandar plantillas desde ahí.
    if (sale.conversation_id) add("billing-intervene", "Intervenir chat (asignármelo)");
    if (sale.conversation_id) add("billing-service", "Pasar a Atención a Clientes (llamada)");
  }
  // Solicitar llamada: el área que tiene el expediente o Supervisión, en cualquier etapa activa.
  if (!["completed", "cancelled", "dropped"].includes(sale.queue) && (canAct(sale, QUEUE_AREA[sale.queue]) || hasArea("supervision"))) {
    add("capture-call", "Solicitar llamada");
    add("send-service", "Enviar a Atención a Clientes");
  }
  return buttons;
}

function validationChecks(sale) {
  const keys = [["datos", "Datos del cliente"], ["alta", "Alta en el IMSS"], ["documentos", "Documentos"], ["revision_final", "Revisión final"]];
  const editable = canAct(sale, "validacion") && ["waiting_validation", "validation_in_progress"].includes(sale.status);
  return `<div class="checklist">${keys.map(([key, label]) => editable
    ? `<label class="check"><input type="checkbox" data-check="${key}" ${sale.validation?.[key] ? "checked" : ""}> ${esc(label)}</label>`
    : `<div class="item"><span class="mark ${sale.validation?.[key] ? "yes" : "no"}">${sale.validation?.[key] ? "✓" : "–"}</span>${esc(label)}</div>`).join("")}</div>
    ${editable ? `<p class="muted" style="margin:8px 0 0;font-size:14px">Al marcar las cuatro, el expediente pasa a Vigencia.</p>` : ""}`;
}

function documentsHtml(sale) {
  const checklist = sale.documents?.checklist;
  const reqs = checklist?.requirements || [];
  const files = sale.documents?.files || [];
  const reqHtml = reqs.map(req => `<div class="item"><span class="mark ${req.received ? "yes" : "no"}">${req.received ? "✓" : "✕"}</span>${esc(req.label)}${req.alternative_received ? ` <span class="muted">(con ${esc(String(req.alternative_received).toUpperCase())})</span>` : ""}</div>`).join("");
  const deferred = (checklist?.deferred || []).map(item => `<div class="item"><span class="mark ${item.received ? "yes" : "no"}">${item.received ? "✓" : "–"}</span>${esc(item.label)} <span class="muted">(se pide a los ${item.request_after_months} meses)</span></div>`).join("");
  const fileHtml = files.length
    ? `<div class="files">${files.map(file => file.url
      ? `<a href="${esc(file.url)}" target="_blank" rel="noopener"><span class="tag">${esc(String(file.type || "otro").toUpperCase())}</span>${esc(file.name || "archivo")}</a>`
      : `<div class="notice"><span class="tag">${esc(String(file.type || "otro").toUpperCase())}</span> ${esc(file.name || "archivo")}</div>`).join("")}</div>`
    : `<p class="muted" style="margin:10px 0 0">El cliente aún no ha enviado archivos.</p>`;
  return `<div class="checklist">${reqHtml}${deferred}</div>${fileHtml}`;
}

function stageInfo(sale) {
  const parts = [];
  if (sale.service?.open) parts.push(`<div class="notice warn"><strong>En Atención a Clientes</strong> desde ${esc(dateTime(sale.service.sent_at))}${sale.service.sent_by ? ` (lo envió ${esc(sale.service.sent_by)})` : ""}: ${esc(sale.service.reason)}<br><span class="muted">El expediente sigue en ${esc(QUEUE_LABEL_TEXT[sale.queue] || sale.queue)}; vuelve a moverse cuando Atención a Clientes lo regrese.</span></div>`);
  else if (sale.service?.returned_at) parts.push(`<div class="notice"><strong>Regresado por Atención a Clientes</strong> el ${esc(dateTime(sale.service.returned_at))}${sale.service.returned_by ? ` (${esc(sale.service.returned_by)})` : ""}: ${esc(sale.service.return_note || "")}</div>`);
  if (state.saleMia?.intervention) { const iv = state.saleMia.intervention; parts.push(`<div class="notice"><strong>Chat intervenido por ${esc(iv.by || "el equipo")}${iv.at ? ` (${esc(dateTime(iv.at))})` : ""}.</strong> Mia no le contesta a este cliente mientras tanto. Cuando termines, usa <strong>Regresar a Mia</strong> en "Con el cliente".</div>`); }
  if (sale.validation?.correction?.open) parts.push(`<div class="notice warn"><strong>Corrección solicitada ${sale.validation.correction.target === "customer" ? "al cliente" : "a Captura"}:</strong> ${esc(sale.validation.correction.reason)}</div>`);
  if (sale.validation?.rejected) parts.push(`<div class="notice bad"><strong>Rechazado en validación:</strong> ${esc(sale.validation.notes || "")}</div>`);
  if (sale.validity?.issue?.open) parts.push(`<div class="notice bad"><strong>Incidencia de vigencia:</strong> ${esc(sale.validity.issue.reason)}</div>`);
  if (sale.payment?.issue?.open) parts.push(`<div class="notice bad"><strong>Incidencia de pago:</strong> ${esc(sale.payment.issue.reason)}</div>`);
  if (sale.debt?.open) parts.push(`<div class="notice bad"><strong>Baja por falta de pago:</strong> adeuda ${esc(money(sale.debt.amount))} (${esc(String(sale.debt.months || 1))} ${Number(sale.debt.months || 1) === 1 ? "mes" : "meses"}). ${esc(sale.debt.reason || "")} <span class="muted">(${esc(dateTime(sale.debt.dropped_at))}${sale.debt.dropped_by ? `, ${esc(sale.debt.dropped_by)}` : ""})</span>${sale.debt.customer_contacted_at ? `<br>Volvió a escribir el ${esc(dateTime(sale.debt.customer_contacted_at))}; Mia le pidió cubrir su adeudo.` : "<br><span class=\"muted\">Si vuelve a escribir, Mia le pide cubrir su adeudo y avisa a Cobranza.</span>"}${sale.debt.proof_received_at ? `<br><strong>Envió un comprobante</strong> el ${esc(dateTime(sale.debt.proof_received_at))}${sale.debt.proof_name ? ` (${esc(sale.debt.proof_name)})` : ""}. Revisa la conversación y, si es correcto, reactívalo.` : ""}</div>`);
  else if (sale.debt?.settled) parts.push(`<div class="notice"><strong>Reactivado tras cubrir su adeudo</strong> el ${esc(dateTime(sale.debt.settled_at))}${sale.debt.settled_by ? ` (${esc(sale.debt.settled_by)})` : ""}${sale.debt.settle_notes ? `: ${esc(sale.debt.settle_notes)}` : ""}</div>`);
  if (sale.cancellation) parts.push(`<div class="notice bad"><strong>Cancelado:</strong> ${esc(sale.cancellation.reason)} <span class="muted">(${esc(dateTime(sale.cancellation.at))})</span></div>`);
  const facts = [];
  if (sale.validity?.confirmed) facts.push(["Vigencia", `${sale.validity.document_name || "Documento"} (${sale.validity.delivered_to_customer ? "entregada al cliente" : sale.validity.delivery_error ? "no se pudo entregar; se reintentará" : "pendiente de entregar"})`]);
  if (sale.payment?.requested) facts.push(["Pago solicitado", `${money(sale.payment.amount)} el ${dateTime(sale.payment.requested_at)}`]);
  if (sale.payment?.received) facts.push(["Comprobante", sale.payment.proof_url ? `<a href="${esc(sale.payment.proof_url)}" target="_blank" rel="noopener">${esc(sale.payment.proof_name || "Ver comprobante")}</a>` : esc(sale.payment.proof_name || "Registrado")]);
  if (sale.payment?.reference) facts.push(["Referencia", `<span class="mono">${esc(sale.payment.reference)}</span>`]);
  if (sale.payment?.validated) facts.push(["Pago validado", `${sale.payment.validated_by || ""}, ${dateTime(sale.payment.validated_at)}`]);
  // 7-dic: cobro mensual (pestaña Clientes).
  if (sale.billing) {
    const b = sale.billing;
    facts.push(["Próximo pago", `<span>${esc(dateOnly(b.next_due + "T12:00:00"))} · ${esc(money(b.amount))} (día ${esc(String(b.due_day))} de cada mes) ${billingChip(b)}</span>`]);
    facts.push(["Responsable (Clientes)", b.assignee?.name || "Sin asignar"]);
    if ((b.payments || []).length) facts.push(["Pagos del mes", `<span>${b.payments.slice(-6).reverse().map(p => esc(`${dateOnly(p.period + "T12:00:00")}: ${money(p.amount)}${p.proof_name ? ` · ${p.proof_name}` : ""}${p.registered_by ? ` (${p.registered_by})` : ""}`)).join("<br>")}</span>`]);
    if ((b.reminders || []).length) facts.push(["Recordatorios", `<span>${b.reminders.slice(-5).reverse().map(r => esc(`${dateTime(r.at)} · ${r.via === "template" ? `plantilla ${r.template}` : "mensaje"}${r.by ? ` (${r.by})` : ""}`)).join("<br>")}</span>`]);
  }
  const factHtml = facts.length ? `<dl class="facts" style="margin-top:${parts.length ? "12px" : "0"}">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v.startsWith("<") ? v : esc(v)}</dd></div>`).join("")}</dl>` : "";
  return parts.join("") + factHtml;
}

function historyHtml(sale) {
  const events = [...(sale.events || [])].reverse().slice(0, 80);
  if (!events.length) return `<p class="muted">Sin movimientos.</p>`;
  return `<ol class="timeline">${events.map(event => {
    const details = event.details || {};
    const note = details.reason || details.notes || (event.type === "assignment.changed" ? (details.to_name ? `Ahora: ${details.to_name}` : "Sin responsable") : "") || (event.type === "supervision.returned" ? `A ${state.me.queue_labels?.[details.to_queue] || details.to_queue}` : "");
    return `<li class="${event.actor ? "person" : ""}"><div><div class="what">${esc(EVENT_LABELS[event.type] || event.type)}</div>${note ? `<div>${esc(note)}</div>` : ""}<div class="meta">${esc(actorName(event.actor))}, ${esc(dateTime(event.at))}</div></div></li>`;
  }).join("")}</ol>`;
}

function renderPanel() {
  const sale = state.sale;
  if (!sale) return;
  const area = QUEUE_AREA[sale.queue] || "supervision";
  const workArea = AREA_QUEUE[QUEUE_AREA[sale.queue]] ? QUEUE_AREA[sale.queue] : null;
  const me = state.me.user.username;
  const assignButtons = [];
  if (workArea && hasArea(workArea) && sale.assignee?.username !== me && (!sale.assignee || hasArea("supervision"))) assignButtons.push(`<button class="btn small" data-sale-act="take">Tomar expediente</button>`);
  if (workArea && sale.assignee && (sale.assignee.username === me || hasArea("supervision"))) assignButtons.push(`<button class="btn quiet small" data-sale-act="release">Soltar</button>`);
  const actions = areaActions(sale);
  const supervision = [];
  if (hasArea("supervision")) {
    if (workArea) supervision.push({ action: "sup-assign", label: "Asignar a…", kind: "" });
    const dropped = sale.status === "dropped_nonpayment";
    if (dropped) supervision.push({ action: "sup-reactivate", label: "Reactivar (ya pagó)", kind: "primary" });
    if (!["cancelled", "dropped_nonpayment"].includes(sale.status)) supervision.push({ action: "sup-plan", label: "Cambiar plan", kind: "" });
    if (sale.status !== "cancelled") supervision.push({ action: "sup-name", label: "Corregir nombre", kind: "" });
    if (!["completed", "dropped_nonpayment"].includes(sale.status)) supervision.push({ action: "sup-return", label: sale.queue === "cancelled" ? "Reactivar en…" : "Regresar a…", kind: "" });
    // Baja por falta de pago: solo clientes con alta vigente (vigencia confirmada o completados).
    if (!dropped && sale.status !== "cancelled" && (sale.validity?.confirmed || sale.status === "completed")) supervision.push({ action: "sup-drop", label: "Dar de baja por falta de pago", kind: "danger" });
    if (!["completed", "cancelled", "dropped_nonpayment"].includes(sale.status)) supervision.push({ action: "sup-cancel", label: "Cancelar expediente", kind: "danger" });
  }
  const c = sale.customer || {};
  const facts = [
    ["Teléfono", c.telefono ? `<span class="mono">${esc(c.telefono)}</span>` : "—"],
    ["CURP", c.curp ? `<span class="mono">${esc(c.curp)}</span>` : "—"],
    ["NSS", c.nss ? `<span class="mono">${esc(c.nss)}</span>` : "—"],
    ["Edad", esc(c.edad ?? "—")],
    ["Actividad", esc(c.actividad || "—")],
    ["Plan", `${esc(planLabel(sale.sale?.plan))}, ${money(sale.sale?.precio)}`],
    ["Abierto", esc(dateTime(sale.created_at))],
    ...(sale.queue === "capture" && sale.capture?.scheduled?.date ? [["Alta agendada", `<strong>${esc(shortDay(sale.capture.scheduled.date))}</strong>${sale.capture.scheduled.note ? ` · ${esc(sale.capture.scheduled.note)}` : ""}<br><small class="muted">Sin contar tiempo hasta ese día${sale.capture.scheduled.by ? ` · la agendó ${esc(sale.capture.scheduled.by)}` : ""}</small>`]] : []),
    ["Conversación", state.saleLinks?.chatwoot ? `<a href="${esc(state.saleLinks.chatwoot)}" target="_blank" rel="noopener">Abrir en Chatwoot</a>` : (sale.conversation_id ? `<a href="#sale-chat" data-act="goto-chat">Ver abajo</a>` : "—")],
  ];
  const html = `
    <div class="scrim" id="scrim" data-act="close-panel"></div>
    <aside class="panel" id="panel" style="--area:${areaVar(area)}" role="dialog" aria-modal="false" aria-labelledby="panel-title">
      <div class="panel-head">
        <div class="top">
          <div>
            <h2 id="panel-title">${esc(c.nombre || "Cliente sin nombre")}</h2>
            <div class="folio mono">${esc(sale.sale_id)}</div>
          </div>
          <button class="btn quiet" data-act="close-panel" aria-label="Cerrar expediente">Cerrar</button>
        </div>
        ${stagesHtml(sale)}
      </div>
      <div class="panel-body">
        <section>
          <div class="sale-summary">
            <div class="sale-summary-main">
              <span class="tag area" style="--area:${areaVar(area)}">${esc(statusLabel(sale.status))}</span>
              ${workArea ? `<div class="sale-owner"><span class="sale-owner-name"><span class="muted">Responsable</span> <strong>${sale.assignee ? esc(sale.assignee.name) : "Sin asignar"}</strong></span>${assignButtons.length ? `<span class="sale-owner-actions">${assignButtons.join("")}</span>` : ""}</div>` : ""}
            </div>
            ${clock(sale)}
          </div>
          ${actionsHtml(actions)}
          ${readOnlyFor(sale) ? `<p class="readonly-note">Modo observador: puedes seguir el avance de esta venta, pero no modificarla.</p>` : ""}
        </section>
        ${stageInfo(sale) ? `<section>${stageInfo(sale)}</section>` : ""}
        ${["validation", "validity", "payment", "completed"].includes(sale.queue) ? `<section><h3>Revisión de validación</h3>${validationChecks(sale)}</section>` : ""}
        <section><h3>Datos del cliente</h3><dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl></section>
        <section><h3>Documentos</h3>${documentsHtml(sale)}</section>
        ${supervision.length ? `<section><h3>Supervisión</h3>${actionsHtml(supervision, { mainTitle: "", issueTitle: "Bajas y cancelación" })}</section>` : ""}
        ${sale.conversation_id ? `<section id="sale-chat-section"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">Conversación con el cliente</h3><span class="chat-head-actions">${noteButton()}<button class="btn quiet small" data-act="reload-chat">Actualizar</button></span></div><div id="sale-chat" class="sale-chat"><p class="muted">Cargando conversación…</p></div></section>` : ""}
        <section><h3>Historial</h3>${historyHtml(sale)}</section>
      </div>
    </aside>`;
  document.getElementById("panel")?.remove();
  document.getElementById("scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend", html);
  if (sale.conversation_id) loadSaleChat(sale.sale_id);
}

// Conversación de WhatsApp dentro del expediente (solo lectura), para no entrar a Chatwoot.
// "Dejar nota interna" (30-nov): en el expediente, Atención a Clientes y Chats de Mia, para todas las áreas menos Observador.
function noteButton() { return state.me?.can?.note ? `<button class="btn small" data-act="add-note">Dejar nota interna</button>` : ""; }
function chatScope() {
  if (state.miaChatId) return { url: `/operations/api/mia-chats/${state.miaChatId}`, reload: () => loadChat(`/operations/api/mia-chats/${state.miaChatId}/conversation`, state.miaChatId) };
  if (state.caseId) return { url: `/operations/api/cases/${encodeURIComponent(state.caseId)}`, reload: () => loadChat(`/operations/api/cases/${encodeURIComponent(state.caseId)}/conversation`, state.caseId) };
  if (state.saleId) return { url: `/operations/api/sales/${encodeURIComponent(state.saleId)}`, reload: () => loadSaleChat(state.saleId) };
  return null;
}
async function addNote() {
  const scope = chatScope();
  if (!scope) return;
  const data = await ask({ title: "Dejar nota interna", text: "La nota queda en el chat de Chatwoot como <strong>nota interna</strong>, con tu nombre. El cliente no la ve y Mia no la toma como mensaje. Úsala para dejar lo que el equipo necesita saber de este cliente.", fields: [{ name: "text", label: "Nota", type: "textarea", required: true, placeholder: "Ej. Pidió que le llamen el lunes después de las 10; ya mandó su INE." }], confirm: "Guardar nota" });
  if (!data || !String(data.text || "").trim()) return;
  const done = await run(() => api(`${scope.url}/note`, { method: "POST", body: { text: data.text } }), "Nota interna guardada en el chat");
  if (done) { state.keepChatScroll = null; scope.reload(); }
}

async function loadSaleChat(saleId) { return loadChat(`/operations/api/sales/${encodeURIComponent(saleId)}/conversation`, saleId); }
async function loadChat(url, ownerId) {
  const box = document.getElementById("sale-chat");
  if (!box) return;
  try {
    const result = await api(url);
    if (state.saleId !== ownerId && state.caseId !== ownerId && state.miaChatId !== ownerId) return;
    const items = result.items || [];
    if (!items.length) { box.innerHTML = `<p class="muted">${result.available === false ? "Este expediente no tiene conversación ligada." : "Sin mensajes."}</p>`; return; }
    box.innerHTML = items.map(m => {
      const files = (m.attachments || []).map(a => /image/.test(a.type)
        ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="chat-img"><img src="${esc(a.thumb || a.url)}" alt="Imagen enviada" loading="lazy"></a>`
        : /audio/.test(a.type) ? `<audio controls preload="none" src="${esc(a.url)}"></audio>`
        : `<a href="${esc(a.url)}" target="_blank" rel="noopener">📎 ${esc(a.name || "Archivo")}</a>`).join("");
      // Calificar respuestas de Mia (4-nov): solo en Chats de Mia y para quien puede intervenir.
      const r = result.ratings?.[m.id];
      const rate = result.can_rate && m.who === "mia" ? `<span class="rate" role="group" aria-label="Calificar respuesta">
          <button class="rate-btn ${r?.rating === "up" ? "on" : ""}" data-rate="up" data-msg-id="${esc(m.id)}" title="Buena respuesta" aria-pressed="${r?.rating === "up"}">👍</button>
          <button class="rate-btn ${r?.rating === "down" ? "on" : ""}" data-rate="down" data-msg-id="${esc(m.id)}" title="Así no: corregir" aria-pressed="${r?.rating === "down"}">👎</button>
        </span>` : "";
      const fix = r?.rating === "down" && r.correction ? `<div class="chat-fix"><span class="muted small">Debió decir (${esc(r.by || "equipo")}):</span> ${esc(r.correction)}</div>` : "";
      return `<div class="chat-msg ${m.who}"><div class="chat-meta">${esc(m.who === "nota" ? `Nota interna${m.name && m.name !== "Equipo" ? ` · ${m.name}` : ""}` : m.name)} · ${esc(dateTime(m.at))}${rate}</div>${m.text ? `<div class="chat-text">${esc(m.text)}</div>` : ""}${files ? `<div class="chat-files">${files}</div>` : ""}${fix}</div>`;
    }).join("");
    if (state.keepChatScroll != null) { box.scrollTop = state.keepChatScroll; state.keepChatScroll = null; } else box.scrollTop = box.scrollHeight;
  } catch (error) {
    if (error.message !== "Sesión terminada") box.innerHTML = `<p class="muted">No se pudo cargar la conversación: ${esc(error.message)}</p>`;
  }
}

async function saleAction(action) {
  const sale = state.sale;
  if (!sale) return;
  const id = encodeURIComponent(sale.sale_id);
  const area = QUEUE_AREA[sale.queue];
  const post = (path, body = {}, message) => run(() => api(`/operations/api/sales/${id}/${path}`, { method: "POST", body }), message);
  let done = null;
  switch (action) {
    case "take": done = await post("take", {}, "Expediente asignado a ti"); break;
    case "release": done = await post("release", {}, "Expediente liberado"); break;
    case "capture-start": done = await post("capture/start", {}, "Captura iniciada"); break;
    case "capture-complete": done = await post("capture/complete", {}, "Alta capturada: pasa a Validación"); break;
    case "documents-sync": done = await post("documents/sync", {}, "Documentos actualizados"); break;
    case "send-service": {
      const data = await ask({ title: "Enviar a Atención a Clientes", text: "El caso se asigna por turnos a una persona de Atención a Clientes y la conversación pasa a ella en Chatwoot. El expediente se queda en su etapa y no se mueve hasta que Atención a Clientes lo regrese.", fields: [{ name: "reason", label: "¿Por qué lo mandas?", type: "textarea", required: true, placeholder: "Ej. el cliente tiene semanas que no aparecen y quiere aclararlo antes de pagar" }], confirm: "Enviar", area: hasArea(area) ? area : "supervision" });
      if (data) done = await post("service", { reason: data.reason }, "Enviado a Atención a Clientes");
      break;
    }
    case "capture-call": {
      const sent = sale.capture?.call_requested_at ? `Ya se pidió una llamada el ${dateTime(sale.capture.call_requested_at)}. ` : "";
      const data = await ask({ title: "Solicitar llamada al cliente", text: `${sent}Mia le enviará por WhatsApp: <em>“Para continuar con tu trámite, un asesor de MARTCOM necesita comunicarse contigo por llamada. Motivo: <strong>(lo que escribas abajo)</strong>. ¿En qué horario te podemos marcar a este número?”</em> El expediente se queda en ${esc(QUEUE_LABEL_TEXT[sale.queue] || "su etapa")}.`, fields: [{ name: "note", label: "Motivo (se le envía al cliente)", type: "textarea", placeholder: "Ej. confirmar los datos de tu INE", help: "Escríbelo como se lo dirías al cliente. Si lo dejas vacío, el mensaje se manda sin motivo." }], confirm: "Enviar mensaje", area: hasArea(area) ? area : "supervision" });
      if (data) done = await post("call", { note: data.note }, "Mensaje enviado al cliente");
      break;
    }
    case "capture-name":
    case "sup-name": {
      const data = await ask({ title: "Corregir nombre del cliente", text: "Escribe el nombre completo del titular como aparece en su INE o CURP.", fields: [{ name: "nombre", label: "Nombre completo", required: true, value: sale.customer?.nombre || "" }], confirm: "Guardar nombre", area: action === "sup-name" ? "supervision" : area });
      if (data) done = await post(action === "sup-name" ? "supervision/name" : "capture/name", { nombre: data.nombre }, "Nombre corregido");
      break;
    }
    case "sale-intervene": {
      const data = await ask({ title: "Intervenir el chat del cliente", text: "La conversación se te asigna en Chatwoot y Mia deja de contestarle al cliente. Escríbele tú desde Chatwoot. Cuando termines, regrésala a Mia desde Chats de Mia si debe seguir el proceso normal.", fields: [{ name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. le marco para confirmar su NSS" }], confirm: "Intervenir", area: "captura" });
      if (!data) break;
      const r = await run(() => api(`/operations/api/mia-chats/${sale.conversation_id}/intervene`, { method: "POST", body: { note: data.note || "" } }), "Chat intervenido: ya está asignado a ti en Chatwoot");
      if (r?.chatwoot_url) window.open(r.chatwoot_url, "_blank", "noopener");
      done = r ? { sale } : null;
      break;
    }
    case "sale-release": {
      const data = await ask({ title: "Regresar a Mia", text: "Mia vuelve a contestar a este cliente con el proceso normal y el chat se le asigna otra vez en Chatwoot.", fields: [{ name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. ya resolví su duda, quiere continuar" }], confirm: "Regresar a Mia", area: "captura" });
      if (!data) break;
      done = (await run(() => api(`/operations/api/mia-chats/${sale.conversation_id}/release`, { method: "POST", body: { note: data.note || "" } }), "Listo: Mia vuelve a atender este chat")) ? { sale } : null;
      break;
    }
    case "sale-message": {
      const data = await ask({ title: "Intervenir solo con mensaje", text: "El mensaje le llega al cliente por WhatsApp desde la cuenta de Mia. <strong>Mia sigue atendiendo el chat</strong> y toma tu mensaje en cuenta para lo que conteste después.", fields: [{ name: "text", label: "Mensaje para el cliente", type: "textarea", required: true, placeholder: "Ej. Hola, soy de Captura: ya recibí tu CURP, solo me falta tu NSS." }], confirm: "Enviar mensaje", area: "captura" });
      if (!data || !String(data.text || "").trim()) break;
      done = (await run(() => api(`/operations/api/mia-chats/${sale.conversation_id}/message`, { method: "POST", body: { text: data.text } }), "Mensaje enviado; Mia sigue con el chat")) ? { sale } : null;
      break;
    }
    case "capture-schedule": {
      const current = sale.capture?.scheduled?.date || "";
      const tomorrow = new Date(Date.now() - 6 * 3600 * 1000 + 24 * 3600 * 1000).toISOString().slice(0, 10);
      const data = await ask({ title: "Agendar alta para otro día", text: "El expediente <strong>se queda en Captura</strong> y no cuenta tiempo ni se marca atrasado hasta ese día. Mia le avisa al cliente que su trámite queda en espera y deja de pedirle documentos mientras tanto. El día agendado te llega un aviso para iniciarla.", fields: [
        { name: "date", label: "¿Qué día quiere su alta el cliente?", type: "date", required: true, value: current || tomorrow },
        { name: "note", label: "Nota (opcional)", placeholder: "Ej. le pagan en la quincena", value: sale.capture?.scheduled?.note || "" },
        { name: "notify", label: "Aviso al cliente", type: "select", options: [["si", "Sí, que Mia le avise por WhatsApp"], ["no", "No avisar (ya se lo dije yo)"]], value: "si" },
      ], confirm: "Agendar", area: "captura" });
      if (data) done = await post("capture/schedule", { date: data.date, note: data.note, notify_customer: data.notify !== "no" }, "Alta agendada");
      break;
    }
    case "capture-resume": {
      const data = await ask({ title: "Quitar la fecha agendada", text: `El alta estaba agendada para el ${esc(shortDay(sale.capture?.scheduled?.date))}. Al quitarla, el tiempo de Captura empieza a contar desde ahora.`, confirm: "Quitar fecha", area: "captura" });
      if (data) done = await post("capture/resume", {}, "Fecha quitada: el tiempo ya cuenta");
      break;
    }
    case "capture-curp": {
      const data = await ask({ title: "Registrar CURP", text: "Escribe la CURP del titular (por ejemplo, la que viene en la foto que mandó el cliente).", fields: [{ name: "curp", label: "CURP (18 caracteres)", required: true, pattern: "[A-Za-z]{4}[0-9]{6}[HMhm][A-Za-z]{5}[A-Za-z0-9][0-9]", mono: true, value: sale.customer?.curp || "" }], confirm: "Registrar CURP", area });
      if (data) done = await post("capture/curp", { curp: data.curp, source: "registrada_por_captura" }, "CURP registrada");
      break;
    }
    case "capture-nss": {
      const data = await ask({ title: "Registrar NSS", text: "Escribe el NSS localizado para este cliente.", fields: [{ name: "nss", label: "NSS (11 dígitos)", required: true, pattern: "[0-9 -]{11,15}", mono: true, value: sale.customer?.nss || "" }], confirm: "Registrar NSS", area });
      if (data) done = await post("capture/nss", { nss: data.nss, source: "localizado_por_captura" }, "NSS registrado");
      break;
    }
    case "validation-correction-capture":
    case "validation-correction-customer": {
      const customer = action.endsWith("customer");
      const data = await ask({ title: customer ? "Pedir corrección al cliente" : "Pedir corrección a Captura", text: customer ? "Mia enviará este motivo al cliente por WhatsApp y el expediente regresa a Captura." : "El expediente regresa a Captura con este motivo.", fields: [{ name: "reason", label: "¿Qué hay que corregir?", type: "textarea", required: true }], confirm: "Enviar corrección", area });
      if (data) done = await post("validation/correction", { target: customer ? "customer" : "capture", reason: data.reason }, "Corrección solicitada");
      break;
    }
    case "validation-reject": {
      const data = await ask({ title: "Rechazar validación", fields: [{ name: "reason", label: "Motivo del rechazo", type: "textarea", required: true }], confirm: "Rechazar", danger: true, area });
      if (data) done = await post("validation/reject", data, "Validación rechazada");
      break;
    }
    case "validation-reopen": done = await post("validation/reopen", {}, "Validación reabierta"); break;
    case "validity-confirm": {
      let file;
      try { file = await readFileBase64(".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"); } catch (error) { toast(error.message, "bad"); break; }
      if (!file) break;
      const ok = await ask({ title: "Confirmar vigencia", text: `Se enviará <strong>${esc(file.name)}</strong> al cliente junto con el aviso de vigencia.`, confirm: "Confirmar y enviar", area });
      if (ok) done = await post("validity/confirm", { document_name: file.name, document_content_type: file.type || "application/pdf", document_base64: file.base64 }, "Vigencia confirmada: pasa a Cobranza");
      break;
    }
    case "validity-issue": {
      const data = await ask({ title: "Reportar incidencia de vigencia", fields: [{ name: "reason", label: "Describe la incidencia", type: "textarea", required: true }], confirm: "Reportar", danger: true, area });
      if (data) done = await post("validity/issue", data, "Incidencia registrada");
      break;
    }
    case "validity-reopen": done = await post("validity/reopen", {}, "Vigencia reabierta"); break;
    case "validity-drop": {
      const data = await ask({ title: "Dar de baja el expediente", text: "El expediente pasa a Cancelados con este motivo y sale de las colas de trabajo; no genera adeudo. Si el cliente vuelve a escribir, Mia lo atiende como a un prospecto nuevo. Supervisión puede reactivarlo después.", fields: [{ name: "reason", label: "Motivo de la baja", type: "textarea", required: true }], confirm: "Dar de baja", danger: true, area });
      if (data) done = await post("validity/drop", data, "Expediente dado de baja");
      break;
    }
    case "payment-request": {
      const configured = state.me.accounts_image_configured;
      const options = configured ? [["default", "Usar la imagen de cuentas configurada"], ["upload", "Subir otra imagen"]] : [["upload", "Subir imagen de cuentas"]];
      const data = await ask({ title: "Solicitar pago", text: `Mia enviará las cuentas al cliente y le indicará que el pago de <strong>${money(sale.sale?.precio)}</strong> debe cubrirse hoy.`, fields: [{ name: "source", label: "Imagen de cuentas", type: "select", options, value: options[0][0] }, { name: "method", label: "Método de pago (opcional)", placeholder: "Transferencia, depósito…" }], confirm: "Continuar", area });
      if (!data) break;
      let body = { method: data.method || undefined };
      if (data.source === "upload") {
        let file;
        try { file = await readFileBase64(".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"); } catch (error) { toast(error.message, "bad"); break; }
        if (!file) break;
        body = { ...body, accounts_image_name: file.name, accounts_image_content_type: file.type || "image/jpeg", accounts_image_base64: file.base64 };
      }
      done = await post("payment/request", body, "Pago solicitado al cliente");
      break;
    }
    case "payment-receive": {
      const data = await ask({ title: "Registrar comprobante", text: "Usa esto si el cliente envió el comprobante por otro medio. Los que llegan por WhatsApp se registran solos.", fields: [{ name: "proof_name", label: "Nombre o descripción del comprobante", required: true, value: "comprobante.pdf" }, { name: "reference", label: "Referencia bancaria (opcional)", mono: true }], confirm: "Registrar", area });
      if (data) done = await post("payment/receive", data, "Comprobante registrado");
      break;
    }
    case "billing-remind": {
      const b = sale.billing || {};
      const templates = Object.entries(state.me.reminder_templates || {});
      const data = await ask({ title: "Recordar pago", text: `Próximo pago: <strong>${esc(dateOnly(b.next_due + "T12:00:00"))}</strong> por <strong>${money(b.amount)}</strong>. Si el cliente escribió en las últimas 24 h, Mia le manda un mensaje con el monto y la fecha. Si no, WhatsApp solo deja mandar una plantilla aprobada: elige cuál (se usa solo en ese caso).`, fields: [{ name: "template", label: "Plantilla (si pasaron más de 24 h)", type: "select", value: "seguimientocobro1", options: templates }], confirm: "Mandar recordatorio", area });
      if (data) done = await post("billing/remind", data, "Recordatorio enviado");
      break;
    }
    case "billing-message": {
      const data = await ask({ title: "Mandar mensaje como Mia", text: "El mensaje le llega al cliente por WhatsApp desde la cuenta de Mia, y Mia lo toma en cuenta para lo que conteste después. Solo se puede si el cliente escribió en las últimas 24 h; si no, usa <strong>Recordar pago</strong> (plantilla).", fields: [{ name: "text", label: "Mensaje", type: "textarea", required: true }], confirm: "Enviar", area });
      if (data && String(data.text || "").trim()) done = await post("billing/message", { text: data.text }, "Mensaje enviado");
      break;
    }
    case "billing-payment": {
      const b = sale.billing || {};
      const data = await ask({ title: "Registrar pago del mes", text: `Pago del <strong>${esc(dateOnly(b.next_due + "T12:00:00"))}</strong>. Al registrarlo, la próxima fecha pasa al mes siguiente.`, fields: [{ name: "proof_name", label: "Comprobante (nombre o descripción)", required: true, placeholder: "Ej. transferencia BBVA" }, { name: "reference", label: "Referencia (opcional)" }, { name: "amount", label: "Monto", type: "number", value: String(b.amount || "") }], confirm: "Registrar pago", area });
      if (data) done = await post("billing/payment", data, "Pago del mes registrado");
      break;
    }
    case "billing-day": {
      // 14-dic: también el mes del próximo pago (desde 2 meses antes hasta 12 después del actual).
      const b = sale.billing || {};
      const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
      const [cy, cm] = String(b.next_due || new Date().toISOString().slice(0, 10)).split("-").map(Number);
      const monthOptions = [];
      for (let n = -2; n <= 12; n += 1) {
        const index = cy * 12 + (cm - 1) + n, y = Math.floor(index / 12), m = (index % 12) + 1;
        monthOptions.push([`${y}-${String(m).padStart(2, "0")}`, `${MONTHS[m - 1]} ${y}`]);
      }
      const current = `${cy}-${String(cm).padStart(2, "0")}`;
      const data = await ask({ title: "Cambiar fecha de pago", text: `Próximo pago actual: <strong>${esc(b.next_due ? dateOnly(b.next_due + "T12:00:00") : "sin fecha")}</strong>. Elige el día y el mes del próximo pago; los siguientes meses se cobran el mismo día. Si el mes es más corto (por ejemplo, 31 en febrero), se toma el último día.`, fields: [{ name: "day", label: "Día del mes (1 a 31)", type: "number", required: true, value: String(b.due_day || "") }, { name: "month", label: "Mes del próximo pago", type: "select", required: true, value: current, options: monthOptions }], confirm: "Guardar", area });
      if (data) done = await post("billing/day", { day: Number(data.day), month: data.month }, "Fecha de pago actualizada");
      break;
    }
    case "billing-intervene": {
      const owner = sale.billing?.chat_owner;
      const ok = await ask({ title: "Intervenir chat", text: `La conversación de este cliente se te asigna en Chatwoot para que le des seguimiento y puedas mandarle plantillas desde ahí (fuera de las 24 horas solo se puede escribir con plantilla).${owner ? `<br><br>Último en intervenir: ${esc(owner.name || owner.username)} · ${esc(dateTime(owner.at))}.` : ""}`, fields: [], confirm: "Asignármelo", area });
      if (ok) {
        done = await post("billing/intervene", {}, "Chat asignado a ti en Chatwoot");
        if (done?.chatwoot_url) window.open(done.chatwoot_url, "_blank", "noopener");
      }
      break;
    }
    case "billing-service": {
      const prev = sale.billing?.service ? `<br><br>Último envío: ${esc(dateTime(sale.billing.service.sent_at))} por ${esc(sale.billing.service.sent_by || "—")} · “${esc(sale.billing.service.reason)}”.` : "";
      const data = await ask({ title: "Pasar a Atención a Clientes (llamada)", text: `Para casos especializados en los que hay que llamarle al cliente. Se abre un caso en Atención a Clientes, se asigna por turnos a una persona y la conversación pasa a ella en Chatwoot. El cliente sigue en Clientes y su fecha de pago no cambia.${prev}`, fields: [{ name: "reason", label: "¿Qué hay que resolver en la llamada?", type: "textarea", required: true, placeholder: "Ej. tiene semanas duplicadas y quiere que le expliquen cómo queda su pensión" }], confirm: "Pasar a Atención", area });
      if (data && String(data.reason || "").trim()) done = await post("billing/service", { reason: data.reason }, "Caso enviado a Atención a Clientes");
      break;
    }
    case "billing-assign": {
      let people = [];
      try { people = (await api("/operations/api/people?area=clientes")).items || []; } catch {}
      const data = await ask({ title: "Cambiar responsable", fields: [{ name: "username", label: "Responsable", type: "select", value: sale.billing?.assignee?.username || "", options: [["", "Sin asignar"], ...people.map(u => [u.username, u.name])] }], confirm: "Guardar", area });
      if (data) done = await post("billing/assign", data, "Responsable actualizado");
      break;
    }
    case "payment-validate": {
      const ok = await ask({ title: "Validar pago y cerrar", text: "Confirma que el pago se reflejó. El expediente se cierra y la conversación pasa a Atención a Clientes.", confirm: "Validar y cerrar", area });
      if (ok) done = await post("payment/validate", {}, "Pago validado: expediente completado");
      break;
    }
    case "payment-issue": {
      const data = await ask({ title: "Reportar incidencia de pago", fields: [{ name: "reason", label: "Describe la incidencia", type: "textarea", required: true }], confirm: "Reportar", danger: true, area });
      if (data) done = await post("payment/issue", data, "Incidencia registrada");
      break;
    }
    case "payment-reopen": done = await post("payment/reopen", {}, "Pago reabierto"); break;
    case "sup-assign": {
      const workArea = QUEUE_AREA[sale.queue];
      const people = await run(() => api(`/operations/api/people?area=${encodeURIComponent(workArea)}`));
      if (!people) break;
      const options = [["", "Sin responsable"], ...people.items.map(person => [person.username, person.name])];
      const data = await ask({ title: "Asignar expediente", text: people.items.length ? "" : "No hay personas activas en esta área. Agrégalas desde Admin.", fields: [{ name: "username", label: "Responsable", type: "select", options, value: sale.assignee?.username || "" }], confirm: "Asignar", area: "supervision" });
      if (data) done = await post("supervision/assign", { username: data.username || null }, "Responsable actualizado");
      break;
    }
    case "sup-return": {
      const targets = Object.entries(state.me.return_targets || {}).filter(([queue]) => queue !== sale.queue || sale.queue === "cancelled");
      const data = await ask({ title: sale.queue === "cancelled" ? "Reactivar expediente" : "Regresar expediente", text: "Todo lo posterior a esa etapa se reinicia y el expediente vuelve a pasar por sus revisiones.", fields: [{ name: "target", label: "Llevar a", type: "select", options: targets, value: targets[0]?.[0] }, { name: "reason", label: "Motivo", type: "textarea", required: true }], confirm: sale.queue === "cancelled" ? "Reactivar" : "Regresar", area: "supervision" });
      if (data) done = await post("supervision/return", data, "Expediente movido");
      break;
    }
    case "sup-plan": {
      const current = sale.sale?.plan;
      const options = [["plan_1", "Plan 1 · $1,100 MXN mensuales"], ["plan_2", "Plan 2 · $1,500 MXN mensuales"]].filter(([value]) => value !== current);
      const paymentNote = sale.payment?.requested ? " Ya se pidió el pago: el monto se actualiza al precio del nuevo plan." : "";
      const data = await ask({ title: "Cambiar plan", text: `Plan actual: ${esc(planLabel(current))}.${paymentNote}`, fields: [{ name: "plan", label: "Nuevo plan", type: "select", options, value: options[0][0] }, { name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. el cliente pidió cambiar al Plan 1 por teléfono" }, { name: "notify", label: "Aviso al cliente", type: "checkboxes", options: [["yes", "Avisar al cliente por WhatsApp"]], value: ["yes"] }], confirm: "Cambiar plan", area: "supervision" });
      if (data) done = await post("supervision/plan", { plan: data.plan, reason: data.reason, notify_customer: (data.notify || []).includes("yes") }, "Plan actualizado");
      break;
    }
    case "sup-drop": {
      const monthly = Number(sale.sale?.precio || { plan_1: 1100, plan_2: 1500 }[sale.sale?.plan] || 0);
      const data = await ask({ title: "Dar de baja por falta de pago", text: `El expediente se guarda en "Bajas por falta de pago" con su adeudo. Si el cliente vuelve a escribir, Mia lo reconoce, le pide cubrir lo que no pagó y avisa a Cobranza. Mensualidad: ${esc(money(monthly))}.`, fields: [{ name: "months", label: "Meses sin pagar", type: "number", value: "1", required: true }, { name: "amount", label: "Monto del adeudo (vacío = mensualidad × meses)", type: "number" }, { name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. no pagó la mensualidad de octubre" }], confirm: "Dar de baja", danger: true, area: "supervision" });
      if (data) done = await post("supervision/drop", data, "Cliente dado de baja por falta de pago");
      break;
    }
    case "sup-reactivate": {
      const data = await ask({ title: "Reactivar cliente", text: `Confirma que el cliente ya cubrió su adeudo de ${esc(money(sale.debt?.amount))}. El expediente regresa a donde estaba y Mia le avisa que quedó reactivado.`, fields: [{ name: "notes", label: "Nota (referencia del pago, etc.)", type: "textarea" }], confirm: "Reactivar", area: "supervision" });
      if (data) done = await post("supervision/reactivate", data, "Cliente reactivado");
      break;
    }
    case "sup-cancel": {
      const data = await ask({ title: "Cancelar expediente", text: "El expediente pasa a Cancelados y sale de las colas de trabajo. Si el cliente vuelve a escribir, Mia lo atiende como a un prospecto nuevo. Supervisión puede reactivarlo después.", fields: [{ name: "reason", label: "Motivo de la cancelación", type: "textarea", required: true }], confirm: "Cancelar expediente", danger: true, area: "supervision" });
      if (data) done = await post("supervision/cancel", data, "Expediente cancelado");
      break;
    }
  }
  if (done) await refreshAfterChange(done.sale);
}

async function refreshAfterChange(updated) {
  await loadSales();
  updateNavCounts();
  if (updated && state.saleId === updated.sale_id) {
    const stillVisible = state.me.visible_queues.includes(updated.queue);
    if (stillVisible) await openSale(updated.sale_id, { push: false });
    else closePanel();
  }
  await renderView();
  markCurrentRow();
}

async function toggleCheck(key, checked) {
  const sale = state.sale;
  const done = await run(() => api(`/operations/api/sales/${encodeURIComponent(sale.sale_id)}/validation/check`, { method: "POST", body: { key, checked } }));
  if (done) {
    if (done.sale.queue !== sale.queue) toast("Validación aprobada: pasa a Vigencia");
    await refreshAfterChange(done.sale);
  } else {
    renderPanel();
  }
}

// ── Supervisión ────────────────────────────────────────────────────────
async function renderSupervision(view) {
  view.style.setProperty("--area", areaVar("supervision"));
  view.innerHTML = `${pageHead("supervision", "Supervisión", AREA_INTRO.supervision)}<div class="empty">Cargando tablero…</div>`;
  const overview = await run(() => api(`/operations/api/supervision/overview?from=${state.range.from}&to=${state.range.to}`));
  if (!overview) return;
  state.overview = overview;
  drawSupervision(view);
}

function drawSupervision(view) {
  const o = state.overview;
  const flow = o.flow.map(step => `<button class="flow-step" style="--area:${areaVar(step.area)}" data-flow="${step.queue}">
      <h3>${esc(step.label)}</h3>
      <div class="big">${step.total}</div>
      <ul>
        <li class="${step.overdue ? "bad" : ""}">${plural(step.overdue, "atrasado", "atrasados")}${step.limit_hours ? ` (más de ${duration(step.limit_hours)})` : ""}</li>
        ${step.issues ? `<li class="bad">${step.issues} con incidencia</li>` : ""}
        ${step.warning ? `<li class="warn">${step.warning} por vencer</li>` : ""}
        <li>${step.unassigned} sin responsable</li>
        ${step.total ? `<li>El más antiguo: ${duration(step.oldest_hours)}</li>` : ""}
      </ul>
    </button>`).join("");

  const alerts = o.alerts.length
    ? `<div class="table-wrap"><table class="table"><thead><tr><th>Expediente</th><th>Área</th><th class="num">Tiempo</th><th class="wide-only">Responsable</th></tr></thead><tbody>${o.alerts.slice(0, 15).map(alert => `<tr>
        <td><a href="#" data-sale-link="${esc(alert.sale_id)}">${esc(alert.customer || "Cliente sin nombre")}</a><br><small class="mono muted">${esc(alert.sale_id)}</small></td>
        <td><span class="tag area" style="--area:${areaVar(QUEUE_AREA[alert.queue])}">${esc(alert.queue_label)}</span>${alert.urgency === "issue" ? `<br><small class="muted">${esc(statusLabel(alert.status))}</small>` : ""}</td>
        <td class="num"><strong style="color:var(--danger)">${duration(alert.hours)}</strong>${alert.limit_hours ? `<br><small class="muted">límite ${duration(alert.limit_hours)}</small>` : ""}</td>
        <td class="wide-only">${alert.assignee ? esc(alert.assignee.name) : '<span class="muted">Sin asignar</span>'}</td>
      </tr>`).join("")}</tbody></table></div>${o.alerts.length > 15 ? `<p class="muted">y ${o.alerts.length - 15} más en la lista de abajo.</p>` : ""}`
    : `<div class="empty"><strong>Sin atrasos</strong>Todos los expedientes están dentro de su tiempo objetivo.</div>`;

  const performance = o.performance.length
    ? `<div class="table-wrap"><table class="table"><thead><tr><th>Persona</th><th class="num">Terminados</th><th class="num">Tiempo promedio</th><th class="wide-only">Detalle</th></tr></thead><tbody>${o.performance.map(person => `<tr>
        <td><strong>${esc(person.name)}</strong><br><span class="chips">${person.areas.map(area => `<span class="tag area" style="--area:${areaVar(area)}">${esc(AREA_LABELS[area] || area)}</span>`).join("")}</span></td>
        <td class="num"><strong>${person.total}</strong></td>
        <td class="num">${person.avg_hours == null ? "—" : duration(person.avg_hours)}</td>
        <td class="wide-only"><small>${Object.entries(person.by_event).map(([type, count]) => `${esc(o.performance_events[type]?.label || type)}: ${count}`).join("<br>")}</small></td>
      </tr>`).join("")}</tbody></table></div>`
    : `<div class="empty"><strong>Sin actividad en el periodo</strong>Cambia las fechas para ver otro rango.</div>`;

  const queueOptions = [["active", "Activos"], ["capture", "Captura"], ["validation", "Validación"], ["validity", "Vigencia"], ["payment", "Cobranza"], ["completed", "Completados"], ["cancelled", "Cancelados"], ["dropped", "Bajas por falta de pago"]];
  const search = state.filter.search.toLowerCase();
  const list = state.sales.filter(sale => (state.filter.queue === "active" ? !["completed", "cancelled", "dropped"].includes(sale.queue) : sale.queue === state.filter.queue))
    .filter(sale => !search || [sale.sale_id, sale.customer?.nombre, sale.customer?.telefono, sale.customer?.curp, sale.customer?.nss, sale.conversation_id].some(value => String(value || "").toLowerCase().includes(search)))
    .sort(["completed", "cancelled", "dropped"].includes(state.filter.queue) ? (a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) : byUrgency);

  setViewHtml(view, `
    ${pageHead("supervision", "Supervisión", AREA_INTRO.supervision, `<form class="range" id="range-form">
      <label class="field"><span>Desde</span><input class="input" type="date" name="from" value="${esc(state.range.from)}"></label>
      <label class="field"><span>Hasta</span><input class="input" type="date" name="to" value="${esc(state.range.to)}"></label>
      <button class="btn">Aplicar</button>
    </form>`)}
    <p class="muted" style="margin:-6px 0 14px">${plural(o.totals.active, "expediente activo", "expedientes activos")}. En el periodo: ${plural(o.totals.completed_in_range, "completado", "completados")} y ${plural(o.totals.cancelled_in_range, "cancelado", "cancelados")}.</p>
    <div class="flow">${flow}</div>
    <div class="grid-2">
      <div class="block"><h2>Atrasos e incidencias</h2><p>Expedientes que pasaron su tiempo objetivo o tienen una incidencia abierta.</p>${alerts}</div>
      <div class="block"><h2>Desempeño por persona</h2><p>Trabajo terminado en el periodo y tiempo promedio desde que el expediente llegó al área.</p>${performance}</div>
    </div>
    <div class="section-gap">
      <div class="toolbar">
        ${segmented("queue", state.filter.queue, queueOptions)}
        <input class="input" type="search" placeholder="Buscar nombre, folio, CURP, NSS" value="${esc(state.filter.search)}" data-search aria-label="Buscar expedientes">
      </div>
      <div class="queue" role="table" aria-label="Todos los expedientes">${list.length ? saleRows(list, { showArea: true }) : `<div class="empty"><strong>Sin expedientes</strong>No hay expedientes con estos filtros.</div>`}</div>
    </div>`);
  document.getElementById("range-form").addEventListener("submit", async event => {
    event.preventDefault();
    state.range = { from: event.target.from.value, to: event.target.to.value };
    await renderSupervision(view);
  });
}

// ── Admin ──────────────────────────────────────────────────────────────
async function renderAdmin(view) {
  view.style.setProperty("--area", areaVar("admin"));
  const tabs = [["users", "Usuarios"], ["audit", "Bitácora"], ["settings", "Configuración"], ["outreach", "Envíos"]];
  if (state.me.can.lab) tabs.push(["lab", "Laboratorio"]);
  // 17-nov: la versión ya no se muestra en el menú; solo aquí en Admin, para comprobar que el despliegue quedó.
  view.innerHTML = `${pageHead("admin", "Admin", AREA_INTRO.admin, state.me.build ? `<p class="muted small" style="margin:0">Versión desplegada: ${esc(state.me.build)}</p>` : "")}
    <div class="subnav" role="tablist">${tabs.map(([key, label]) => `<button role="tab" data-admin-tab="${key}" aria-selected="${state.adminTab === key}">${esc(label)}</button>`).join("")}</div>
    <div id="admin-body"><div class="empty">Cargando…</div></div>`;
  const body = document.getElementById("admin-body");
  if (state.adminTab === "users") return renderUsers(body);
  if (state.adminTab === "audit") return renderAudit(body);
  if (state.adminTab === "settings") return renderSettings(body);
  if (state.adminTab === "lab") return renderLab(body);
  if (state.adminTab === "outreach") return renderOutreach(body);
}

// 16-dic: Envíos a números nuevos. Mia manda la plantilla nuevaconversacion y, cuando contestan, sigue la venta.
const OUTREACH_STATUS = { active: "Enviando", paused: "En pausa", cancelled: "Cancelado", done: "Terminado" };
const OUTREACH_ITEM = { pending: "Pendiente", sent: "Enviado", existing: "Ya tenía conversación", failed: "Error" };
async function renderOutreach(body) {
  const data = await run(() => api("/operations/api/admin/outreach"));
  if (!data) { body.innerHTML = `<div class="empty">No se pudieron cargar los envíos.</div>`; return; }
  const rows = data.campaigns.map(c => {
    const s = c.summary;
    const actions = [
      c.status === "active" ? `<button class="btn" data-outreach-act="pause" data-id="${esc(c.id)}">Pausar</button>` : "",
      c.status === "paused" ? `<button class="btn" data-outreach-act="resume" data-id="${esc(c.id)}">Reanudar</button>` : "",
      ["active", "paused"].includes(c.status) ? `<button class="btn danger" data-outreach-act="cancel" data-id="${esc(c.id)}">Cancelar</button>` : "",
    ].join(" ");
    // 18-dic: los que respondieron van primero, con la hora y su primer mensaje.
    const ordered = [...c.items].sort((a, b) => (b.replied ? 1 : 0) - (a.replied ? 1 : 0) || (a.replied ? String(a.replied_at).localeCompare(String(b.replied_at)) : 0));
    const itemRow = i => `<tr data-replied="${i.replied ? "1" : "0"}"><td class="mono">${esc(i.phone10)}</td><td>${esc(i.name || "")}</td><td>${i.replied ? `<span class="tag ok">Respondió</span> <span class="muted small">${esc(dateTime(i.replied_at))}</span>${i.reply_text ? `<div class="small">“${esc(i.reply_text)}”</div>` : ""}` : esc(OUTREACH_ITEM[i.status] || i.status)}${i.error ? `<div class="muted small">${esc(i.error)}</div>` : ""}</td><td>${i.chatwoot_url ? `<a href="${esc(i.chatwoot_url)}" target="_blank" rel="noopener">Chat ${esc(i.conversation_id)}</a>` : ""}</td></tr>`;
    const items = ordered.map(itemRow).join("");
    return `<div class="block" style="margin-top:12px">
      <div class="toolbar" style="margin:0;justify-content:space-between"><div><strong>${esc(c.name)}</strong> <span class="tag">${esc(OUTREACH_STATUS[c.status] || c.status)}</span>
        <div class="muted small">${esc(c.id)} · ${esc(dateTime(c.created_at))}${c.created_by ? ` · ${esc(c.created_by)}` : ""} · ${esc(c.per_hour)} por hora</div></div><div>${actions}</div></div>
      ${c.last_error ? `<div class="notice bad" style="margin-top:8px">${esc(c.last_error)}</div>` : ""}
      <table class="table" aria-label="Resumen del envío ${esc(c.name)}" style="margin-top:8px"><thead><tr><th>Enviados</th><th>Respondieron</th><th>Pendientes</th><th>Ya tenían conversación</th><th>Con error</th><th>No válidos</th></tr></thead>
        <tbody><tr><td>${s.sent} de ${s.total}</td><td><strong>${s.replied}</strong></td><td>${s.pending}</td><td>${s.existing}</td><td>${s.failed}</td><td>${s.invalid}${s.duplicates ? ` (+${s.duplicates} repetidos)` : ""}</td></tr></tbody></table>
      <details style="margin-top:8px"${s.replied ? " open" : ""}><summary>Ver números</summary>${s.replied ? `<label class="small" style="display:block;margin:6px 0"><input type="checkbox" data-outreach-only-replied> Solo los que respondieron (${s.replied})</label>` : ""}<table class="table"><thead><tr><th>Número</th><th>Nombre</th><th>Estado</th><th>Conversación</th></tr></thead><tbody>${items}</tbody></table></details>
    </div>`;
  }).join("");
  body.innerHTML = `<div class="block" style="max-width:760px">
      <h2>Mandar plantilla a números nuevos</h2>
      <p>Mia crea la conversación en Chatwoot, manda la plantilla <strong>${esc(data.template.name)}</strong> y, cuando el cliente contesta, sigue con la venta. Envía de ${esc(data.window)}, al ritmo que elijas. A quien ya tiene conversación no se le manda nada, y quien no contesta no recibe nada más.</p>
      <div class="notice" style="margin:8px 0">${esc(data.template.text)}</div>
      <form id="outreach-form">
        <label class="field"><span>Nombre del envío</span><input class="input" name="name" maxlength="80" placeholder="Ej. Base diciembre"></label>
        <label class="field"><span>Números: uno por línea, 10 dígitos (puede llevar +52). Nombre opcional después de una coma.</span><textarea class="input mono" name="numbers" rows="8" required placeholder="5512345678&#10;5598765432, Rosa"></textarea></label>
        <label class="field" style="max-width:220px"><span>¿Cuántos por hora?</span><select class="input" name="per_hour">${[10, 20, 30, 50, 100].map(n => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} por hora</option>`).join("")}</select></label>
        <button class="btn primary" style="--area:${areaVar("admin")};margin-top:8px">Revisar y enviar</button>
      </form>
      ${data.prefix ? `<p class="muted small" style="margin-top:8px">Formato de celulares: ${esc(data.prefix)} + 10 dígitos, igual que los contactos que ya existen en Chatwoot.</p>` : ""}
    </div>
    <h2 style="margin-top:20px">Envíos</h2>
    ${rows || `<div class="empty">Todavía no hay envíos.</div>`}`;
  document.getElementById("outreach-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const payload = { name: form.name.value, numbers: form.numbers.value, per_hour: Number(form.per_hour.value) };
    const check = await run(() => api("/operations/api/admin/outreach/preview", { method: "POST", body: { numbers: payload.numbers } }));
    if (!check) return;
    if (!check.valid) return toast("La lista no tiene números válidos", "bad");
    const hours = Math.ceil(check.valid / payload.per_hour);
    const ok = await ask({ title: `Mandar plantilla a ${check.valid} números`, text: `Se mandará <strong>${esc(data.template.name)}</strong> a ${check.valid} números, ${payload.per_hour} por hora (unas ${hours} h de envío, de ${esc(data.window)}).${check.invalid.length ? `<br>No válidos (no se mandan): ${check.invalid.length}: <span class="mono">${esc(check.invalid.slice(0, 10).join(", "))}${check.invalid.length > 10 ? "…" : ""}</span>` : ""}${check.duplicates ? `<br>Repetidos: ${check.duplicates}.` : ""}`, confirm: "Enviar", area: "admin" });
    if (!ok) return;
    const done = await run(() => api("/operations/api/admin/outreach", { method: "POST", body: payload }), "Envío creado");
    if (done) renderOutreach(body);
  });
  body.querySelectorAll("[data-outreach-only-replied]").forEach(box => box.addEventListener("change", () => {
    box.closest("details").querySelectorAll("tr[data-replied]").forEach(row => { row.hidden = box.checked && row.dataset.replied !== "1"; });
  }));
  body.querySelectorAll("[data-outreach-act]").forEach(button => button.addEventListener("click", async () => {
    const act = button.dataset.outreachAct;
    if (act === "cancel" && !(await ask({ title: "Cancelar envío", text: "Los números pendientes ya no recibirán la plantilla. Los ya enviados siguen con Mia.", confirm: "Cancelar envío", area: "admin" }))) return;
    const done = await run(() => api(`/operations/api/admin/outreach/${encodeURIComponent(button.dataset.id)}/${act}`, { method: "POST" }), { pause: "Envío en pausa", resume: "Envío reanudado", cancel: "Envío cancelado" }[act]);
    if (done) renderOutreach(body);
  }));
}

function areaChips(keys) {
  return `<span class="chips">${keys.map(key => `<span class="tag area" style="--area:${areaVar(key)}">${esc(AREA_LABELS[key] || key)}</span>`).join("")}</span>`;
}

async function renderUsers(body) {
  const result = await run(() => api("/operations/api/admin/users"));
  if (!result) return;
  state.admin.users = result.items;
  state.admin.areas = result.areas;
  const rows = result.items.map(user => `<tr>
      <td><strong>${esc(user.name)}</strong><br><small class="mono muted">${esc(user.username)}</small></td>
      <td>${areaChips(user.areas)}</td>
      <td>${user.active ? '<span class="tag ok">Activo</span>' : '<span class="tag bad">Inactivo</span>'}</td>
      <td>${esc(dateTime(user.last_login_at))}</td>
      <td><div class="actions">
        <button class="btn small" data-user-act="edit" data-user="${esc(user.username)}">Editar</button>
        <button class="btn small" data-user-act="password" data-user="${esc(user.username)}">Nueva contraseña</button>
        <button class="btn small ${user.active ? "danger" : ""}" data-user-act="toggle" data-user="${esc(user.username)}">${user.active ? "Desactivar" : "Activar"}</button>
      </div></td>
    </tr>`).join("");
  body.innerHTML = `<div class="block">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <div><h2 style="margin:0;font-size:18px">Personas con acceso</h2><p class="muted" style="margin:2px 0 0;font-size:14px">Cada persona solo ve las áreas que tenga asignadas. Admin incluye todas.</p></div>
        <button class="btn primary" style="--area:${areaVar("admin")}" data-user-act="create">Agregar persona</button>
      </div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Persona</th><th>Áreas</th><th>Estado</th><th>Último acceso</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
}

function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map(byte => chars[byte % chars.length]).join("");
}

async function userAction(action, username) {
  const areaOptions = (state.admin.areas || []).map(area => [area.key, area.label]);
  const user = state.admin.users.find(item => item.username === username);
  let done = null;
  if (action === "create") {
    const password = randomPassword();
    const data = await ask({ title: "Agregar persona", fields: [
      { name: "name", label: "Nombre completo", required: true },
      { name: "username", label: "Usuario", required: true, placeholder: "ej. ana.lopez", help: "Minúsculas, números, punto o guion. Lo usará para iniciar sesión." },
      { name: "areas", label: "Áreas", type: "checkboxes", options: areaOptions },
      { name: "chatwoot_agent_id", label: "ID de Chatwoot (opcional)", placeholder: "ej. 31", help: "Necesario en Atención a Clientes para asignarle las conversaciones en Chatwoot." },
      { name: "password", label: "Contraseña temporal", required: true, minlength: 10, value: password, mono: true, help: "Compártela por un medio privado; la persona puede cambiarla después." },
    ], confirm: "Agregar", area: "admin" });
    if (data) done = await run(() => api("/operations/api/admin/users", { method: "POST", body: data }), `${data.name} agregado`);
  }
  if (action === "edit" && user) {
    const data = await ask({ title: `Editar a ${user.name}`, fields: [
      { name: "name", label: "Nombre completo", required: true, value: user.name },
      { name: "areas", label: "Áreas", type: "checkboxes", options: areaOptions, value: user.areas },
      { name: "chatwoot_agent_id", label: "ID de Chatwoot (opcional)", value: user.chatwoot_agent_id ?? "", help: "Necesario en Atención a Clientes para asignarle las conversaciones en Chatwoot." },
    ], confirm: "Guardar cambios", area: "admin" });
    if (data) done = await run(() => api(`/operations/api/admin/users/${encodeURIComponent(username)}`, { method: "PATCH", body: data }), "Cambios guardados");
  }
  if (action === "password" && user) {
    const data = await ask({ title: `Nueva contraseña para ${user.name}`, text: "Se cerrarán sus sesiones abiertas.", fields: [{ name: "password", label: "Contraseña temporal", required: true, minlength: 10, value: randomPassword(), mono: true }], confirm: "Guardar contraseña", area: "admin" });
    if (data) done = await run(() => api(`/operations/api/admin/users/${encodeURIComponent(username)}/password`, { method: "POST", body: data }), "Contraseña actualizada");
  }
  if (action === "toggle" && user) {
    const activate = !user.active;
    const ok = await ask({ title: `${activate ? "Activar" : "Desactivar"} a ${user.name}`, text: activate ? "Podrá volver a iniciar sesión." : "No podrá iniciar sesión y sus sesiones abiertas se cerrarán. Sus movimientos se conservan en la bitácora.", confirm: activate ? "Activar" : "Desactivar", danger: !activate, area: "admin" });
    if (ok) done = await run(() => api(`/operations/api/admin/users/${encodeURIComponent(username)}`, { method: "PATCH", body: { active: activate } }), activate ? "Usuario activado" : "Usuario desactivado");
  }
  if (done) await renderUsers(document.getElementById("admin-body"));
}

async function renderAudit(body) {
  const f = state.admin.auditFilter;
  const query = new URLSearchParams(Object.entries(f).filter(([, value]) => value));
  const result = await run(() => api(`/operations/api/admin/audit?${query.toString()}`));
  if (!result) return;
  if (!state.admin.users.length) { const users = await run(() => api("/operations/api/admin/users")); if (users) { state.admin.users = users.items; state.admin.areas = users.areas; } }
  const people = [["", "Todas las personas"], ["sistema", "Sistema y Mia"], ...state.admin.users.map(user => [user.username, user.name])];
  const rows = result.items.map(row => {
    const d = row.details || {};
    const detail = d.reason || d.notes || (d.username && row.kind === "admin" ? `Usuario: ${d.username}` : "") || (d.conversation_id ? `Conversación ${d.conversation_id}` : "") || (row.type === "assignment.changed" ? (d.to_name || "Sin responsable") : "") || (d.key ? `${d.key}: ${d.checked ? "sí" : "no"}` : "");
    return `<tr>
      <td><span class="mono">${esc(dateTime(row.at))}</span></td>
      <td>${esc(actorName(row.actor))}</td>
      <td>${esc(EVENT_LABELS[row.type] || row.type)}</td>
      <td>${row.sale_id ? `<a href="#" data-sale-link="${esc(row.sale_id)}" class="mono">${esc(row.sale_id)}</a>${row.customer ? `<br><small class="muted">${esc(row.customer)}</small>` : ""}` : '<span class="muted">—</span>'}</td>
      <td>${esc(detail)}</td>
    </tr>`;
  }).join("");
  body.innerHTML = `<form class="toolbar" id="audit-form">
      <label class="field" style="width:150px"><span>Desde</span><input class="input" type="date" name="from" value="${esc(f.from)}"></label>
      <label class="field" style="width:150px"><span>Hasta</span><input class="input" type="date" name="to" value="${esc(f.to)}"></label>
      <label class="field" style="min-width:200px"><span>Persona</span><select class="select" name="actor">${people.map(([value, label]) => `<option value="${esc(value)}" ${f.actor === value ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></label>
      <label class="field" style="width:200px"><span>Folio</span><input class="input mono" name="sale_id" value="${esc(f.sale_id)}" placeholder="MART-…"></label>
      <button class="btn" style="align-self:end">Filtrar</button>
    </form>
    <div class="block">${result.items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Persona</th><th>Movimiento</th><th>Expediente</th><th>Detalle</th></tr></thead><tbody>${rows}</tbody></table></div>${result.items.length >= 500 ? `<p class="muted">Se muestran los 500 más recientes. Usa los filtros para acotar.</p>` : ""}` : `<div class="empty"><strong>Sin movimientos</strong>No hay registros con estos filtros.</div>`}</div>`;
  document.getElementById("audit-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    state.admin.auditFilter = { from: form.from.value, to: form.to.value, actor: form.actor.value, sale_id: form.sale_id.value.trim() };
    await renderAudit(body);
  });
}

async function renderSettings(body) {
  const settings = await run(() => api("/operations/api/admin/settings"));
  if (!settings) return;
  state.admin.settings = settings;
  const hourFields = [["capture", "Captura", "captura"], ["validation", "Validación", "validacion"], ["validity", "Vigencia", "vigencia"], ["payment", "Cobranza", "cobranza"]];
  const messages = [
    ["capture.completed", "Alta capturada", "Se envía cuando Captura termina el alta."],
    ["validation.correction.requested", "Corrección solicitada al cliente", "{motivo} se reemplaza por lo que escribió Validación."],
    ["validation.approved", "Validación aprobada", "Se envía cuando Validación aprueba el expediente."],
    ["validity.confirmed", "Vigencia confirmada", "Acompaña al documento de vigencia."],
    ["payment.requested", "Solicitud de pago", "Acompaña a la imagen de cuentas. {monto} se reemplaza por el importe del plan."],
    ["payment.received", "Comprobante recibido", "Se envía cuando se registra el comprobante."],
    ["payment.validated", "Pago validado", "Cierra el proceso y pasa la conversación a Atención a Clientes."],
  ];
  const image = settings.accounts_image;
  body.innerHTML = `<form class="settings-grid" id="settings-form">
      <div class="block">
        <h2>Tiempos objetivo por área</h2>
        <p>Horas que un expediente puede estar en cada área antes de marcarse como atrasado.</p>
        <div class="hours">${hourFields.map(([queue, label, area]) => `<label class="field"><span><span class="dot" style="--area:${areaVar(area)};display:inline-block;margin-right:6px"></span>${esc(label)}</span><input class="input" type="number" min="1" max="720" step="0.5" name="hours-${queue}" value="${esc(settings.alert_hours[queue])}" required></label>`).join("")}</div>
      </div>
      <div class="block">
        <h2>Imagen de cuentas para pagos</h2>
        <p>Cobranza la usará por defecto al solicitar un pago. También puede subir otra en cada expediente.</p>
        ${image ? `<img class="image-preview" src="/operations/api/admin/settings/accounts-image?v=${encodeURIComponent(image.updated_at)}" alt="Imagen de cuentas actual"><p class="muted" style="margin:0 0 10px">${esc(image.name)}, actualizada ${esc(dateTime(image.updated_at))} por ${esc(actorName(image.updated_by))}.</p>` : `<p class="notice warn" style="margin:0 0 10px">No hay imagen configurada: Cobranza tendrá que subirla en cada solicitud.</p>`}
        <div class="actions"><button type="button" class="btn" data-settings-act="upload-image">${image ? "Reemplazar imagen" : "Subir imagen"}</button>${image ? `<button type="button" class="btn danger" data-settings-act="remove-image">Quitar imagen</button>` : ""}</div>
      </div>
      <div class="block">
        <h2>Mensajes al cliente</h2>
        <p>Lo que Mia envía por WhatsApp cuando el expediente avanza. Déjalo como está o edítalo; "Restaurar" vuelve al texto original.</p>
        ${messages.map(([key, label, help]) => `<div class="message-edit">
          <header><strong>${esc(label)}</strong><button type="button" class="btn quiet small" data-restore="${esc(key)}">Restaurar</button></header>
          <small>${esc(help)}</small>
          <textarea class="textarea" name="msg-${esc(key)}" rows="${Math.min(12, Math.max(3, Math.ceil(String(settings.customer_messages[key] || settings.default_customer_messages[key] || "").length / 110) + String(settings.customer_messages[key] || settings.default_customer_messages[key] || "").split("\n").length))}">${esc(settings.customer_messages[key] || settings.default_customer_messages[key] || "")}</textarea>
        </div>`).join("")}
      </div>
      <div class="save-bar">${settings.updated_at ? `<span class="muted" style="align-self:center;margin-right:auto">Última modificación: ${esc(dateTime(settings.updated_at))} por ${esc(actorName(settings.updated_by))}</span>` : ""}<button class="btn primary" style="--area:${areaVar("admin")}">Guardar configuración</button></div>
    </form>`;
  const form = document.getElementById("settings-form");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const alert_hours = Object.fromEntries(hourFields.map(([queue]) => [queue, Number(form[`hours-${queue}`].value)]));
    const customer_messages = Object.fromEntries(messages.map(([key]) => [key, form[`msg-${key}`].value]));
    const done = await run(() => api("/operations/api/admin/settings", { method: "PUT", body: { alert_hours, customer_messages } }), "Configuración guardada");
    if (done) { state.me.alert_hours = done.settings.alert_hours; await loadSales(); await renderSettings(body); }
  });
  for (const button of form.querySelectorAll("[data-restore]")) {
    button.addEventListener("click", () => { form[`msg-${button.dataset.restore}`].value = settings.default_customer_messages[button.dataset.restore] || ""; });
  }
}

async function settingsAction(action) {
  const body = document.getElementById("admin-body");
  if (action === "upload-image") {
    let file;
    try { file = await readFileBase64(".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"); } catch (error) { return toast(error.message, "bad"); }
    if (!file) return;
    const done = await run(() => api("/operations/api/admin/settings/accounts-image", { method: "PUT", body: { name: file.name, content_type: file.type, base64: file.base64 } }), "Imagen de cuentas guardada");
    if (done) { state.me.accounts_image_configured = true; await renderSettings(body); }
  }
  if (action === "remove-image") {
    const ok = await ask({ title: "Quitar imagen de cuentas", text: "Cobranza tendrá que subir la imagen en cada solicitud de pago.", confirm: "Quitar imagen", danger: true, area: "admin" });
    if (!ok) return;
    const done = await run(() => api("/operations/api/admin/settings/accounts-image", { method: "DELETE" }), "Imagen quitada");
    if (done) { state.me.accounts_image_configured = false; await renderSettings(body); }
  }
}

function renderLab(body) {
  body.innerHTML = `<div class="block" style="max-width:560px">
      <h2>Reiniciar conversación de prueba</h2>
      <p>Borra solo la memoria NEXT y los expedientes asociados a esa conversación para volver a probar desde cero. No toca Chatwoot ni otras conversaciones.</p>
      <form id="lab-form" class="toolbar" style="margin:0">
        <label class="field" style="flex:1"><span>ID de conversación en Chatwoot</span><input class="input mono" name="conversation" inputmode="numeric" pattern="[0-9]+" required></label>
        <button class="btn danger" style="align-self:end">Reiniciar prueba</button>
      </form>
      <div id="lab-result" style="margin-top:12px"></div>
    </div>`;
  document.getElementById("lab-form").addEventListener("submit", async event => {
    event.preventDefault();
    const id = Number(event.target.conversation.value);
    const data = await ask({ title: `Reiniciar conversación ${id}`, text: `Se borrará la memoria NEXT y los expedientes LAB de esta conversación. Escribe <strong class="mono">RESET ${id}</strong> para confirmar.`, fields: [{ name: "confirm", label: "Confirmación", required: true, mono: true }], confirm: "Reiniciar", danger: true, area: "admin" });
    if (!data) return;
    if (data.confirm !== `RESET ${id}`) return toast(`Escribe exactamente RESET ${id}`, "bad");
    const done = await run(() => api("/operations/api/lab/reset-conversation", { method: "POST", body: { conversation_id: id, confirm: data.confirm } }), `Conversación ${id} reiniciada`);
    if (done) {
      document.getElementById("lab-result").innerHTML = `<div class="notice">Memoria limpia. Expedientes eliminados: ${esc(done.removed_sale_ids.join(", ") || "ninguno")}.</div>`;
      event.target.reset();
      await loadSales();
      updateNavCounts();
    }
  });
}

// ── Tiempo real ────────────────────────────────────────────────────────
const refreshSoon = debounce(async event => {
  if (!state.me) return;
  try {
    await loadSales();
    updateNavCounts();
    try {
      const mia = await api("/operations/api/mia");
      if (mia.paused !== state.me.mia?.paused) { state.me.mia = mia; const box = document.getElementById("mia-status"); if (box) box.outerHTML = miaStatusHtml(); }
    } catch {}
    const panelOpen = Boolean(document.getElementById("panel"));
    if (state.view !== "admin" && !document.querySelector("dialog[open]")) {
      if (state.view === "supervision") {
        const overview = await api(`/operations/api/supervision/overview?from=${state.range.from}&to=${state.range.to}`);
        state.overview = overview;
        drawSupervision(document.getElementById("view"));
      } else {
        const search = document.activeElement?.matches?.("[data-search]");
        if (!search) await renderView();
      }
      markCurrentRow();
    }
    if (panelOpen && state.saleId && event?.sale_id === state.saleId && !document.querySelector("dialog[open]")) {
      if (state.sales.some(sale => sale.sale_id === state.saleId)) await openSale(state.saleId, { push: false });
      else closePanel();
    }
  } catch {}
}, 500);

function startEvents() {
  stopEvents();
  const source = new EventSource("/operations/api/events");
  source.onmessage = message => {
    let data = {};
    try { data = JSON.parse(message.data); } catch {}
    if (data.type === "connected") return;
    if (data.type === "notify") { handleNotify(data.notification || {}); return; }
    if (data.type === "case") { refreshCasesSoon(data.case_id); return; }
    refreshSoon({ sale_id: data.sale?.sale_id || data.sale_id || null });
  };
  state.events = source;
}
function stopEvents() { state.events?.close(); state.events = null; }

// ── Atención a Clientes ────────────────────────────────────────────────
const CASE_STATUS_TEXT = { new: "Nuevo", in_progress: "Atendiendo", following: "En seguimiento", resolved: "Atendido" };
state.cases = [];
state.caseFilter = "open";
state.caseId = null;
// 9-dic: orden (más recientes / más antiguos) y filtro por persona asignada.
state.caseSort = "recent";
state.caseAgent = "all";
const UNATTENDED_MIN = 10;
const caseWaitingMin = c => Math.floor((Date.now() - Date.parse(c.assignee?.assigned_at || c.created_at || 0)) / 60000);
const caseUnattended = c => c.status === "new" && caseWaitingMin(c) >= UNATTENDED_MIN;
// 9-dic: llamadas agendadas.
const caseCall = c => c.scheduled_call && !c.scheduled_call.done && c.status !== "resolved" ? c.scheduled_call : null;
const CALL_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const callWhen = call => `${Number(call.date.slice(8, 10))}-${CALL_MONTHS[Number(call.date.slice(5, 7)) - 1]} · ${call.time}`;

async function loadCases() {
  try { state.cases = (await api("/operations/api/cases")).items || []; } catch { state.cases = []; }
}

function filteredCases() {
  const me = state.me.user.username;
  const f = state.caseFilter;
  const agent = state.caseAgent;
  const search = String(state.filter.search || "").trim().toLowerCase();
  const items = state.cases.filter(c => f === "open" ? ["new", "in_progress", "following"].includes(c.status)
    : f === "mine" ? c.assignee?.username === me && c.status !== "resolved"
    : f === "unassigned" ? !c.assignee && c.status !== "resolved"
    : f === "unattended" ? caseUnattended(c)
    : f === "calls" ? Boolean(caseCall(c))
    : c.status === f)
    .filter(c => agent === "all" ? true : agent === "none" ? !c.assignee : (c.assignee?.username || c.assignee?.name) === agent)
    // 14-dic: buscar por expediente, nombre, caso, teléfono o # de chat.
    .filter(c => !search || [c.expediente?.sale_id, c.customer?.nombre, c.case_id, c.customer?.telefono, c.conversation_id].some(v => String(v || "").toLowerCase().includes(search)));
  const at = c => Date.parse(c.created_at || 0);
  // Llamadas agendadas: siempre de la más próxima a la más lejana.
  if (f === "calls") return items.sort((a, b) => Date.parse(caseCall(a).at) - Date.parse(caseCall(b).at));
  return items.sort((a, b) => state.caseSort === "oldest" ? at(a) - at(b) : at(b) - at(a));
}

function sinceLabel(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso || 0)) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
}

async function renderCustomerService(view) {
  view.style.setProperty("--area", areaVar("atencion"));
  await loadCases();
  const me = state.me.user.username;
  const counts = {
    open: state.cases.filter(c => c.status !== "resolved").length,
    mine: state.cases.filter(c => c.assignee?.username === me && c.status !== "resolved").length,
    unassigned: state.cases.filter(c => !c.assignee && c.status !== "resolved").length,
    unattended: state.cases.filter(caseUnattended).length,
    calls: state.cases.filter(caseCall).length,
  };
  const agents = [...new Map(state.cases.filter(c => c.assignee).map(c => [c.assignee.username || c.assignee.name, c.assignee.name || c.assignee.username])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const items = filteredCases();
  const rows = items.length ? `<div class="queue-row queue-head case-row" role="row"><span>Cliente</span><span>Motivo</span><span>Estado</span><span>Responsable</span><span>Desde</span></div>` + items.map(c => `<button class="queue-row case-row" role="row" data-case="${esc(c.case_id)}" style="--area:${areaVar("atencion")}" ${state.caseId === c.case_id ? 'aria-current="true"' : ""}>
      <span class="cell-customer"><strong>${esc(c.customer?.nombre || "Cliente sin nombre")}</strong><small class="mono">${c.expediente?.sale_id ? `Expediente ${esc(c.expediente.sale_id)}` : '<span class="muted">Sin expediente</span>'}</small><small class="mono muted">Caso ${esc(c.case_id)}</small></span>
      <span>${esc(c.kind_label)}${c.reason ? `<span class="cell-sub">${esc(c.reason.slice(0, 70))}</span>` : ""}</span>
      <span><span class="tag ${c.status === "new" ? "warn" : c.status === "resolved" ? "ok" : ""}">${esc(CASE_STATUS_TEXT[c.status] || c.status)}</span>${caseUnattended(c) ? `<span class="tag bad">Sin atender · ${esc(sinceLabel(c.assignee?.assigned_at || c.created_at))}</span>` : ""}${caseCall(c) ? `<span class="tag ${Date.parse(caseCall(c).at) < Date.now() ? "bad" : "warn"}" title="${esc(caseCall(c).note || "Llamada agendada")}">📞 ${esc(callWhen(caseCall(c)))}</span>` : ""}${c.service_sale?.active ? `<span class="cell-sub">Venta cerrada por Atención</span>` : ""}</span>
      <span>${c.assignee ? esc(c.assignee.name) : '<span class="muted">Sin asignar</span>'}</span>
      <span>${esc(sinceLabel(c.created_at))}</span>
    </button>`).join("") : `<div class="empty"><strong>Sin casos</strong>No hay casos con este filtro.</div>`;
  setViewHtml(view, `
    ${pageHead("atencion", "Atención a Clientes", AREA_INTRO.atencion, `<p class="muted" style="margin:0">${plural(counts.open, "caso abierto", "casos abiertos")}${counts.mine ? `, ${counts.mine} tuyos` : ""}</p>`)}
    <div class="toolbar"><div class="segmented" role="group">${[["open", `Abiertos (${counts.open})`], ["unattended", `Sin atender +10 min (${counts.unattended})`], ["calls", `Llamadas agendadas (${counts.calls})`], ["mine", `Míos (${counts.mine})`], ["unassigned", `Sin asignar (${counts.unassigned})`], ["following", "En seguimiento"], ["resolved", "Atendidos"]].map(([k, l]) => `<button data-case-filter="${k}" aria-pressed="${state.caseFilter === k}">${esc(l)}</button>`).join("")}</div>
      <select class="input" data-case-agent aria-label="Persona asignada" style="max-width:220px"><option value="all" ${state.caseAgent === "all" ? "selected" : ""}>Todas las personas</option><option value="none" ${state.caseAgent === "none" ? "selected" : ""}>Sin asignar</option>${agents.map(([key, name]) => `<option value="${esc(key)}" ${state.caseAgent === key ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>
      <select class="input" data-case-sort aria-label="Orden" style="max-width:180px">${[["recent", "Más recientes"], ["oldest", "Más antiguos"]].map(([k, l]) => `<option value="${k}" ${state.caseSort === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <input class="input" type="search" data-search placeholder="Buscar expediente, nombre, caso o teléfono" value="${esc(state.filter.search || "")}" aria-label="Buscar casos" style="max-width:280px"></div>
    <div class="queue" role="table" aria-label="Casos de Atención a Clientes">${rows}</div>`);
}

// ── Chats de Mia (3-nov): todas las conversaciones de la IA; Captura interviene para salvar la venta ──
const MIA_FILTERS = [["risk", "En riesgo"], ["hot", "Interesados"], ["all", "Todos"], ["intervened", "Intervenidos"], ["authorized", "Aceptaron"], ["omitted", "Omitidos"]];
const RISK_TONE = { cold: "bad", angry: "bad", lost: "bad", price: "warn", deferred: "warn", no_response: "warn", silent: "", error: "bad" };
// Puntaje de compra (9-nov): Alta ≥ 60, Media 35–59, Baja < 35; quien ya aceptó dice "Aceptó".
function scoreChip(score) {
  if (!score) return "";
  const tone = score.level === "accepted" ? "ok" : score.level === "high" ? "hot" : score.level === "medium" ? "warn" : "";
  return `<span class="tag score ${tone}" title="${esc((score.reasons || []).join(" · "))}">${score.level === "accepted" ? "Aceptó" : `Prob. ${esc(score.label)} · ${score.score}`}</span>`;
}

async function renderMiaChats(view) {
  view.style.setProperty("--area", areaVar("chats"));
  state.miaFilter = state.miaFilter || "risk";
  state.miaDays = state.miaDays ?? 7;
  state.miaSort = state.miaSort || "score";
  let result;
  state.miaPage = state.miaPage || 1;
  try { result = await api(`/operations/api/mia-chats?filter=${encodeURIComponent(state.miaFilter)}&days=${state.miaDays}&page=${state.miaPage}&sort=${state.miaSort}&q=${encodeURIComponent(state.filter.search || "")}`); }
  catch (error) { view.innerHTML = `<div class="empty"><strong>No se pudieron cargar los chats</strong>${esc(error.message)}</div>`; return; }
  state.miaChats = result.items || [];
  state.miaPage = result.page || 1;
  const pages = result.pages || 1;
  const size = result.page_size || 40;
  const from = result.total ? (state.miaPage - 1) * size + 1 : 0;
  const to = Math.min(result.total || 0, state.miaPage * size);
  const pager = pages > 1 ? `<nav class="mia-pager" aria-label="Páginas">
      <button class="btn small" data-mia-page="${state.miaPage - 1}" ${state.miaPage <= 1 ? "disabled" : ""}>‹ Anterior</button>
      <span class="muted">${from}–${to} de ${result.total} · página ${state.miaPage} de ${pages}</span>
      <button class="btn small" data-mia-page="${state.miaPage + 1}" ${state.miaPage >= pages ? "disabled" : ""}>Siguiente ›</button>
    </nav>` : "";
  const counts = result.counts || {};
  const rows = state.miaChats.length ? `<div class="queue-row queue-head mia-row" role="row"><span>Cliente</span><span>Último mensaje</span><span>Etapa</span><span>Señales</span><span>Hace</span></div>` + state.miaChats.map(c => `<button class="queue-row mia-row" role="row" data-mia-chat="${c.id}" ${state.miaChatId === c.id ? 'aria-current="true"' : ""}>
      <span class="cell-customer"><strong>${esc(c.name || "Sin nombre")}</strong><small class="mono">#${c.id}${c.phone ? ` · ${esc(c.phone)}` : ""}</small>${scoreChip(c.score)}</span>
      <span class="cell-sub" style="margin:0">${esc(String(c.last_customer || c.last_reply || "—").slice(0, 90))}</span>
      <span>${esc(c.stage)}${c.plan ? `<span class="cell-sub">${esc(c.plan)}</span>` : ""}</span>
      <span class="mia-flags">${c.omitted ? `<span class="tag">Omitido · ${esc(c.omitted.by || "")}</span>` : ""}${c.intervention ? `<span class="tag area" style="--area:${areaVar("chats")}">Intervenido · ${esc(c.intervention.by || "")}</span>` : ""}${c.risks.map(r => `<span class="tag ${RISK_TONE[r.key] || ""}">${esc(r.label)}</span>`).join("")}${!c.risks.length && !c.intervention ? '<span class="muted">—</span>' : ""}</span>
      <span>${esc(sinceLabel(c.last_at))}</span>
    </button>`).join("") : `<div class="empty"><strong>Sin chats</strong>No hay conversaciones con este filtro.</div>`;
  setViewHtml(view, `
    ${pageHead("chats", "Chats de Mia", AREA_INTRO.chats, `<p class="muted" style="margin:0">${plural(counts.all || 0, "conversación", "conversaciones")} ${String(state.filter.search || "").trim() ? "en todo el historial" : state.miaDays === 0 ? "en todo el historial" : `en ${state.miaDays} días`}</p>`)}
    <div class="toolbar">
      <div class="segmented" role="group">${MIA_FILTERS.map(([k, l]) => `<button data-mia-filter="${k}" aria-pressed="${state.miaFilter === k}">${esc(l)}${counts[k] != null ? ` (${counts[k]})` : ""}</button>`).join("")}</div>
      <div class="segmented" role="group" aria-label="Orden">${[["score", "Más probables"], ["recent", "Más recientes"]].map(([k, l]) => `<button data-mia-sort="${k}" aria-pressed="${state.miaSort === k}">${l}</button>`).join("")}</div>
      <div class="segmented" role="group" aria-label="Periodo">${[[1, "Hoy"], [7, "7 días"], [30, "30 días"], [90, "90 días"], [0, "Todo"]].map(([d, l]) => `<button data-mia-days="${d}" aria-pressed="${state.miaDays === d}">${l}</button>`).join("")}</div>
      <input class="input" type="search" data-search placeholder="${state.me.can.mia_phones ? "Buscar nombre, #, celular o texto" : "Buscar nombre, # o texto"}" value="${esc(state.filter.search || "")}" style="max-width:260px">
    </div>
    ${pager}
    <div class="queue" role="table" aria-label="Chats de Mia">${rows}</div>
    ${pager}`);
}

// La lista se actualiza sola cada minuto mientras nadie tenga un diálogo abierto.
setInterval(() => { if (state.view === "chats" && !document.querySelector("dialog[open]") && document.visibilityState === "visible" && document.activeElement?.matches?.("[data-search]") !== true) renderView(); }, 60000);

async function openMiaChat(id) {
  closePanel(false);
  closeCasePanel();
  id = Number(id);
  let c = (state.miaChats || []).find(item => item.id === id);
  // Desde un aviso el chat puede no estar en el filtro actual: se busca en "Todos".
  if (!c && state.view === "chats" && (state.miaFilter !== "all" || state.miaPage > 1)) { state.miaFilter = "all"; state.miaPage = 1; await renderView(); c = (state.miaChats || []).find(item => item.id === id); }
  // Desde Reactivación (6-nov) u otra vista: se busca ese chat aunque no esté en la lista cargada.
  if (!c) {
    try {
      const found = await api(`/operations/api/mia-chats?q=${id}&filter=all&days=120`);
      c = (found.items || []).find(item => Number(item.id) === id);
      if (c) state.miaChats = [...(state.miaChats || []).filter(item => item.id !== id), c];
    } catch {}
  }
  if (!c) return toast("No encontré esa conversación");
  state.miaChatId = id;
  const mine = c.intervention && c.intervention.username === state.me.user.username;
  const buttons = [];
  const canI = state.me.can.intervene;
  const canM = state.me.can.message || canI;
  if (canI && !c.intervention && !c.omitted) buttons.push(`<button class="btn small primary" data-mia-act="intervene">Intervenir</button>`);
  // 12-nov: un solo mensaje al cliente (por ejemplo, para corregir a Mia) sin quitarle el chat.
  if (canM && !c.intervention && !c.omitted) buttons.push(`<button class="btn small" data-mia-act="message">Intervenir solo con mensaje</button>`);
  // Omitir (11-nov): Mia ya no le escribe ni lo mueve; sale de las listas.
  if (canI && !c.omitted) buttons.push(`<button class="btn small" data-mia-act="omit">Omitir chat</button>`);
  if (canI && c.omitted) buttons.push(`<button class="btn small primary" data-mia-act="unomit">Dejar de omitir</button>`);
  if (canI && c.intervention && (mine || state.me.can.supervise)) buttons.push(`<button class="btn small" data-mia-act="release">Regresar a Mia</button>`);
  // 7-dic (#12582): ya aceptó o pagó y Mia no lo detectó: se abre su expediente en el área que le toca.
  if (state.me.can.move_chat && !c.sale_id) buttons.push(`<button class="btn small" data-mia-act="open-sale">Pasar a área</button>`);
  const html = `
    <div class="scrim" id="scrim" data-act="close-case"></div>
    <aside class="panel" id="panel" style="--area:${areaVar("chats")}" role="dialog" aria-modal="false" aria-labelledby="panel-title">
      <div class="panel-head"><div class="top"><div><h2 id="panel-title">${esc(c.name || "Sin nombre")}</h2><div class="folio mono">Conversación #${c.id}</div></div><button class="btn quiet" data-act="close-case" aria-label="Cerrar">Cerrar</button></div></div>
      <div class="panel-body">
        <section>
          <div class="mia-flags">${c.omitted ? `<span class="tag">Omitido</span>` : c.intervention ? `<span class="tag area" style="--area:${areaVar("chats")}">Intervenido</span>` : `<span class="tag">Lo atiende Mia</span>`}${c.omitted ? "" : c.risks.map(r => `<span class="tag ${RISK_TONE[r.key] || ""}">${esc(r.label)}</span>`).join("")}</div>
          ${c.intervention ? `<div class="notice" style="margin-top:10px"><strong>${esc(c.intervention.by || "Captura")} intervino este chat${c.intervention.at ? ` (${esc(dateTime(c.intervention.at))})` : ""}.</strong> Mia no contesta mientras esté asignado a esa persona en Chatwoot.</div>` : ""}
          ${c.omitted ? `<div class="notice" style="margin-top:10px"><strong>${esc(c.omitted.by || "El equipo")} omitió este chat${c.omitted.at ? ` (${esc(dateTime(c.omitted.at))})` : ""}.</strong> Mia no le contesta ni le manda seguimientos o plantillas, y no genera avisos por él. En Chatwoot sigue igual.${c.omitted.note ? `<br><span class="muted">Nota: ${esc(c.omitted.note)}</span>` : ""}</div>` : ""}
          ${c.human && !c.intervention ? `<div class="notice warn" style="margin-top:10px">Este chat ya pasó a una persona del equipo.</div>` : ""}
          <dl class="facts" style="margin-top:12px">
            ${c.phone ? `<div><dt>Celular</dt><dd class="mono"><a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a></dd></div>` : ""}
            ${c.score ? `<div><dt>Probabilidad de compra</dt><dd>${scoreChip(c.score)}${c.score.reasons?.length ? `<span class="cell-sub">${esc(c.score.reasons.join(" · "))}</span>` : ""}</dd></div>` : ""}
            <div><dt>Etapa</dt><dd>${esc(c.stage)}</dd></div>
            <div><dt>Plan</dt><dd>${esc(c.plan || "—")}</dd></div>
            <div><dt>Respuestas de Mia</dt><dd>${c.replies}</dd></div>
            <div><dt>Último movimiento</dt><dd>${esc(dateTime(c.last_at))}</dd></div>
          </dl>
          ${buttons.length ? `<div class="actions" style="margin-top:12px">${buttons.join("")}</div>` : ""}
        </section>
        ${(c.profile || []).length ? `<section><h3>Ficha del cliente</h3><dl class="facts">${c.profile.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>` : ""}
        <section id="sale-chat-section"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">Conversación</h3><span class="chat-head-actions">${noteButton()}<button class="btn quiet small" data-act="reload-chat">Actualizar</button></span></div><div id="sale-chat" class="sale-chat"><p class="muted">Cargando conversación…</p></div></section>
      </div>
    </aside>`;
  document.body.insertAdjacentHTML("beforeend", html);
  for (const row of document.querySelectorAll(".queue-row[data-mia-chat]")) row.toggleAttribute("aria-current", Number(row.dataset.miaChat) === id);
  loadChat(`/operations/api/mia-chats/${id}/conversation`, id);
}

async function miaChatAction(action) {
  const id = state.miaChatId;
  if (!id) return;
  let done = null;
  if (action === "intervene") {
    const data = await ask({ title: "Intervenir este chat", text: "La conversación se te asigna en Chatwoot y Mia deja de contestarle al cliente. Escríbele tú desde Chatwoot. Cuando termines, regrésala a Mia si debe seguir el proceso normal.", fields: [{ name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. tiene dudas del precio, le explico el Plan 1" }], confirm: "Intervenir", area: "captura" });
    if (!data) return;
    done = await run(() => api(`/operations/api/mia-chats/${id}/intervene`, { method: "POST", body: { note: data.note || "" } }), "Chat intervenido: ya está asignado a ti en Chatwoot");
    if (done?.chatwoot_url) window.open(done.chatwoot_url, "_blank", "noopener");
  }
  if (action === "release") {
    const data = await ask({ title: "Regresar a Mia", text: "Mia vuelve a contestar a este cliente con el proceso normal de venta.", fields: [{ name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. ya resolví su duda, quiere continuar" }], confirm: "Regresar a Mia", area: "captura" });
    if (!data) return;
    done = await run(() => api(`/operations/api/mia-chats/${id}/release`, { method: "POST", body: { note: data.note || "" } }), "El chat regresó con Mia");
  }
  if (action === "message") {
    const data = await ask({ title: "Intervenir solo con mensaje", text: "El mensaje le llega al cliente por WhatsApp desde la cuenta de Mia, como si lo escribiera ella. <strong>Mia sigue atendiendo el chat</strong> y toma tu mensaje en cuenta para lo que conteste después. Úsalo para corregir algo que Mia dijo mal o completar una respuesta.", fields: [{ name: "text", label: "Mensaje para el cliente", type: "textarea", required: true, placeholder: "Ej. Una disculpa, te corrijo: el Plan 1 sí incluye a tus hijos menores de 16 años como beneficiarios." }], confirm: "Enviar mensaje", area: "chats" });
    if (!data || !String(data.text || "").trim()) return;
    done = await run(() => api(`/operations/api/mia-chats/${id}/message`, { method: "POST", body: { text: data.text } }), "Mensaje enviado; Mia sigue con el chat");
  }
  if (action === "omit") {
    const data = await ask({ title: "Omitir este chat", text: "Mia deja de contestarle, no le manda seguimientos ni plantillas de reactivación y no genera avisos por este cliente. El chat sale de las listas (queda en <strong>Omitidos</strong>). En Chatwoot no cambia nada: la asignación y las etiquetas se quedan igual.", fields: [{ name: "note", label: "Motivo (opcional)", type: "textarea", placeholder: "Ej. lo atiende Carlos por llamada; ya agendó su alta" }], confirm: "Omitir chat", area: "chats" });
    if (!data) return;
    done = await run(() => api(`/operations/api/mia-chats/${id}/omit`, { method: "POST", body: { note: data.note || "" } }), "Chat omitido: Mia ya no le escribe");
    if (done) { closeCasePanel(); await renderView(); return; }
  }
  if (action === "open-sale") {
    const c = (state.miaChats || []).find(item => item.id === id) || {};
    const targets = Object.entries(state.me.move_targets || { capture: "Captura", validation: "Validación", validity: "Vigencia", payment: "Cobranza" });
    const plan = /plan\s*2/i.test(String(c.plan || c.plan_label || "")) ? "plan_2" : "plan_1";
    const data = await ask({ title: "Pasar a área", text: "Se abre el expediente de este cliente y queda en la cola del área que elijas. Úsalo cuando el cliente ya aceptó (o ya pagó) y Mia no lo detectó. Las etapas anteriores quedan marcadas como hechas. <strong>Al cliente no le llega ningún mensaje</strong>; en el chat queda una nota interna con tu nombre y el motivo.", fields: [
      { name: "target", label: "Área", type: "select", required: true, value: "capture", options: targets, help: "Captura: aceptó y falta darlo de alta. Cobranza: ya tiene alta vigente o ya pagó. Clientes: ya es cliente (pagó y está vigente) y solo falta su seguimiento de pago mensual." },
      { name: "plan", label: "Plan", type: "select", required: true, value: plan, options: [["plan_1", "Plan 1 · $1,100 mensuales"], ["plan_2", "Plan 2 · $1,500 mensuales"]] },
      { name: "first_payment_date", label: "Fecha de su primer pago (solo para Clientes)", type: "date", help: "Su día de pago mensual será ese mismo día de cada mes." },
      { name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. Aceptó por llamada el 6-dic y ya pagó por transferencia." },
    ], confirm: "Pasar a área", area: "chats" });
    if (!data) return;
    if (data.target === "clients" && !data.first_payment_date) { toast("Para pasarlo a Clientes indica la fecha de su primer pago", "bad"); return; }
    done = await run(() => api(`/operations/api/mia-chats/${id}/open-sale`, { method: "POST", body: data }), "Expediente abierto en el área elegida");
    if (done?.sale) { const local = (state.miaChats || []).find(item => item.id === id); if (local) local.sale_id = done.sale.sale_id; }
  }
  if (action === "unomit") {
    const data = await ask({ title: "Dejar de omitir", text: "Mia vuelve a atender este chat con el proceso normal: contesta si el cliente escribe y puede mandarle seguimientos.", confirm: "Dejar de omitir", area: "chats" });
    if (!data) return;
    done = await run(() => api(`/operations/api/mia-chats/${id}/unomit`, { method: "POST", body: {} }), "El chat regresó con Mia");
  }
  if (done) { await renderView(); await openMiaChat(id); }
}

// ── Respuestas de Mia (4-nov): el equipo enseña a Mia; preguntas que Mia no supo ──
function answerFields(item = {}) {
  return [
    { name: "topic", label: "Tema o pregunta del cliente", required: true, value: item.topic || "", placeholder: "Ej. ¿Puedo pagar con tarjeta?" },
    { name: "answer", label: "Respuesta que debe dar Mia", type: "textarea", required: true, value: item.answer || "", placeholder: "Escribe la respuesta tal como la diría Mia" },
    { name: "phrases", label: "Frases del cliente (opcional)", value: (item.phrases || []).join(", "), placeholder: "pagar con tarjeta, tarjeta de credito", help: "Separadas por coma. Si el mensaje del cliente contiene una de estas frases, Mia contesta con tu texto exacto. Sin frases, la IA usa la respuesta como guía." },
    { name: "active", label: "Estado", type: "select", value: item.active === false ? "0" : "1", options: [["1", "Activa"], ["0", "Pausada"]] },
  ];
}
const answerBody = data => ({ topic: data.topic, answer: data.answer, phrases: data.phrases, active: data.active !== "0" });

// ¿Qué mensaje de las pruebas A/B es este texto de Mia? (para "Probar en A/B" desde una corrección).
function slotForText(slots = [], text = "") {
  const t = String(text || "").trim();
  return slots.find(sl => sl.mode === "full" ? (sl.match_source && new RegExp(sl.match_source).test(t)) : sl.mode === "starts" ? t.startsWith(sl.default_text) || t.startsWith(sl.current_text) : (t === sl.current_text || t.endsWith(` ${sl.current_text}`) || t === sl.default_text || t.endsWith(` ${sl.default_text}`))) || null;
}

// Aprendizaje semanal (9-nov): embudo, dónde se van, motivos, preguntas sin buena respuesta y qué funcionó.
function weeklyBlock(w) {
  if (w.available === false) return `<div class="empty">Aprendizaje semanal no disponible.</div>`;
  const r = w.report;
  const reports = w.reports || [];
  const head = `<div class="toolbar"><button class="btn primary" data-answer-act="weekly-run" ${w.running ? "disabled" : ""}>${w.running ? "Generando…" : "Generar ahora"}</button>
    ${reports.length > 1 ? `<select class="input" data-weekly-pick data-answer-act="weekly-pick" aria-label="Semana" style="max-width:260px">${reports.map(x => `<option value="${esc(x.id)}" ${r && x.id === r.id ? "selected" : ""}>${esc(dateOnly(x.since))} – ${esc(dateOnly(x.until))}</option>`).join("")}</select>` : ""}
    <span class="muted">Se genera solo cada lunes a las 8:00 con los 7 días anteriores.</span></div>`;
  const u = w.usage;
  const usage = u ? `<div class="notice" style="margin-bottom:12px"><strong>Modelo de IA:</strong> ${esc(u.model || "—")}${u.strong_model ? ` · avanzado: <strong>${esc(u.strong_model)}</strong> · hoy lo usó en ${u.today?.strong || 0} de ${(u.today?.strong || 0) + (u.today?.normal || 0)} llamadas${u.today?.strong_failed ? ` (${u.today.strong_failed} fallaron y se usó el normal)` : ""}` : " · modelo avanzado apagado (agrega OPENAI_MODEL_STRONG en EasyPanel para usarlo)"}</div>` : "";
  if (!r) return head + usage + `<div class="empty"><strong>Todavía no hay aprendizaje semanal</strong>Toca "Generar ahora" para revisar los últimos 7 días.</div>`;
  const f = r.funnel || {};
  const kpi = (label, n, small) => `<div class="react-kpi"><span>${esc(label)}</span><b>${n}</b>${small ? `<small>${esc(small)}</small>` : ""}</div>`;
  const list = (items, empty, render) => items?.length ? `<div class="answer-list">${items.map(render).join("")}</div>` : `<p class="muted">${esc(empty)}</p>`;
  const mt = r.model_tiers;
  return head + usage + `
    ${mt && mt.strong.chats ? `<p class="muted">Chats con respuestas del modelo avanzado: ${mt.strong.chats}, aceptaron ${mt.strong.accepted} (${mt.strong.accepted_pct}%) · sin él: ${mt.normal.chats}, aceptaron ${mt.normal.accepted} (${mt.normal.accepted_pct}%).</p>` : ""}
    <p class="muted">Chats nuevos del ${esc(dateOnly(r.since))} al ${esc(dateOnly(r.until))} · generado ${esc(dateTime(r.created_at))}${r.created_by ? ` por ${esc(r.created_by.name || r.created_by.username || "")}` : ""}</p>
    <div class="react-kpis">
      ${kpi("Chats nuevos", f.chats || 0)}
      ${kpi("Vieron el plan", f.saw_plan || 0, `${f.saw_plan_pct || 0}%`)}
      ${kpi("Recibieron el cierre", f.close || 0, `${f.close_pct || 0}%`)}
      ${kpi("Aceptaron", f.accepted || 0, `${f.accepted_pct || 0}% de los chats · ${f.accepted_of_close_pct || 0}% de los que recibieron el cierre`)}
      ${kpi("Completaron documentos", f.docs || 0)}
    </div>
    <h3>Hasta dónde llegaron</h3>
    <div class="itable">${(r.stages || []).map(s => `<div class="irow"><span>${esc(s.label)}</span><b>${s.count}</b></div>`).join("")}</div>
    <h3>Dónde se van (lo último que les dijo Mia)</h3>
    ${list(r.drop_after, "Sin datos.", d => `<article class="answer-card"><header><strong>${esc(d.key)}</strong><span class="tag">${d.count}</span></header>${(d.examples || []).slice(0, 2).map(x => `<p class="small"><button type="button" class="link-chat" data-mia-chat="${x.id}">#${x.id}</button> ${esc(x.mia)}</p>`).join("")}</article>`)}
    <h3>Motivos de los que no compraron</h3>
    ${list(r.reasons, "Nadie dio un motivo esta semana.", d => `<article class="answer-card"><header><strong>${esc(d.key)}</strong><span class="tag">${d.count}</span></header></article>`)}
    <h3>Preguntas sin buena respuesta</h3>
    <p class="muted">Mia contestó algo genérico ${r.weak_replies || 0} veces. Para las más repetidas propuso una respuesta${r.proposals ? ` (${r.proposals} nuevas)` : ""}: revísalas en "Preguntas que Mia no supo". <button class="btn small" data-answer-act="weekly-learn">Ir a revisarlas</button></p>
    ${list(r.unanswered, "Ninguna esta semana.", q => `<article class="answer-card"><header><strong>${esc(q.question)}</strong><span class="tag warn">${q.count} ${q.count === 1 ? "vez" : "veces"}</span></header>${(q.examples || []).slice(1, 3).map(x => `<p class="small muted">También: "${esc(x.text)}" <button type="button" class="link-chat" data-mia-chat="${x.id}">#${x.id}</button></p>`).join("")}${q.proposal ? `<p class="learn-a small"><span class="muted">Mia propone</span><br>${esc(q.proposal)}</p>` : ""}</article>`)}
    <h3>Qué funcionó (lo que dijo Mia antes de que aceptaran)</h3>
    ${list(r.winners, "Nadie aceptó esta semana.", d => `<article class="answer-card"><header><strong>${esc(d.key)}</strong><span class="tag ok">${d.count}</span></header>${(d.examples || []).slice(0, 2).map(x => `<p class="small"><button type="button" class="link-chat" data-mia-chat="${x.id}">#${x.id}</button> Mia: ${esc(x.mia)}${x.customer ? `<br><span class="muted">Cliente: "${esc(x.customer)}"</span>` : ""}</p>`).join("")}</article>`)}
    ${(r.experiments || []).length ? `<h3>Pruebas A/B activas</h3>${r.experiments.map(x => `<p class="small"><strong>${esc(x.name)}</strong>: A aceptó ${x.results?.A?.accepted || 0}/${x.results?.A?.sent || 0} · B aceptó ${x.results?.B?.accepted || 0}/${x.results?.B?.sent || 0}</p>`).join("")}` : ""}`;
}

// Reactivación (6-nov): un renglón por cliente, con filtros (contestaron, sin respuesta, aceptaron…).
const REACT_FILTERS = [
  ["all", "Todos"], ["replied", "Contestaron"], ["waiting", "Sin respuesta"], ["accepted", "Aceptaron"],
  ["docs_completed", "Completaron documentos"], ["no_contact", "No quieren mensajes"],
];
const REACT_STATUS = { replied: ["ok", "Contestó"], waiting: ["", "Sin respuesta"], accepted: ["ok", "Aceptó iniciar"], docs_completed: ["ok", "Completó documentos"], no_contact: ["warn", "No quiere mensajes"] };
const REACT_PAGE = 40;
function reactClientsBlock(r, NAMES) {
  const clients = Array.isArray(r.clients) ? r.clients
    : (r.recent || []).map(x => ({ id: x.id, name: x.name, status: x.replied ? "replied" : "waiting", replied: x.replied, last_template: x.template, last_at: x.at, sends: 1 }));
  if (!clients.length) return `<div class="empty"><strong>Todavía no se ha reactivado a nadie</strong>Cuando Mia mande la primera plantilla, aquí verás a cada cliente y si contestó.</div>`;
  const filter = REACT_FILTERS.some(([k]) => k === state.reactFilter) ? state.reactFilter : "all";
  // "Contestaron" incluye a quien después aceptó, completó documentos o pidió no recibir mensajes (igual que el contador).
  const match = (c, k) => k === "all" || (k === "replied" ? c.replied : c.status === k);
  const counts = Object.fromEntries(REACT_FILTERS.map(([k]) => [k, clients.filter(c => match(c, k)).length]));
  const list = clients.filter(c => match(c, filter));
  const shown = list.slice(0, state.reactShown || REACT_PAGE);
  const chips = `<div class="toolbar"><div class="segmented" role="group" aria-label="Filtrar clientes">${REACT_FILTERS.map(([k, label]) => `<button type="button" data-answer-act="react-filter" data-react-filter="${k}" aria-pressed="${k === filter}">${esc(label)} (${counts[k]})</button>`).join("")}</div></div>`;
  const row = c => {
    const [tone, label] = REACT_STATUS[c.status] || REACT_STATUS.waiting;
    const when = c.replied_at ? `contestó ${esc(dateTime(c.replied_at))}` : c.last_at ? `enviado ${esc(dateTime(c.last_at))}` : "";
    return `<button type="button" class="answer-card react-row" data-mia-chat="${c.id}" aria-label="Ver la conversación de ${esc(c.name || "Cliente")}"><span class="rr-head"><strong>${esc(c.name || "Cliente")}</strong><small class="mono muted">#${c.id}${when ? ` · ${when}` : ""}</small></span><span class="rr-body small"><span class="tag ${tone}">${esc(label)}</span>${esc(NAMES[c.last_template] || c.last_template || "")}${c.sends > 1 ? ` <span class="muted">· ${c.sends} plantillas</span>` : ""}<span class="react-open">Ver conversación →</span></span></button>`;
  };
  return `<h3>Clientes reactivados</h3>${chips}
    ${list.length ? `<div class="answer-list">${shown.map(row).join("")}</div>
      ${list.length > shown.length ? `<div class="toolbar"><button class="btn" data-answer-act="react-more">Ver más (${list.length - shown.length})</button></div>` : ""}`
      : `<div class="empty">Nadie en “${esc((REACT_FILTERS.find(([k]) => k === filter) || [])[1] || "")}” por ahora.</div>`}`;
}

async function renderMiaAnswers(view) {
  view.style.setProperty("--area", areaVar("respuestas"));
  state.answersTab = state.answersTab || "team";
  let answers, learning;
  try {
    [answers, learning, state.miaFeedback] = await Promise.all([api("/operations/api/mia-answers"), state.answersTab === "learn" ? api("/operations/api/mia-learning") : Promise.resolve(null), state.answersTab === "rated" ? api(`/operations/api/mia-feedback?status=${state.feedbackFilter === "kept" ? "kept" : "open"}`) : Promise.resolve(null)]);
    state.miaExperiments = ["ab", "rated"].includes(state.answersTab) ? await api("/operations/api/mia-experiments") : null;
    state.miaReactivation = state.answersTab === "react" ? await api("/operations/api/reactivation") : null;
    state.miaWeekly = state.answersTab === "weekly" ? await api(`/operations/api/mia-weekly${state.weeklyId ? `?id=${encodeURIComponent(state.weeklyId)}` : ""}`) : null;
  } catch (error) { view.innerHTML = `<div class="empty"><strong>No se pudo cargar</strong>${esc(error.message)}</div>`; return; }
  state.miaAnswers = answers.items || [];
  state.miaLearning = learning?.items || [];
  const tabs = `<div class="segmented" role="group">
      <button data-answers-tab="weekly" aria-pressed="${state.answersTab === "weekly"}">Aprendizaje semanal</button>
      <button data-answers-tab="team" aria-pressed="${state.answersTab === "team"}">Respuestas del equipo (${state.miaAnswers.length})</button>
      <button data-answers-tab="learn" aria-pressed="${state.answersTab === "learn"}">Preguntas que Mia no supo (${answers.open_learning || 0})</button>
      <button data-answers-tab="rated" aria-pressed="${state.answersTab === "rated"}">Correcciones 👎 (${answers.open_feedback || 0})</button>
      <button data-answers-tab="react" aria-pressed="${state.answersTab === "react"}">Reactivación</button>
      <button data-answers-tab="ab" aria-pressed="${state.answersTab === "ab"}">Pruebas A/B</button>
      <button data-answers-tab="fixed" aria-pressed="${state.answersTab === "fixed"}">Reglas fijas</button>
    </div>`;
  let body = "";
  if (state.answersTab === "team") {
    body = `<div class="toolbar"><button class="btn primary" data-answer-act="new">+ Nueva respuesta</button></div>` + (state.miaAnswers.length ? `<div class="answer-list">${state.miaAnswers.map(a => `
      <article class="answer-card ${a.active === false ? "paused" : ""}">
        <header><strong>${esc(a.topic)}</strong><span class="mia-flags">${a.active === false ? '<span class="tag">Pausada</span>' : '<span class="tag ok">Activa</span>'}${a.source === "learned" ? '<span class="tag area">Aprendida de un chat</span>' : ""}${(a.phrases || []).length ? '<span class="tag">Texto exacto</span>' : '<span class="tag">Guía para la IA</span>'}</span></header>
        <p>${esc(a.answer)}</p>
        ${(a.phrases || []).length ? `<p class="muted small">Frases: ${a.phrases.map(esc).join(" · ")}</p>` : ""}
        <footer><small class="muted">${esc(a.updated_by || a.created_by || "")} · ${esc(dateTime(a.updated_at || a.created_at))}</small><span class="actions"><button class="btn small" data-answer-act="edit" data-answer-id="${a.id}">Editar</button><button class="btn small quiet" data-answer-act="delete" data-answer-id="${a.id}">Borrar</button></span></footer>
      </article>`).join("")}</div>` : `<div class="empty"><strong>Aún no hay respuestas del equipo</strong>Agrega la primera con "+ Nueva respuesta" o conviértela desde "Preguntas que Mia no supo".</div>`);
  } else if (state.answersTab === "weekly") {
    body = weeklyBlock(state.miaWeekly || {});
  } else if (state.answersTab === "learn") {
    body = `<div class="toolbar"><button class="btn" data-answer-act="scan">Buscar ahora en los chats</button><span class="muted">Se revisa solo cada 30 minutos: chats de los últimos 14 días que pasaron a una persona.</span></div>` + (state.miaLearning.length ? `<div class="answer-list">${state.miaLearning.map(i => `
      <article class="answer-card">
        <header><strong>${esc(i.customer_name || "Cliente")}</strong><small class="mono muted">#${i.conversation_id} · ${esc(dateTime(i.at))}</small></header>
        <p class="learn-q"><span class="muted small">Preguntó</span><br>${esc(i.question)}</p>
        ${i.source === "weekly" ? `<p class="muted small">Del aprendizaje semanal: ${i.count || 1} ${Number(i.count) === 1 ? "vez" : "veces"} recibió una respuesta genérica${(i.conversations || []).length ? ` · chats ${i.conversations.slice(0, 5).map(id => `#${id}`).join(", ")}` : ""}</p>` : ""}
        <p class="learn-a"><span class="muted small">${i.source === "weekly" ? (i.answer ? "Mia propone" : "Mia no supo proponer: escribe tú la respuesta") : `Contestó ${esc(i.by || "el equipo")}`}</span><br>${esc(i.answer)}</p>
        <footer><span></span><span class="actions"><button class="btn small primary" data-answer-act="convert" data-learn-id="${esc(i.id)}">Convertir en respuesta de Mia</button><button class="btn small quiet" data-answer-act="dismiss" data-learn-id="${esc(i.id)}">Descartar</button></span></footer>
      </article>`).join("")}</div>` : `<div class="empty"><strong>Sin preguntas pendientes</strong>Cuando una persona del equipo conteste en un chat que pasó con ella, aparecerá aquí.</div>`);
  } else if (state.answersTab === "react") {
    const r = state.miaReactivation || {};
    const cfg = r.config || {};
    const res = r.results || {};
    const NAMES = { seguimiento4: "Día 2 · seguimiento4", seguimiento3: "Día 2 · seguimiento3", procesoafiliacion1: "Día 7 · procesoafiliacion1", saludodia2: "Día 30 · saludodia2", recordatorio1: "Documentos · recordatorio1" };
    body = r.available === false ? `<div class="empty">Reactivación no disponible.</div>` : `
      <div class="notice ${cfg.enabled ? "" : "warn"}"><strong>${cfg.enabled ? "Encendida" : "Apagada"}</strong> · tope ${cfg.daily_cap} mensajes al día · enviados hoy: ${r.sent_today || 0}${cfg.changed_by ? ` · cambió ${esc(cfg.changed_by.name || cfg.changed_by.username || "")} ${esc(dateTime(cfg.changed_at))}` : ""}
        ${state.me.can.supervise ? `<div class="actions" style="margin-top:8px"><button class="btn small ${cfg.enabled ? "" : "primary"}" data-answer-act="react-toggle">${cfg.enabled ? "Apagar" : "Encender"}</button><button class="btn small quiet" data-answer-act="react-cap">Cambiar tope diario</button></div>` : ""}</div>
      <p class="muted">Solo chats asignados a Mia y sin etiqueta de cierre. A quien no compró y dejó de escribir: día 2 <strong>seguimiento4</strong>, día 7 <strong>procesoafiliacion1</strong>, día 30 <strong>saludodia2</strong> (o el día que dijo que retomaba, p. ej. "en la quincena"). A quien aceptó y no mandó documentos: <strong>recordatorio1</strong> una vez. Solo de 10:00 a 19:00, nunca a quien no le interesa, se equivocó, pidió no recibir mensajes o está con una persona.</p>
      <div class="react-kpis">
        <div class="react-kpi"><span>Listos para enviar ahora</span><b>${r.pending_now || 0}</b><small>${Object.entries(r.pending_by_template || {}).map(([k, v]) => `${esc(NAMES[k] || k)}: ${v}`).join(" · ") || "—"}</small></div>
        <div class="react-kpi"><span>Clientes contactados</span><b>${res.contacted || 0}</b></div>
        <div class="react-kpi"><span>Contestaron</span><b>${res.replied || 0}</b><small>${res.contacted ? Math.round((res.replied / res.contacted) * 100) : 0}%</small></div>
        <div class="react-kpi"><span>Aceptaron iniciar</span><b>${res.accepted || 0}</b></div>
        <div class="react-kpi"><span>Completaron documentos</span><b>${res.docs_completed || 0}</b><small>tras recordatorio1</small></div>
        <div class="react-kpi"><span>Pidieron no recibir mensajes</span><b>${res.no_contact || 0}</b></div>
        <div class="react-kpi"><span>Omitidos</span><b>${Object.values(r.skipped || {}).reduce((a, b) => a + b, 0)}</b><small>${[["not_mia", "no asignados a Mia"], ["closed", "con etiqueta de cierre"], ["paused", "en pausa"]].filter(([k]) => r.skipped?.[k]).map(([k, l]) => `${r.skipped[k]} ${l}`).join(" · ") || "Solo se reactivan chats asignados a Mia"}</small></div>
      </div>
      ${reactClientsBlock(r, NAMES)}`;
  } else if (state.answersTab === "ab") {
    const ex = state.miaExperiments || { slots: [], items: [] };
    const cell = r => `${r.sent} enviados · <strong>${r.replied_pct ?? "—"}%</strong> contestaron · <strong>${r.accepted_pct ?? "—"}%</strong> aceptaron · ${r.docs} con documentos`;
    body = `<p class="muted">Los chats se reparten mitad y mitad entre el texto actual (A) y tu versión (B). Espera al menos 30 chats por versión antes de elegir ganadora; si gana B, queda como texto permanente. Puedes probar aperturas, el cierre, objeciones (precio, fraude, "lo pienso", "no tengo dinero"), dudas frecuentes y seguimientos; también desde "Correcciones 👎" con "Probar en A/B". Puede haber varias pruebas a la vez, una por mensaje.</p>
      <div class="toolbar"><button class="btn primary" data-answer-act="ab-new">+ Nueva prueba</button></div>
      ${ex.slots.filter(sl => sl.override).map(sl => `<div class="notice">“${esc(sl.label)}” usa un texto ganador de una prueba. <button class="btn small quiet" data-answer-act="ab-revert" data-slot="${esc(sl.key)}">Volver al original</button></div>`).join("")}
      ${ex.items.length ? `<div class="answer-list">${ex.items.map(i => {
        const r = i.results || {};
        const label = (ex.slots.find(sl => sl.key === i.slot) || {}).label || i.slot;
        return `<article class="answer-card">
          <header><strong>${esc(i.name || label)}</strong><span class="mia-flags">${i.status === "active" ? '<span class="tag ok">En curso</span>' : `<span class="tag">Terminada · ganó ${esc(i.winner)}</span>`}</span></header>
          <p class="muted small">${esc(label)} · desde ${esc(dateTime(i.started_at))}${i.started_by ? ` · ${esc(i.started_by)}` : ""}</p>
          <div class="ab-grid">
            <div class="ab-col ${i.winner === "A" ? "win" : ""}"><span class="muted small">A · texto actual${(ex.slots.find(sl => sl.key === i.slot) || {}).mode === "full" ? " (ejemplo)" : ""}</span><p>${esc(i.a_text)}</p><p class="small">${r.A ? cell(r.A) : ""}</p></div>
            <div class="ab-col ${i.winner === "B" ? "win" : ""}"><span class="muted small">B · nueva versión</span><p>${esc(i.b_text)}</p><p class="small">${r.B ? cell(r.B) : ""}</p></div>
          </div>
          ${i.status === "active" ? `<footer><small class="muted">${r.enough ? "Ya hay datos suficientes para decidir." : "Aún hay pocos datos: espera a 30 chats por versión."}</small><span class="actions"><button class="btn small" data-answer-act="ab-finish" data-exp-id="${i.id}" data-winner="A">Terminar: gana A</button><button class="btn small primary" data-answer-act="ab-finish" data-exp-id="${i.id}" data-winner="B">Terminar: gana B</button></span></footer>` : ""}
        </article>`;
      }).join("")}</div>` : `<div class="empty"><strong>Sin pruebas todavía</strong>Crea una para comparar dos versiones de un mensaje.</div>`}`;
  } else if (state.answersTab === "rated") {
    const fb = state.miaFeedback || {};
    const st = fb.stats || {};
    const items = fb.items || [];
    const keptView = state.feedbackFilter === "kept";
    // 13-nov: etiqueta "Se queda" para las correcciones que el equipo confirma; Mia las aplica siempre.
    const filterBar = `<div class="toolbar"><div class="segmented" role="group"><button data-feedback-filter="open" aria-pressed="${!keptView}">Pendientes (${st.open || 0})</button><button data-feedback-filter="kept" aria-pressed="${keptView}">✓ Se quedan (${st.kept || 0})</button></div></div>`;
    body = filterBar + `<p class="muted">Últimos 30 días: 👍 ${st.up || 0} · 👎 ${st.down || 0}${st.approval != null ? ` · <strong>${st.approval}% de aprobación</strong>` : ""}. ${keptView ? "Estas correcciones se quedan: Mia las aplica siempre en casos parecidos, aunque lleguen correcciones nuevas." : "Las 25 correcciones más recientes funcionan como ejemplos para Mia. Márcala con <strong>Se queda</strong> si así se debe contestar siempre, o conviértela en respuesta del equipo si debe salir con el texto exacto."}</p>` + (items.length ? `<div class="answer-list">${items.map(i => `
      <article class="answer-card">
        <header><strong>Conversación #${i.conversation_id}</strong>${i.status === "kept" ? `<span class="mia-flags"><span class="tag ok">✓ Se queda</span></span>` : ""}<small class="muted">${esc(i.by || "")} · ${esc(dateTime(i.at))}${i.status === "kept" && i.kept_by ? ` · la dejó ${esc(i.kept_by)}` : ""}${i.edited_by ? ` · editada por ${esc(i.edited_by)}` : ""}</small></header>
        ${i.customer_text ? `<p class="learn-q"><span class="muted small">Cliente</span><br>${esc(i.customer_text)}</p>` : ""}
        <p><span class="muted small">Mia dijo</span><br>${esc(i.mia_text)}</p>
        <p class="learn-a"><span class="muted small">Debió decir</span><br>${esc(i.correction)}</p>
        ${i.note ? `<p class="muted small">Nota: ${esc(i.note)}</p>` : ""}
        <footer><span></span><span class="actions">${i.status === "kept" ? `<button class="btn small" data-answer-act="fb-unkeep" data-fb-id="${esc(i.id)}">Quitar "Se queda"</button>` : `<button class="btn small primary" data-answer-act="fb-keep" data-fb-id="${esc(i.id)}">✓ Se queda</button>`}<button class="btn small" data-answer-act="fb-edit" data-fb-id="${esc(i.id)}">✎ Editar</button><button class="btn small" data-answer-act="fb-convert" data-fb-id="${esc(i.id)}">Convertir en respuesta del equipo</button>${slotForText(state.miaExperiments?.slots || [], i.mia_text) ? `<button class="btn small" data-answer-act="fb-ab" data-fb-id="${esc(i.id)}">Probar en A/B</button>` : ""}<button class="btn small quiet" data-answer-act="fb-archive" data-fb-id="${esc(i.id)}">Archivar</button></span></footer>
      </article>`).join("")}</div>` : `<div class="empty"><strong>Sin correcciones pendientes</strong>En "Chats de Mia", abre un chat y usa 👍 / 👎 en los mensajes de Mia.</div>`);
  } else {
    body = `<p class="muted">Estas reglas ya vienen en Mia (confirmadas con ustedes). Para cambiar una, agrega una respuesta del equipo sobre el mismo tema: la del equipo manda.</p><ul class="fixed-rules">${(answers.fixed || []).map(r => `<li>${esc(r)}</li>`).join("")}</ul>`;
  }
  view.innerHTML = `${pageHead("respuestas", "Respuestas de Mia", AREA_INTRO.respuestas, "")}<div class="toolbar">${tabs}</div>${body}`;
}

async function miaAnswerAction(target) {
  const act = target.dataset.answerAct;
  if (act === "new") {
    const data = await ask({ title: "Nueva respuesta de Mia", fields: answerFields(), confirm: "Guardar", area: "respuestas" });
    if (data && await run(() => api("/operations/api/mia-answers", { method: "POST", body: answerBody(data) }), "Respuesta guardada: Mia la usa desde ahora")) renderView();
  }
  if (act === "edit") {
    const item = state.miaAnswers.find(a => a.id === target.dataset.answerId);
    const data = item && await ask({ title: "Editar respuesta", fields: answerFields(item), confirm: "Guardar", area: "respuestas" });
    if (data && await run(() => api(`/operations/api/mia-answers/${item.id}`, { method: "POST", body: answerBody(data) }), "Respuesta actualizada")) renderView();
  }
  if (act === "delete") {
    const item = state.miaAnswers.find(a => a.id === target.dataset.answerId);
    const ok = item && await ask({ title: "Borrar respuesta", text: `Mia dejará de usar: <strong>${esc(item.topic)}</strong>`, confirm: "Borrar", danger: true });
    if (ok && await run(() => api(`/operations/api/mia-answers/${item.id}/delete`, { method: "POST", body: {} }), "Respuesta borrada")) renderView();
  }
  if (act === "scan") {
    const done = await run(() => api("/operations/api/mia-learning/scan", { method: "POST", body: {} }), null);
    if (done) { toast(done.added ? `${plural(done.added, "pregunta nueva", "preguntas nuevas")}` : "No hay preguntas nuevas"); renderView(); }
  }
  if (act === "weekly-run") {
    if (await run(() => api("/operations/api/mia-weekly/run", { method: "POST", body: {} }), "Listo: aprendizaje de la semana generado")) { state.weeklyId = null; renderView(); }
    return;
  }
  if (act === "weekly-learn") { state.answersTab = "learn"; return renderView(); }
  if (act === "convert") {
    const item = state.miaLearning.find(i => i.id === target.dataset.learnId);
    const data = item && await ask({ title: "Convertir en respuesta de Mia", text: "Revisa y ajusta el texto: quita nombres, montos o datos que solo aplicaban a ese cliente.", fields: answerFields({ topic: item.question.split("\n")[0].slice(0, 200), answer: item.answer }), confirm: "Guardar respuesta", area: "respuestas" });
    if (data && await run(() => api(`/operations/api/mia-learning/${encodeURIComponent(item.id)}/convert`, { method: "POST", body: answerBody(data) }), "Listo: Mia ya sabe contestar esto")) renderView();
  }
  if (act === "fb-convert") {
    const item = (state.miaFeedback?.items || []).find(i => i.id === target.dataset.fbId);
    const data = item && await ask({ title: "Convertir corrección en respuesta del equipo", text: "Ajusta el texto para que sirva a cualquier cliente.", fields: answerFields({ topic: (item.customer_text || "").split("\n").pop().slice(0, 200), answer: item.correction }), confirm: "Guardar respuesta", area: "respuestas" });
    if (data && await run(() => api(`/operations/api/mia-feedback/${encodeURIComponent(item.id)}/convert`, { method: "POST", body: answerBody(data) }), "Listo: Mia ya sabe contestar esto")) renderView();
  }
  if (act === "fb-edit") {
    const item = (state.miaFeedback?.items || []).find(i => i.id === target.dataset.fbId);
    const data = item && await ask({ title: "Editar corrección", text: `<span class="muted small">Mia dijo</span><br>${esc(item.mia_text)}`, fields: [
      { name: "correction", label: "Debió decir", type: "textarea", required: true, value: item.correction || "" },
      { name: "note", label: "Nota (opcional)", value: item.note || "" },
    ], confirm: "Guardar", area: "respuestas" });
    if (data && await run(() => api(`/operations/api/mia-feedback/${encodeURIComponent(item.id)}/edit`, { method: "POST", body: { correction: data.correction, note: data.note } }), item.status === "kept" ? "Corrección actualizada: Mia ya usa el texto nuevo" : "Corrección actualizada")) renderView();
  }
  if (act === "fb-keep") {
    if (await run(() => api(`/operations/api/mia-feedback/${encodeURIComponent(target.dataset.fbId)}/keep`, { method: "POST", body: {} }), "Listo: esta corrección se queda y Mia la aplica siempre")) renderView();
  }
  if (act === "fb-unkeep") {
    if (await run(() => api(`/operations/api/mia-feedback/${encodeURIComponent(target.dataset.fbId)}/unkeep`, { method: "POST", body: {} }), "Se quitó la etiqueta: vuelve a Pendientes")) renderView();
  }
  if (act === "fb-archive") {
    if (await run(() => api(`/operations/api/mia-feedback/${encodeURIComponent(target.dataset.fbId)}/archive`, { method: "POST", body: {} }), "Archivada: ya no se usa como ejemplo")) renderView();
  }
  if (act === "react-toggle") {
    const on = !state.miaReactivation?.config?.enabled;
    const ok = await ask({ title: on ? "Encender reactivación" : "Apagar reactivación", text: on ? `Se empezarán a enviar plantillas aprobadas (Marketing) a prospectos que no compraron, hasta ${state.miaReactivation?.config?.daily_cap || 100} al día. Ahora mismo hay ${state.miaReactivation?.pending_now || 0} listos.` : "Se dejan de enviar plantillas de reactivación.", confirm: on ? "Encender" : "Apagar", danger: !on });
    if (ok && await run(() => api("/operations/api/reactivation", { method: "POST", body: { enabled: on } }), on ? "Reactivación encendida" : "Reactivación apagada")) renderView();
  }
  if (act === "react-filter") { state.reactFilter = target.dataset.reactFilter; state.reactShown = REACT_PAGE; return renderView(); }
  if (act === "react-more") { state.reactShown = (state.reactShown || REACT_PAGE) + REACT_PAGE; return renderView(); }
  if (act === "react-cap") {
    const data = await ask({ title: "Tope diario de reactivación", fields: [{ name: "cap", label: "Mensajes máximos por día", type: "number", required: true, value: String(state.miaReactivation?.config?.daily_cap || 100) }], confirm: "Guardar" });
    if (data && await run(() => api("/operations/api/reactivation", { method: "POST", body: { daily_cap: Number(data.cap) } }), "Tope actualizado")) renderView();
  }
  if (act === "ab-new" || act === "fb-ab") {
    // 9-nov: más mensajes para probar, agrupados; desde una corrección 👎 se abre con su texto como versión B.
    const all = state.miaExperiments?.slots || [];
    const slots = all.filter(sl => !sl.active);
    if (!slots.length) return toast("Todos los mensajes ya tienen una prueba en curso");
    const fb = act === "fb-ab" ? (state.miaFeedback?.items || []).find(i => i.id === target.dataset.fbId) : null;
    let key = fb ? slotForText(all, fb.mia_text)?.key : null;
    if (fb && key && !slots.some(sl => sl.key === key)) return toast("Ese mensaje ya tiene una prueba en curso");
    if (!key) {
      const pick = await ask({ title: "Nueva prueba A/B", text: "Elige el mensaje que quieres probar.", fields: [{ name: "slot", label: "Mensaje", type: "select", value: slots[0].key, options: slots.map(sl => [sl.key, `${sl.group} · ${sl.label}`]) }], confirm: "Siguiente", area: "respuestas" });
      if (!pick) return;
      key = pick.slot;
    }
    const slot = slots.find(sl => sl.key === key);
    const full = slot.mode === "full";
    const help = [
      full ? `Este mensaje cambia según el cliente. Tu versión B reemplaza el mensaje completo y puede usar <strong>{plan}</strong> (el Plan 1 o el Plan 2), <strong>{precio}</strong> ($1,100 o $1,500 MXN mensuales) y <strong>{nombre}</strong> (el nombre del cliente, si lo sabemos).` : "",
      slot.required.length ? `La versión B debe incluir: ${slot.required.map(r => `“${esc(r)}”`).join(", ")}${key === "followup:menu" ? ". Las opciones 1, 2 y 3 deben significar lo mismo: servicio médico, semanas para pensión, y además AFORE e INFONAVIT" : ""} (Mia lo necesita para seguir la conversación).` : "",
    ].filter(Boolean).map(t => `<br><br><span class="muted small">${t}</span>`).join("");
    const data = await ask({ title: slot.label, text: `<span class="muted small">A · texto actual${full ? " (ejemplo con el Plan 1)" : ""}</span><br>${esc(slot.current_text)}${help}`, fields: [
      { name: "name", label: "Nombre de la prueba (opcional)", placeholder: fb ? "Ej. Corrección de Sofi" : "Ej. Respuesta más corta" },
      { name: "b_text", label: "Versión B", type: "textarea", required: true, value: fb?.correction || slot.current_text },
    ], confirm: "Iniciar prueba", area: "respuestas" });
    if (data && await run(() => api("/operations/api/mia-experiments", { method: "POST", body: { slot: key, name: data.name, b_text: data.b_text } }), "Prueba iniciada: los chats nuevos se reparten A/B")) { if (fb) state.answersTab = "ab"; renderView(); }
  }
  if (act === "ab-finish") {
    const winner = target.dataset.winner;
    const ok = await ask({ title: `Terminar prueba: gana ${winner}`, text: winner === "B" ? "La versión B quedará como texto permanente de ese mensaje." : "Se queda el texto actual.", confirm: "Terminar" });
    if (ok && await run(() => api(`/operations/api/mia-experiments/${target.dataset.expId}/finish`, { method: "POST", body: { winner } }), "Prueba terminada")) renderView();
  }
  if (act === "ab-revert") {
    if (await run(() => api(`/operations/api/mia-experiments/override/${encodeURIComponent(target.dataset.slot)}/clear`, { method: "POST", body: {} }), "Se volvió al texto original")) renderView();
  }
  if (act === "dismiss") {
    if (await run(() => api(`/operations/api/mia-learning/${encodeURIComponent(target.dataset.learnId)}/dismiss`, { method: "POST", body: {} }), "Descartada")) renderView();
  }
}

async function rateMiaReply(target) {
  const id = state.miaChatId;
  if (!id) return;
  const rating = target.dataset.rate;
  const msgText = target.closest(".chat-msg")?.querySelector(".chat-text")?.textContent || "";
  let body = { message_id: target.dataset.msgId, rating };
  if (rating === "down") {
    const data = await ask({ title: "¿Cómo debió contestar Mia?", text: `<span class="muted small">Mia dijo:</span><br>${esc(msgText.slice(0, 400))}`, fields: [
      { name: "correction", label: "Así debió contestar", type: "textarea", required: true, placeholder: "Escribe la respuesta correcta, como la diría Mia" },
      { name: "note", label: "Nota para Supervisión (opcional)", placeholder: "Ej. el cliente ya había dicho que tiene IMSS" },
    ], confirm: "Guardar corrección", area: "chats" });
    if (!data) return;
    body = { ...body, correction: data.correction, note: data.note };
  }
  const done = await run(() => api(`/operations/api/mia-chats/${id}/rate`, { method: "POST", body }), rating === "up" ? "👍 Gracias" : "Corrección guardada: Mia la toma como ejemplo");
  if (done) { state.keepChatScroll = document.getElementById("sale-chat")?.scrollTop ?? null; loadChat(`/operations/api/mia-chats/${id}/conversation`, id); }
}

const refreshCasesSoon = debounce(async caseId => {
  if (state.view === "atencion" && !document.querySelector("dialog[open]")) await renderView();
  if (state.caseId && state.caseId === caseId && !document.querySelector("dialog[open]")) await openCase(caseId, { keepScroll: true });
}, 400);

function closeCasePanel() {
  state.caseId = null; state.caseData = null; state.miaChatId = null;
  document.getElementById("panel")?.remove();
  document.getElementById("scrim")?.remove();
}

async function openCase(id) {
  closePanel(false);
  state.caseId = id;
  let result;
  try { result = await api(`/operations/api/cases/${encodeURIComponent(id)}`); }
  catch (error) { toast(error.message, "bad"); state.caseId = null; return; }
  state.caseData = result;
  const c = result.case;
  const me = state.me.user.username;
  const buttons = [];
  if (hasArea("atencion") && c.assignee?.username !== me && (!c.assignee?.username || hasArea("supervision"))) buttons.push(`<button class="btn small" data-case-act="take">Tomar caso</button>`);
  if (result.can.work && c.status !== "resolved") {
    if (c.status !== "in_progress") buttons.push(`<button class="btn small primary" data-case-act="in_progress">Atendiendo</button>`);
    if (c.status !== "following") buttons.push(`<button class="btn small" data-case-act="following">En seguimiento</button>`);
    // Si un área mandó el expediente, se cierra regresándolo (a esa área o a otra).
    // Atención cerró la venta y se queda con el cliente: Mia ya no sigue el proceso de venta (28-oct).
    if (c.conversation_id && !c.service_sale?.active) buttons.push(`<button class="btn small primary" data-case-act="close_sale">Venta cerrada por Atención</button>`);
    // 9-dic: regresar el chat a Mia (con motivo), pasar a un área si salió venta, cerrar caso muerto.
    buttons.push(`<button class="btn small" data-case-act="schedule_call">${caseCall(c) ? "Cambiar llamada agendada" : "Agendar llamada"}</button>`);
    if (caseCall(c)) buttons.push(`<button class="btn small primary" data-case-act="call_done">Llamada hecha</button>`);
    if (c.conversation_id) buttons.push(`<button class="btn small" data-case-act="return_chat_mia">Regresar chat a Mia</button>`);
    if (result.can.move) buttons.push(`<button class="btn small primary" data-case-act="move_area">Pasar a área (venta)</button>`);
    if (result.can.return) buttons.push(`<button class="btn small primary" data-case-act="return">Regresar expediente</button>`);
    else buttons.push(`<button class="btn small" data-case-act="resolved">Marcar como atendido</button>`);
  }
  if (result.can.work && c.status !== "resolved") buttons.push(`<button class="btn small danger" data-case-act="close_dead">Cerrar caso muerto</button>`);
  if (result.can.work && c.status === "resolved") buttons.push(`<button class="btn small" data-case-act="in_progress">Reabrir</button>`);
  if (result.can.assign && c.status !== "resolved") buttons.push(`<button class="btn small" data-case-act="assign">Reasignar a…</button>`);
  const history = [...(c.events || [])].reverse().map(e => {
    const d = e.details || {};
    const what = { "case.created": "Caso creado", "case.assigned": d.by_rotation ? `Asignado por rotación a ${d.to_name}` : `Asignado a ${d.to_name}`, "case.unassigned": "Sin responsable disponible", "case.in_progress": "Atendiendo", "case.following": "En seguimiento", "case.resolved": "Atendido", "case.new": "Reabierto", "case.note": "Nuevo motivo", "case.linked_sale": "Ligado al expediente", "case.sale_closed": "Venta cerrada por Atención a Clientes", "case.sale_returned": "Regresado a Mia", "case.unattended_alert": `Alerta: ${d.minutes ?? ""} min sin atender`, "case.call_scheduled": "Llamada agendada", "case.call_done": "Llamada hecha", "case.call_alert": d.kind === "due" ? "Aviso: es hora de la llamada" : "Aviso de las 9:00: llamada hoy" }[e.type] || e.type;
    return `<li class="${e.actor ? "person" : ""}"><div><div class="what">${esc(what)}</div>${d.note ? `<div>${esc(d.note)}</div>` : ""}${e.type === "case.assigned" && d.chatwoot === false ? `<div class="muted">No se asignó en Chatwoot (falta su ID de Chatwoot en Admin)</div>` : ""}<div class="meta">${esc(actorName(e.actor))}, ${esc(dateTime(e.at))}</div></div></li>`;
  }).join("");
  const html = `
    <div class="scrim" id="scrim" data-act="close-case"></div>
    <aside class="panel" id="panel" style="--area:${areaVar("atencion")}" role="dialog" aria-modal="false" aria-labelledby="panel-title">
      <div class="panel-head"><div class="top"><div><h2 id="panel-title">${esc(c.customer?.nombre || "Cliente sin nombre")}</h2><div class="folio mono">${c.expediente?.sale_id ? `Expediente ${esc(c.expediente.sale_id)}${c.expediente.status === "cancelled" ? " (cancelado)" : ""}` : "Sin expediente"} · Caso ${esc(c.case_id)}</div></div><button class="btn quiet" data-act="close-case" aria-label="Cerrar caso">Cerrar</button></div></div>
      <div class="panel-body">
        <section>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="tag area" style="--area:${areaVar("atencion")}">${esc(c.kind_label)}</span><span class="tag">${esc(CASE_STATUS_TEXT[c.status] || c.status)}</span>${c.service_sale?.active ? `<span class="tag ok">Venta cerrada por Atención</span>` : ""}</div>
          ${c.service_sale?.active ? `<div class="notice" style="margin-top:10px"><strong>Este cliente se queda con Atención a Clientes.</strong> Mia no le contesta ni le da seguimiento; si debe volver al proceso normal, usa “Regresar a Mia”.</div>` : ""}
          ${c.reason ? `<p style="margin:10px 0 0">${esc(c.reason)}</p>` : ""}
          ${caseCall(c) ? `<div class="notice" style="margin-top:10px"><strong>📞 Llamada agendada: ${esc(callWhen(caseCall(c)))}</strong>${caseCall(c).note ? ` · ${esc(caseCall(c).note)}` : ""}<br><span class="muted small">Agendó ${esc(caseCall(c).by || "—")}. Aviso a las 9:00 de ese día y a la hora de la llamada.</span></div>` : ""}
          ${result.service ? `<div class="notice warn" style="margin-top:10px"><strong>Expediente en pausa en ${esc(result.service.queue_label)}.</strong> Cuando lo soluciones, regrésalo a esa área o pásalo a la que deba revisarlo.</div>` : ""}
          <div style="margin-top:12px"><span class="muted">Responsable:</span> <strong>${c.assignee ? esc(c.assignee.name) : "Sin asignar"}</strong></div>
          ${buttons.length ? `<div class="actions" style="margin-top:12px">${buttons.join("")}</div>` : ""}
        </section>
        <section><h3>Datos</h3><dl class="facts">
          <div><dt>Teléfono</dt><dd>${c.customer?.telefono ? `<span class="mono">${esc(c.customer.telefono)}</span>` : "—"}</dd></div>
          <div><dt>Plan</dt><dd>${esc(planLabel(c.customer?.plan))}</dd></div>
          <div><dt>Abierto</dt><dd>${esc(dateTime(c.created_at))}</dd></div>
          <div><dt>Conversación</dt><dd>${result.links.chatwoot ? `<a href="${esc(result.links.chatwoot)}" target="_blank" rel="noopener">Abrir en Chatwoot</a>` : "Ver abajo"}</dd></div>
          ${result.links.sale ? `<div><dt>Expediente</dt><dd><a href="#" data-open-sale="${esc(result.links.sale)}">${esc(result.links.sale)}</a></dd></div>` : ""}
        </dl></section>
        ${c.conversation_id ? `<section id="sale-chat-section"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">Conversación con el cliente</h3><span class="chat-head-actions">${noteButton()}<button class="btn quiet small" data-act="reload-chat">Actualizar</button></span></div><div id="sale-chat" class="sale-chat"><p class="muted">Cargando conversación…</p></div></section>` : ""}
        <section><h3>Historial</h3><ol class="timeline">${history}</ol></section>
      </div>
    </aside>`;
  document.getElementById("panel")?.remove();
  document.getElementById("scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend", html);
  for (const row of document.querySelectorAll(".queue-row[data-case]")) row.toggleAttribute("aria-current", row.dataset.case === id);
  if (c.conversation_id) loadChat(`/operations/api/cases/${encodeURIComponent(id)}/conversation`, id);
}

async function caseAction(action) {
  const c = state.caseData?.case;
  if (!c) return;
  const id = encodeURIComponent(c.case_id);
  const post = (path, body = {}, message) => run(() => api(`/operations/api/cases/${id}/${path}`, { method: "POST", body }), message);
  let done = null;
  if (action === "take") done = await post("take", {}, "Caso tomado");
  if (action === "in_progress") done = await post("status", { status: "in_progress" }, "Caso en atención");
  if (action === "following") {
    const data = await ask({ title: "Dejar en seguimiento", fields: [{ name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. le llamo mañana para confirmar su clínica" }], confirm: "Guardar", area: "atencion" });
    if (data) done = await post("status", { status: "following", note: data.note }, "Caso en seguimiento");
  }
  if (action === "resolved") {
    const data = await ask({ title: "Marcar como atendido", fields: [{ name: "note", label: "¿Qué se resolvió?", type: "textarea", required: true }], confirm: "Marcar como atendido", area: "atencion" });
    if (data) done = await post("status", { status: "resolved", note: data.note }, "Caso atendido");
  }
  if (action === "return") {
    const svc = state.caseData?.service;
    if (!svc) return;
    const options = [["origin", `${svc.queue_label}: ya se solucionó, sigue donde estaba`], ...svc.targets.filter(t => !t.origin).map(t => [t.key, `Pasar a ${t.label}`])];
    const data = await ask({ title: "Regresar expediente", text: "Si lo mandas a otra área, el expediente vuelve a pasar por las etapas siguientes (igual que cuando Supervisión lo regresa).", fields: [{ name: "target", label: "¿A dónde regresa?", type: "select", options, value: "origin" }, { name: "note", label: "¿Qué se resolvió o qué debe revisar esa área?", type: "textarea", required: true }], confirm: "Regresar expediente", area: "atencion" });
    if (data) done = await post("return", { target: data.target, note: data.note }, "Expediente regresado");
  }
  if (action === "close_sale") {
    const data = await ask({ title: "Venta cerrada por Atención", text: "El cliente se queda contigo: Mia ya no le contestará ni seguirá el proceso de venta en esta conversación.", fields: [{ name: "plan", label: "Plan", type: "select", options: [["plan_1", "Plan 1"], ["plan_2", "Plan 2"], ["", "Otro / sin definir"]], value: c.customer?.plan || "plan_1" }, { name: "note", label: "Nota (opcional)", type: "textarea", placeholder: "Ej. cerró por llamada, manda documentos mañana" }], confirm: "Cerrar venta", area: "atencion" });
    if (data) done = await post("close-sale", { plan: data.plan, note: data.note }, "Venta cerrada: el cliente se queda con Atención");
  }
  if (action === "schedule_call") {
    const current = caseCall(c);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
    const data = await ask({ title: current ? "Cambiar llamada agendada" : "Agendar llamada", text: "Hora de la Ciudad de México. Te llega un aviso ese día a las 9:00 a. m. y otro a la hora de la llamada.", fields: [
      { name: "date", label: "Fecha", type: "date", required: true, value: current?.date || today },
      { name: "time", label: "Hora", type: "time", required: true, value: current?.time || "" },
      { name: "note", label: "Nota (opcional)", type: "textarea", value: current?.note || "", placeholder: "Ej. explicarle su cálculo de pensión" },
    ], confirm: "Agendar", area: "atencion" });
    if (data) done = await post("schedule-call", { date: data.date, time: data.time, note: data.note }, "Llamada agendada");
  }
  if (action === "call_done") {
    const data = await ask({ title: "Llamada hecha", fields: [{ name: "note", label: "¿Cómo te fue? (opcional)", type: "textarea", placeholder: "Ej. le expliqué su cálculo; manda documentos mañana" }], confirm: "Marcar como hecha", area: "atencion" });
    if (data) done = await post("call-done", { note: data.note }, "Llamada marcada como hecha");
  }
  if (action === "return_chat_mia") {
    const data = await ask({ title: "Regresar chat a Mia", text: "Mia vuelve a atender esta conversación con el proceso normal: se le asigna en Chatwoot, se quitan las etiquetas que la callan y el caso se cierra. Al cliente no le llega ningún mensaje.", fields: [{ name: "note", label: "¿Por qué regresa con Mia?", type: "textarea", required: true, placeholder: "Ej. ya resolví su duda de pago; quiere seguir con la venta" }], confirm: "Regresar a Mia", area: "atencion" });
    if (data) done = await post("return-chat-mia", { note: data.note }, "Chat regresado a Mia");
  }
  if (action === "move_area") {
    const targets = Object.entries(state.caseData?.move_targets || { capture: "Captura", validation: "Validación", validity: "Vigencia", payment: "Cobranza", clients: "Clientes" });
    const data = await ask({ title: "Pasar a área (venta)", text: "Se abre el expediente del cliente en el área que elijas; las etapas anteriores quedan marcadas como hechas. Salvo Clientes, el chat regresa a Mia para que siga el trámite (documentos, vigencia, pago). El caso se cierra. <strong>Al cliente no le llega ningún mensaje.</strong>", fields: [
      { name: "target", label: "Área", type: "select", required: true, value: "capture", options: targets, help: "Captura: aceptó y falta darlo de alta. Cobranza: ya tiene alta vigente o ya pagó. Clientes: ya es cliente y solo falta su seguimiento de pago." },
      { name: "plan", label: "Plan", type: "select", required: true, value: c.customer?.plan === "plan_2" ? "plan_2" : "plan_1", options: [["plan_1", "Plan 1 · $1,100 mensuales"], ["plan_2", "Plan 2 · $1,500 mensuales"]] },
      { name: "first_payment_date", label: "Fecha de su primer pago (solo para Clientes)", type: "date" },
      { name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. aceptó por llamada, manda documentos hoy" },
    ], confirm: "Pasar a área", area: "atencion" });
    if (data && data.target === "clients" && !data.first_payment_date) { toast("Para pasarlo a Clientes indica la fecha de su primer pago", "bad"); return; }
    if (data) done = await post("move-area", data, "Expediente abierto en el área elegida");
  }
  if (action === "close_dead") {
    const data = await ask({ title: "Cerrar caso muerto", text: "Se cierra el caso sin venta. Si el cliente tiene un expediente en trámite, se cancela, y Mia ya no le contesta ni le manda seguimientos (queda en Omitidos de Chats de Mia). Los clientes ya completados no se cancelan.", fields: [{ name: "reason", label: "Motivo", type: "textarea", required: true, placeholder: "Ej. no contesta desde hace 2 semanas / ya no le interesa / número equivocado" }], confirm: "Cerrar caso", danger: true, area: "atencion" });
    if (data) done = await post("close-dead", { reason: data.reason }, "Caso cerrado sin venta");
  }
  if (action === "return_mia") {
    const data = await ask({ title: "Regresar a Mia", text: "Mia volverá a atender esta conversación con el proceso normal de venta.", fields: [{ name: "note", label: "¿Por qué regresa con Mia?", type: "textarea", required: true }], confirm: "Regresar a Mia", area: "atencion" });
    if (data) done = await post("return-to-mia", { note: data.note }, "Conversación regresada a Mia");
  }
  if (action === "assign") {
    const people = await run(() => api("/operations/api/cases/people"));
    if (!people) return;
    const options = people.items.map(p => [p.username, `${p.name}${p.chatwoot_agent_id ? "" : " (sin ID de Chatwoot)"}`]);
    if (!options.length) return toast("No hay personas activas en Atención a Clientes. Agrégalas desde Admin.", "bad");
    const data = await ask({ title: "Reasignar caso", fields: [{ name: "username", label: "Responsable", type: "select", options, value: c.assignee?.username || options[0][0] }], confirm: "Reasignar", area: "supervision" });
    if (data) done = await post("assign", { username: data.username }, "Caso reasignado");
  }
  if (done) { await openCase(c.case_id); if (state.view === "atencion") await renderView(); }
}

// ── Avisos (sonido, aviso del sistema y Web Push) ──────────────────────
// Llegan por el canal en vivo (SSE) mientras la página está abierta y por Web Push al celular o la
// computadora aunque esté cerrada. Cada persona recibe solo lo de sus áreas o lo que le asignaron.
const notifyState = { supported: false, permission: "default", subscribed: false, publicKey: null, devices: 0, unread: 0, ios: false, standalone: false };
const BASE_TITLE = document.title;

function urlKey(base64) {
  const pad = "=".repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}

async function initNotifications() {
  notifyState.ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  notifyState.standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  notifyState.supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  notifyState.permission = "Notification" in window ? Notification.permission : "unsupported";
  try {
    const info = await api("/operations/api/push/key");
    notifyState.publicKey = info.public_key; notifyState.devices = info.devices || 0;
    if (notifyState.supported && info.enabled) {
      const reg = await navigator.serviceWorker.register("/operations/sw.js", { scope: "/operations" });
      const sub = await reg.pushManager.getSubscription();
      notifyState.subscribed = Boolean(sub) && notifyState.permission === "granted";
      // Si el servidor perdió la suscripción (p. ej. se cambiaron las llaves), se vuelve a registrar.
      if (sub && notifyState.permission === "granted") await api("/operations/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } }).catch(() => {});
    }
  } catch {}
  navigator.serviceWorker?.addEventListener?.("message", event => {
    const url = event.data?.url ? new URL(event.data.url, location.origin) : null;
    const id = url?.pathname.match(/^\/operations\/sales\/([^/]+)/)?.[1];
    if (id) openSale(decodeURIComponent(id));
    const caseId = url?.searchParams.get("case");
    const chatId = url?.searchParams.get("chat");
    const chatView = "chats";
    if (chatId && state.me.areas.some(a => a.key === chatView)) { (state.view === chatView ? openMiaChat(chatId) : go(chatView).then(() => openMiaChat(chatId))); return; }
    if (caseId) { if (state.view !== "atencion" && state.me.areas.some(a => a.key === "atencion")) go("atencion").then(() => openCase(caseId)); else openCase(caseId); }
  });
}

function notifyBoxHtml() {
  const n = notifyState;
  if (n.subscribed) return `<div class="notify-box on"><span>🔔 Avisos activados</span><button class="btn quiet small" data-act="push-test">Probar</button></div>`;
  if (n.ios && !n.standalone) return `<div class="notify-box"><span>🔔 Para recibir avisos en iPhone: botón Compartir → “Agregar a inicio” y abre Operations desde ese ícono.</span></div>`;
  if (!n.supported) return `<div class="notify-box"><span>🔔 Este navegador no permite avisos; sí sonarán mientras la página esté abierta.</span></div>`;
  if (n.permission === "denied") return `<div class="notify-box"><span>🔕 Avisos bloqueados. Actívalos en el candado junto a la dirección de la página.</span></div>`;
  return `<div class="notify-box"><button class="btn small primary" data-act="push-enable">🔔 Activar avisos</button><small>Te avisamos de expedientes nuevos de tu área, asignaciones, atrasos y comprobantes, aunque la página esté cerrada.</small></div>`;
}

function refreshNotifyBox() {
  const box = document.getElementById("notify-box");
  if (box) box.innerHTML = notifyBoxHtml();
}

async function enablePush() {
  unlockSound();
  try {
    const permission = await Notification.requestPermission();
    notifyState.permission = permission;
    if (permission !== "granted") { refreshNotifyBox(); return toast("No se activaron los avisos.", "bad"); }
    const reg = await navigator.serviceWorker.register("/operations/sw.js", { scope: "/operations" });
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(notifyState.publicKey) });
    const result = await api("/operations/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
    notifyState.subscribed = true; notifyState.devices = result.devices || 1;
    refreshNotifyBox();
    toast("Avisos activados en este dispositivo.");
  } catch (error) {
    toast(`No se pudieron activar los avisos: ${error.message}`, "bad");
  }
}

async function testPush() {
  unlockSound();
  try { await api("/operations/api/push/test", { method: "POST", body: {} }); } catch (error) { toast(error.message, "bad"); }
}

let audioCtx = null;
function unlockSound() {
  try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === "suspended") audioCtx.resume(); } catch {}
}
document.addEventListener("pointerdown", unlockSound, { once: true });

// 17-nov: sonido de alerta elegido por Dirección (archivo /operations/pwa/alerta.mp3). Se carga una vez; si no se
// puede (sin red o el navegador no lo decodifica), suena el tono de siempre.
let alertBuffer = null, alertLoading = null;
function loadAlertSound() {
  if (alertBuffer || alertLoading || !audioCtx) return alertLoading;
  alertLoading = fetch("/operations/pwa/alerta.mp3").then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))
    .then(data => new Promise((resolve, reject) => audioCtx.decodeAudioData(data, resolve, reject)))
    .then(buffer => { alertBuffer = buffer; return buffer; })
    .catch(() => { alertLoading = null; return null; });
  return alertLoading;
}
document.addEventListener("pointerdown", () => { unlockSound(); loadAlertSound(); }, { once: true });

// Tono de aviso (28-oct: más fuerte, más largo y repetido dos veces). Problemas y atrasos llevan un tono más grave.
function playChime(kind) {
  try {
    unlockSound();
    if (!audioCtx) return;
    if (alertBuffer) {
      const src = audioCtx.createBufferSource(); const gain = audioCtx.createGain();
      src.buffer = alertBuffer; gain.gain.value = 1;
      src.connect(gain); gain.connect(audioCtx.destination); src.start();
      return;
    }
    loadAlertSound();
    const notes = kind === "issue" || kind === "overdue" || kind === "cold_lead" || kind === "hot_lead" ? [784, 659, 523] : [659, 880, 1175];
    const NOTE = 0.32, GAP = 0.05, PAUSE = 0.45;
    const round = notes.length * (NOTE + GAP) + PAUSE;
    // Compresor: sube el volumen percibido sin que se distorsione.
    const out = audioCtx.createDynamicsCompressor();
    out.threshold.value = -18; out.ratio.value = 6;
    out.connect(audioCtx.destination);
    for (let r = 0; r < 2; r++) {
      notes.forEach((freq, i) => {
        const t = audioCtx.currentTime + 0.02 + r * round + i * (NOTE + GAP);
        for (const [type, level, mult] of [["triangle", 0.9, 1], ["sine", 0.35, 2]]) {
          const osc = audioCtx.createOscillator(); const gain = audioCtx.createGain();
          osc.type = type; osc.frequency.value = freq * mult;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(level, t + 0.02);
          gain.gain.setValueAtTime(level, t + NOTE * 0.55);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + NOTE);
          osc.connect(gain).connect(out); osc.start(t); osc.stop(t + NOTE + 0.02);
        }
      });
    }
  } catch {}
}

const URGENT_KINDS = new Set(["issue", "overdue", "cold_lead", "hot_lead"]);

// Contador de la pestaña Notificaciones sin redibujar toda la página.
function renderShellBadge() {
  const btn = document.querySelector('[data-go="notificaciones"]');
  if (!btn) return;
  btn.querySelector(".nav-count")?.remove();
  if (state.unreadNotifications) btn.insertAdjacentHTML("beforeend", `<span class="nav-count alert" title="${state.unreadNotifications} sin leer">${state.unreadNotifications}</span>`);
}

// Abre a donde lleva el aviso (expediente, chat de Mia, caso de Atención o pestaña) y lo marca leído.
async function openNotification(n) {
  if (n.id && !n.read_at) {
    try { const r = await api("/operations/api/notifications/read", { method: "POST", body: { ids: [n.id] } }); state.unreadNotifications = r.unread; renderShellBadge(); } catch {}
  }
  const has = key => state.me.areas.some(a => a.key === key);
  const url = n.url ? new URL(n.url, location.origin) : null;
  const saleId = n.sale_id || url?.pathname.match(/^\/operations\/sales\/([^/]+)/)?.[1];
  if (saleId) return openSale(decodeURIComponent(saleId));
  const chatId = url?.searchParams.get("chat"), caseId = url?.searchParams.get("case"), area = url?.searchParams.get("area"), tab = url?.searchParams.get("tab");
  const chatView = "chats";
  if (chatId && has(chatView)) { if (state.view !== chatView) await go(chatView); return openMiaChat(chatId); }
  if (caseId && has("atencion")) { if (state.view !== "atencion") await go("atencion"); return openCase(caseId); }
  if (area && has(area)) { if (tab) state.answersTab = tab; if (state.view !== area) return go(area); return renderView(); }
  if (state.view === "notificaciones") renderView();
}

const NOTE_ICON = { hot_lead: "🔥", cold_lead: "⏳", issue: "⚠️", overdue: "⏰", assigned: "👤", customer: "💬", payment: "💳", info: "ℹ️" };
async function renderNotifications(view) {
  let data;
  try { data = await api("/operations/api/notifications"); }
  catch (error) { view.innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  state.notifications = data.items || [];
  state.unreadNotifications = data.unread || 0;
  renderShellBadge();
  const filter = state.noteFilter === "unread" ? "unread" : "all";
  const items = state.notifications.filter(n => filter === "all" || !n.read_at);
  view.innerHTML = `
    <div class="view-head"><div><h1>Notificaciones</h1><p>Tus avisos de los últimos 14 días. Toca uno para abrirlo.</p></div></div>
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Filtro">
        <button data-note-filter="all" aria-pressed="${filter === "all"}">Todas (${state.notifications.length})</button>
        <button data-note-filter="unread" aria-pressed="${filter === "unread"}">Sin leer (${data.unread || 0})</button>
      </div>
      ${data.unread ? `<button class="btn" data-note-act="read-all">Marcar todas como leídas</button>` : ""}
    </div>
    ${items.length ? `<div class="note-list">${items.map(n => `<button type="button" class="note-row ${n.read_at ? "" : "unread"} ${URGENT_KINDS.has(n.kind) ? "urgent" : ""}" data-note="${esc(n.id)}">
        <span class="note-icon" aria-hidden="true">${NOTE_ICON[n.kind] || "🔔"}</span>
        <span class="note-main"><strong>${esc(n.title)}</strong>${n.body ? `<span>${esc(n.body)}</span>` : ""}</span>
        <small class="mono muted">${esc(dateTime(n.at))}${n.read_at ? "" : " · sin leer"}</small>
      </button>`).join("")}</div>`
      : `<div class="empty"><strong>${filter === "unread" ? "No tienes avisos sin leer" : "Todavía no tienes avisos"}</strong>${filter === "unread" ? "Ya revisaste todo." : "Aquí aparecerán los avisos de expedientes, clientes listos para comprar, atrasos y casos."}</div>`}`;
}

function updateTitle() { document.title = notifyState.unread ? `(${notifyState.unread}) ${BASE_TITLE}` : BASE_TITLE; }
document.addEventListener("visibilitychange", () => { if (!document.hidden) { notifyState.unread = 0; updateTitle(); } });

function handleNotify(n) {
  playChime(n.kind);
  notifyToast(n, URGENT_KINDS.has(n.kind));
  if (n.id) {
    state.unreadNotifications = (state.unreadNotifications || 0) + 1;
    if (state.view === "notificaciones") renderView(); else renderShellBadge();
  }
  if (document.hidden) { notifyState.unread += 1; updateTitle(); }
  // Sin Web Push en este dispositivo: aviso del sistema mientras la página siga abierta.
  if (document.hidden && !notifyState.subscribed && "Notification" in window && Notification.permission === "granted") {
    try {
      const note = new Notification(n.title || "MARTCOM Operations", { body: n.body || "", tag: n.sale_id ? `${n.sale_id}:${n.kind}` : undefined, icon: "/operations/pwa/icon-192.png" });
      const chatId = n.url ? new URL(n.url, location.origin).searchParams.get("chat") : null;
      const chatView = "chats";
      note.onclick = () => { window.focus(); if (n.sale_id) openSale(n.sale_id); else if (chatId) (state.view === chatView ? openMiaChat(chatId) : go(chatView).then(() => openMiaChat(chatId))); note.close(); };
    } catch {}
  }
}

// ── Eventos de la interfaz ─────────────────────────────────────────────
document.addEventListener("click", async event => {
  const personRow = event.target.closest("[data-client-person-row]");
  if (personRow) { state.filter.clientAssignee = personRow.dataset.clientPersonRow; return renderView(); }
  const target = event.target.closest("[data-feedback-filter], [data-go], [data-note], [data-note-filter], [data-note-act], [data-act], [data-sale], [data-sale-act], [data-filter], [data-flow], [data-sale-link], [data-admin-tab], [data-user-act], [data-settings-act], [data-case], [data-case-act], [data-case-filter], [data-open-sale], [data-mia-chat], [data-mia-act], [data-mia-filter], [data-mia-days], [data-mia-sort], [data-mia-page], [data-answer-act], [data-answers-tab], [data-rate]");
  if (!target) return;
  if (target.dataset.go) return go(target.dataset.go);
  if (target.dataset.noteFilter) { state.noteFilter = target.dataset.noteFilter; return renderView(); }
  if (target.dataset.noteAct === "read-all") { try { const r = await api("/operations/api/notifications/read", { method: "POST", body: {} }); state.unreadNotifications = r.unread; } catch (error) { toast(error.message, "bad"); } return renderView(); }
  if (target.dataset.note) { const n = (state.notifications || []).find(i => i.id === target.dataset.note); if (n) return openNotification(n); return; }
  if (target.dataset.act === "logout") return logout();
  if (target.dataset.act === "push-enable") return enablePush();
  if (target.dataset.act === "push-test") return testPush();
  if (target.dataset.act === "password") return changePassword();
  if (target.dataset.act === "mia-toggle") return toggleMia();
  if (target.dataset.act === "close-panel") return closePanel();
  if (target.dataset.act === "close-case") return closeCasePanel();
  if (target.dataset.act === "add-note") { target.disabled = true; try { await addNote(); } finally { target.disabled = false; } return; }
  if (target.dataset.act === "reload-chat" && state.miaChatId) return loadChat(`/operations/api/mia-chats/${state.miaChatId}/conversation`, state.miaChatId);
  if (target.dataset.act === "reload-chat") return state.caseId ? loadChat(`/operations/api/cases/${encodeURIComponent(state.caseId)}/conversation`, state.caseId) : state.saleId && loadSaleChat(state.saleId);
  if (target.dataset.rate) { target.disabled = true; try { await rateMiaReply(target); } finally { target.disabled = false; } return; }
  if (target.dataset.answersTab) { state.answersTab = target.dataset.answersTab; return renderView(); }
  if (target.dataset.feedbackFilter) { state.feedbackFilter = target.dataset.feedbackFilter; return renderView(); }
  if (target.dataset.answerAct) { target.disabled = true; try { await miaAnswerAction(target); } finally { target.disabled = false; } return; }
  if (target.dataset.miaChat) return openMiaChat(target.dataset.miaChat);
  if (target.dataset.miaAct) { target.disabled = true; try { await miaChatAction(target.dataset.miaAct); } finally { target.disabled = false; } return; }
  if (target.dataset.miaFilter) { state.miaFilter = target.dataset.miaFilter; state.miaPage = 1; return renderView(); }
  if (target.dataset.miaSort) { state.miaSort = target.dataset.miaSort; state.miaPage = 1; return renderView(); }
  if (target.dataset.miaDays) { state.miaDays = Number(target.dataset.miaDays); state.miaPage = 1; return renderView(); }
  if (target.dataset.miaPage) { state.miaPage = Number(target.dataset.miaPage); await renderView(); document.getElementById("view")?.scrollIntoView?.({ block: "start" }); window.scrollTo?.({ top: 0 }); return; }
  if (target.dataset.case) return openCase(target.dataset.case);
  if (target.dataset.caseAct) { target.disabled = true; try { await caseAction(target.dataset.caseAct); } finally { target.disabled = false; } return; }
  if (target.dataset.caseFilter) { state.caseFilter = target.dataset.caseFilter; return renderView(); }
  if (target.dataset.openSale) { closeCasePanel(); return openSale(target.dataset.openSale); }
  if (target.dataset.act === "goto-chat") { event.preventDefault(); return document.getElementById("sale-chat-section")?.scrollIntoView({ behavior: "smooth" }); }
  if (target.dataset.sale) return openSale(target.dataset.sale);
  if (target.dataset.saleLink) { event.preventDefault(); return openSale(target.dataset.saleLink); }
  if (target.dataset.saleAct) { target.disabled = true; try { await saleAction(target.dataset.saleAct); } finally { target.disabled = false; } return; }
  if (target.dataset.filter) { state.filter[target.dataset.filter] = target.dataset.value; return state.view === "supervision" ? drawSupervision(document.getElementById("view")) : renderView(); }
  if (target.dataset.flow) { state.filter.queue = target.dataset.flow; if (state.view === "observador") renderView(); else drawSupervision(document.getElementById("view")); document.querySelector(".section-gap")?.scrollIntoView({ behavior: "smooth" }); return; }
  if (target.dataset.adminTab) { state.adminTab = target.dataset.adminTab; return renderView(); }
  if (target.dataset.userAct) return userAction(target.dataset.userAct, target.dataset.user);
  if (target.dataset.settingsAct) return settingsAction(target.dataset.settingsAct);
});

document.addEventListener("change", event => {
  const check = event.target.closest("[data-check]");
  if (check) toggleCheck(check.dataset.check, check.checked);
  // Aprendizaje semanal: elegir otra semana.
  const pick = event.target.closest("select[data-weekly-pick]");
  if (pick) { state.weeklyId = pick.value || null; renderView(); }
  // 9-dic: Atención a Clientes — filtro por persona asignada y orden.
  const caseAgent = event.target.closest("select[data-case-agent]");
  if (caseAgent) { state.caseAgent = caseAgent.value; renderView(); }
  const caseSort = event.target.closest("select[data-case-sort]");
  if (caseSort) { state.caseSort = caseSort.value; renderView(); }
  // 7-dic: Clientes — Supervisión filtra por responsable.
  const person = event.target.closest("select[data-client-person]");
  if (person) { state.filter.clientAssignee = person.value; renderView(); }
});

// Redibuja una vista sin quitar el buscador que se está usando (12-nov): el mismo <input> se queda en su lugar,
// con lo escrito, el cursor y el foco, aunque la lista llegue mientras la persona sigue tecleando.
function setViewHtml(view, html) {
  const live = view.querySelector("[data-search]");
  const hadFocus = live && document.activeElement === live;
  const caret = hadFocus ? [live.selectionStart, live.selectionEnd] : null;
  view.innerHTML = html;
  const fresh = view.querySelector("[data-search]");
  if (live && fresh && fresh.placeholder === live.placeholder) {
    fresh.replaceWith(live);
    if (hadFocus) { live.focus({ preventScroll: true }); try { live.setSelectionRange(caret[0], caret[1]); } catch {} }
  }
}

// Buscador (12-nov): la búsqueda va al servidor y la vista se redibuja al llegar la respuesta. Antes, lo que se
// escribía mientras tanto se perdía y el cursor saltaba ("se traba y no deja poner otro número"). Ahora se guarda
// lo último escrito, se respeta al redibujar y, si cambió, se busca otra vez; una respuesta vieja no pisa a una nueva.
let typedSearch = null;
let searchSeq = 0;
function restoreSearchInput() {
  const next = document.querySelector("[data-search]");
  if (!next || typedSearch === null) return;
  if (next.value !== typedSearch) next.value = typedSearch;
  if (document.activeElement !== next) {
    next.focus({ preventScroll: true });
    const end = next.value.length;
    try { next.setSelectionRange(end, end); } catch {}
  }
}
const onSearch = debounce(async value => {
  state.filter.search = value;
  state.miaPage = 1;
  const seq = ++searchSeq;
  if (state.view === "supervision") drawSupervision(document.getElementById("view"));
  else await renderView();
  if (seq !== searchSeq) return;
  restoreSearchInput();
  if (typedSearch !== null && typedSearch !== value) onSearch(typedSearch);
}, 350);
document.addEventListener("input", event => {
  if (!event.target.matches("[data-search]")) return;
  typedSearch = event.target.value;
  onSearch(event.target.value);
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.getElementById("panel") && !document.querySelector("dialog[open]")) closePanel();
});

boot();
