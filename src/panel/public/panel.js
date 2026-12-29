const KEY = "mia_panel_key";
const DAYS = [[1, "L", "lunes"], [2, "M", "martes"], [3, "M", "miércoles"], [4, "J", "jueves"], [5, "V", "viernes"], [6, "S", "sábado"], [0, "D", "domingo"]];
const STATUS = { con_mia: "Con Mía", sin_asesor: "Sin asesor", asignado: "Asignados", atendido: "Atendidos aparte" };
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let key = "", data = null, chats = [], filter = "", view = "advisors", saving = Promise.resolve();
try { key = sessionStorage.getItem(KEY) || ""; } catch {}

async function api(path, options = {}) {
  const response = await fetch("/panel/api" + path, { ...options, headers: { "Content-Type": "application/json", "x-inspector-admin-token": key } });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) logout(body.error);
  if (!response.ok) throw new Error(body.error || "No se pudo conectar. Intenta de nuevo.");
  return body;
}
function logout(message = "") {
  key = "";
  try { sessionStorage.removeItem(KEY); } catch {}
  $("app").hidden = true; $("login").hidden = false; $("loginError").textContent = message; $("key").value = ""; $("key").focus();
}
let toastTimer;
function toast(text, bad = false) {
  $("toast").textContent = text; $("toast").className = "show" + (bad ? " bad" : "");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").className = ""; }, bad ? 6000 : 1800);
}

function advisorRow(a) {
  const days = DAYS.map(([day, letter, name]) => `<label title="${name}"><input type="checkbox" data-day="${day}" aria-label="${esc(a.name)}: ${name}" ${a.days.includes(day) ? "checked" : ""} ${a.active ? "" : "disabled"}><span>${letter}</span></label>`).join("");
  const info = a.missing ? '<small class="error">Ya no existe en Chatwoot</small>' : `<small>${a.today === 1 ? "1 chat hoy" : a.today + " chats hoy"}</small>`;
  return `<div class="row${a.active ? "" : " off"}" data-id="${a.id}">
    <label class="switch"><input type="checkbox" data-active aria-label="${esc(a.name)} recibe chats" ${a.active ? "checked" : ""}><i></i></label>
    <div class="who"><b>${esc(a.name)}</b>${a.active || a.today || a.missing ? info : ""}</div>
    <div class="days">${days}</div>
    <button type="button" class="remove" data-remove aria-label="Quitar a ${esc(a.name)}">Quitar</button></div>`;
}
const removedRow = a => `<div class="row off" data-id="${a.id}"><div class="who"><b>${esc(a.name)}</b></div><button type="button" class="restore" data-restore aria-label="Regresar a ${esc(a.name)}">Regresar</button></div>`;
function renderAdvisors() {
  const visible = data.advisors.filter(a => !a.hidden), removed = data.advisors.filter(a => a.hidden && !a.missing);
  const known = visible.filter(a => a.active || a.days.length), others = visible.filter(a => !a.active && !a.days.length);
  const notes = [];
  if (!data.enabled) notes.push("La asignación automática está apagada en el servidor (AUTO_HANDOFF).");
  if (data.uncovered.length) notes.push(`Nadie recibe chats en: ${data.uncovered.join(", ")}. Esos días los clientes se quedan esperando con Mía.`);
  if (!data.directoryOk) notes.push("No se pudo leer la lista de usuarios de Chatwoot. Solo aparecen los asesores ya guardados.");
  $("notices").innerHTML = notes.map(text => `<p class="notice">${esc(text)}</p>`).join("");
  $("nextLabel").textContent = `Hoy, ${data.todayName}, el siguiente chat es para`;
  $("nextName").textContent = data.queue[0] || "nadie";
  $("nextRest").textContent = data.queue.length > 1 ? `Después: ${data.queue.slice(1).join(", ")}` : "";
  $("advisorList").innerHTML = known.map(advisorRow).join("") || '<p class="empty">Todavía no hay asesores. Prende a alguien en la lista de abajo.</p>';
  $("others").hidden = !others.length;
  if (!known.length) $("others").open = true;
  $("others").querySelector("summary").textContent = `Otros usuarios de Chatwoot (${others.length})`;
  $("otherList").innerHTML = others.map(advisorRow).join("");
  $("removed").hidden = !removed.length;
  $("removed").querySelector("summary").textContent = `Quitados (${removed.length})`;
  $("removedList").innerHTML = removed.map(removedRow).join("");
}
async function loadAdvisors() { data = await api("/advisors"); renderAdvisors(); }

$("advisors").addEventListener("change", event => {
  const row = event.target.closest(".row");
  if (!row) return;
  const advisor = data.advisors.find(a => a.id === Number(row.dataset.id));
  if (event.target.matches("[data-active]")) {
    advisor.active = event.target.checked;
    if (advisor.active && !advisor.days.length) advisor.days = [1, 2, 3, 4, 5];
  } else {
    const day = Number(event.target.dataset.day);
    const days = event.target.checked ? [...advisor.days, day] : advisor.days.filter(d => d !== day);
    if (!days.length) { event.target.checked = true; toast("Para que no reciba chats, apágalo con el interruptor.", true); return; }
    advisor.days = days;
  }
  const body = JSON.stringify({ name: advisor.name, active: advisor.active, days: advisor.days });
  const focus = event.target.getAttribute("aria-label");
  saving = saving.then(async () => {
    try { await api(`/advisors/${advisor.id}`, { method: "PUT", body }); toast("Guardado"); }
    catch (error) { toast(`No se guardó: ${error.message}`, true); }
    await loadAdvisors();
    document.querySelector(`[aria-label="${CSS.escape(focus)}"]`)?.focus();
  }).catch(() => {});
});

$("advisors").addEventListener("click", event => {
  const button = event.target.closest("[data-remove],[data-restore]");
  if (!button) return;
  const advisor = data.advisors.find(a => a.id === Number(button.closest(".row").dataset.id));
  const removing = button.matches("[data-remove]");
  if (removing && advisor.active && !confirm(`¿Quitar a ${advisor.name}?\n\nYa no recibirá chats nuevos. Su usuario de Chatwoot y sus chats actuales no cambian.`)) return;
  button.disabled = true;
  const body = JSON.stringify({ name: advisor.name, active: false, days: [] });
  saving = saving.then(async () => {
    try { await api(`/advisors/${advisor.id}`, { method: removing ? "DELETE" : "PUT", body }); toast(removing ? `Quitaste a ${advisor.name}` : `${advisor.name} está de vuelta en Otros usuarios`); }
    catch (error) { toast(`No se guardó: ${error.message}`, true); }
    await loadAdvisors();
  }).catch(() => {});
});

function situation(c) {
  if (c.status === "asignado") return `<span class="tag ok">${esc(c.asesor)}</span><small>${esc(c.motivo)}</small>`;
  if (c.status === "sin_asesor") return `<span class="tag bad">Sin asesor</span><small>${esc(c.error)}</small>`;
  if (c.status === "atendido") return '<span class="tag">Atendido aparte</span>';
  return `<span class="tag">Con Mía</span><small>${c.faltan.length ? "Falta: " + esc(c.faltan.join(", ")) : "Datos completos"}</small>`;
}
function renderChats() {
  const count = status => chats.filter(c => c.status === status).length;
  $("statusFilter").innerHTML = [["", "Todos", chats.length], ...Object.entries(STATUS).map(([id, label]) => [id, label, count(id)])]
    .filter(([id, , n]) => !id || n || id === filter)
    .map(([id, label, n]) => `<button type="button" data-status="${id}" aria-pressed="${id === filter}">${label} <b>${n}</b></button>`).join("");
  const rows = chats.filter(c => !filter || c.status === filter);
  const time = value => value ? new Date(value).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  $("chatRows").innerHTML = rows.map(c => `<tr><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.nombre || "Sin nombre")}</a><small>#${c.id}</small></td><td>${esc(c.necesidad || "Sin dato")}</td><td>${situation(c)}</td><td class="time">${esc(time(c.hora))}</td></tr>`).join("") || '<tr><td colspan="4" class="empty">No hay chats en este periodo.</td></tr>';
}
async function loadChats() { chats = (await api(`/chats?days=${$("days").value}`)).items; renderChats(); }
$("statusFilter").addEventListener("click", event => { const b = event.target.closest("[data-status]"); if (b) { filter = b.dataset.status; renderChats(); } });
$("days").addEventListener("change", () => loadChats().catch(e => toast(e.message, true)));

async function show(next) {
  view = next;
  document.querySelectorAll("[data-view]").forEach(b => b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  $("advisors").hidden = view !== "advisors"; $("chats").hidden = view !== "chats";
  await (view === "chats" ? loadChats() : loadAdvisors());
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => show(b.dataset.view).catch(e => toast(e.message, true))));
async function enter() {
  await show(view);
  try { sessionStorage.setItem(KEY, key); } catch {}
  $("login").hidden = true; $("app").hidden = false;
}
$("login").addEventListener("submit", event => { event.preventDefault(); key = $("key").value.trim(); $("loginError").textContent = ""; enter().catch(e => { $("loginError").textContent = e.message; }); });
$("logout").addEventListener("click", () => logout());
setInterval(() => { if (!$("app").hidden && !document.hidden && view === "chats") loadChats().catch(() => {}); }, 30000);
if (key) enter().catch(() => {});
