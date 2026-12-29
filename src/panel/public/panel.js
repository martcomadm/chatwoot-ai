const KEY = "mia_panel_key";
const DAYS = [[1, "L", "lunes"], [2, "M", "martes"], [3, "M", "miércoles"], [4, "J", "jueves"], [5, "V", "viernes"], [6, "S", "sábado"], [0, "D", "domingo"]];
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let key = "", data = null, chats = [], filter = "all", selected = null, view = location.hash === "#auditoria" ? "audit" : "advisors", saving = Promise.resolve();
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

/* ---------- Auditoría ---------- */
const FILTERS = [
  ["all", "Todos", () => true], ["flag", "Con avisos", c => c.avisos.length], ["todo", "Por revisar", c => !c.revision],
  ["con_mia", "Con Mía", c => c.status === "con_mia"], ["sin_asesor", "Sin asesor", c => ["sin_asesor", "sin_asignar"].includes(c.status)],
  ["asignado", "Con asesor", c => c.status === "asignado"], ["cerrado", "Cerrados", c => c.status === "cerrado"], ["error", "Marcados con error", c => c.revision?.result === "error"],
];
const when = ms => ms ? new Date(ms).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const plain = text => String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function tag(c) {
  const [text, tone] = { con_mia: ["Con Mía", ""], sin_asesor: ["Sin asesor", "bad"], sin_asignar: ["Sin asignar", "bad"], asignado: [c.asesor, "ok"], cerrado: [c.asesor ? `Cerrado · ${c.asesor}` : "Cerrado", ""] }[c.status];
  return `<span class="tag ${tone}">${esc(text)}</span>`;
}
const reviewTag = r => !r ? "" : `<span class="tag ${r.result === "bien" ? "ok" : "bad"}">${r.result === "bien" ? "Revisado: bien" : "Revisado: con error"}</span>${r.nuevos ? '<span class="tag">Mensajes nuevos</span>' : ""}`;
function renderAudit() {
  $("auditFilter").innerHTML = FILTERS.map(([id, label, test]) => [id, label, chats.filter(test).length]).filter(([id, , n]) => n || ["all", "flag", "todo", filter].includes(id))
    .map(([id, label, n]) => `<button type="button" data-filter="${id}" aria-pressed="${id === filter}">${label} <b>${n}</b></button>`).join("");
  const test = FILTERS.find(f => f[0] === filter)[2], q = plain($("search").value.trim());
  const rows = chats.filter(c => test(c) && (!q || plain([c.id, c.nombre, c.asesor, c.necesidad].join(" ")).includes(q)));
  $("auditList").innerHTML = rows.map(c => `<button type="button" class="chat" data-chat="${c.id}" ${c.id === selected ? 'aria-current="true"' : ""}>
    <span class="top"><b>${esc(c.nombre || "Sin nombre")}</b><small>${esc(when($("by").value === "entrada" ? c.creado : c.actividad))}</small></span>
    <span class="last">${esc(c.ultimo || "Sin mensajes")}</span>
    <span class="tags">${tag(c)}${reviewTag(c.revision)}</span>
    ${c.avisos.map(text => `<span class="flag">${esc(text)}</span>`).join("")}</button>`).join("") || `<p class="empty">${chats.length ? "Ningún chat coincide." : "No han entrado chats en este periodo."}</p>`;
}
let auditSeq = 0;
const isoDay = back => new Date(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date()) + "T00:00:00Z") - back * 864e5).toISOString().slice(0, 10);
function syncDates() {
  const period = $("period").value;
  if (period !== "custom") {
    $("to").value = isoDay(period === "yesterday" ? 1 : 0);
    $("from").value = isoDay({ today: 0, yesterday: 1 }[period] ?? Number(period) - 1);
  }
}
async function loadAudit() {
  const seq = ++auditSeq;
  syncDates();
  const query = new URLSearchParams({ desde: $("from").value, hasta: $("to").value, por: $("by").value });
  $("updated").textContent = "Buscando…";
  let result;
  try { result = await api(`/audit?${query}`); }
  catch (error) { if (seq === auditSeq) $("updated").textContent = "No se actualizó"; throw error; }
  if (seq !== auditSeq) return;
  chats = result.items;
  $("auditNotice").innerHTML = result.truncated ? '<p class="notice">El periodo tiene demasiados chats o es muy antiguo. Solo se buscó en los más recientes, así que pueden faltar algunos.</p>' : "";
  $("updated").textContent = `Actualizado ${new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}`;
  renderAudit();
  const row = chats.find(c => c.id === selected);
  if (row && current && row.actividad > current.actividad) await openChat(selected, true);
}
let current = null;
function messageHtml(m) {
  if (m.who === "sistema") return `<p class="sys">${esc(m.texto)} · ${esc(when(m.hora))}</p>`;
  const files = m.archivos.map(f => f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">Abrir ${esc(f.tipo.toLowerCase())}</a>` : `<span>${esc(f.tipo)}</span>`).join("");
  return `<div class="msg ${m.who}"><small>${esc(m.nombre)} · ${esc(when(m.hora))}</small>${m.texto ? `<p>${esc(m.texto)}</p>` : ""}${files}</div>`;
}
function renderCase(c) {
  const data = c.datos ? Object.entries(c.datos).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="${v || k === "NSS" ? "" : "none"}">${esc(v ?? (k === "NSS" ? "No lo dio" : "Falta"))}</dd></div>`).join("") : "";
  $("caseInfo").innerHTML = `<h2>${esc(c.nombre || "Sin nombre")}</h2><p class="tags">${tag(c)} <a href="${esc(c.url)}" target="_blank" rel="noopener">Abrir en Chatwoot</a></p>
    ${c.avisos.map(text => `<p class="flag">${esc(text)}</p>`).join("")}${c.motivo ? `<p>Se asignó porque: ${esc(c.motivo)}</p>` : ""}
    ${data ? `<dl>${data}</dl>` : '<p class="hint">Mía no participó en este chat.</p>'}`;
  const box = $("messages"), bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = (c.incompleto ? '<p class="sys">Se muestran los 200 mensajes más recientes.</p>' : "") + c.mensajes.map(messageHtml).join("");
  if (bottom) box.scrollTop = box.scrollHeight;
}
async function openChat(id, refresh = false) {
  if (!refresh) {
    selected = id; current = null; renderAudit();
    $("auditLayout").classList.add("open");
    $("auditDetail").innerHTML = '<p class="empty">Abriendo chat…</p>';
  }
  let c;
  try { c = await api(`/audit/${id}`); }
  catch (error) { if (selected === id && !refresh) $("auditDetail").innerHTML = `<button type="button" class="back" data-back>Volver a la lista</button><p class="empty">${esc(error.message)}</p>`; return; }
  if (selected !== id) return;
  current = c;
  if (!refresh) {
    $("auditDetail").innerHTML = `<button type="button" class="back" data-back>Volver a la lista</button><div id="caseInfo"></div><div id="messages" class="messages" tabindex="0" aria-label="Conversación"></div>
      <form id="review"><label for="note">Nota de la revisión</label><textarea id="note" rows="2" maxlength="2000" placeholder="Qué estuvo bien o qué hay que corregir"></textarea>
      <div class="actions"><button type="button" data-result="bien" class="primary">Está bien</button><button type="button" data-result="error" class="danger">Tiene un error</button><button type="button" data-result="" class="plain" id="undo">Quitar revisión</button><small id="reviewed"></small></div></form>`;
    $("note").value = c.revision?.note || "";
  }
  renderCase(c); renderReview();
  if (!refresh) $("messages").scrollTop = $("messages").scrollHeight;
}
function renderReview() {
  const r = current.revision;
  $("undo").hidden = !r;
  $("reviewed").textContent = r ? `${r.result === "bien" ? "Marcado bien" : "Marcado con error"} el ${when(Date.parse(r.at))}${r.nuevos ? ". Hay mensajes nuevos." : ""}` : "";
}
$("auditDetail").addEventListener("submit", event => event.preventDefault());
$("auditDetail").addEventListener("click", async event => {
  if (event.target.closest("[data-back]")) { $("auditLayout").classList.remove("open"); return; }
  const button = event.target.closest("[data-result]");
  if (!button || !current) return;
  const target = current, result = button.dataset.result || null;
  button.disabled = true;
  try {
    const saved = await api(`/audit/${target.id}/review`, { method: "PUT", body: JSON.stringify({ result, note: $("note").value, activityAt: target.actividad }) });
    target.revision = saved.revision && { ...saved.revision, nuevos: false };
    const row = chats.find(c => c.id === target.id);
    if (row) row.revision = target.revision;
    if (current === target) { if (!result) $("note").value = ""; renderReview(); }
    renderAudit(); toast("Guardado");
  } catch (error) { toast(`No se guardó: ${error.message}`, true); }
  button.disabled = false;
});
$("auditList").addEventListener("click", event => { const b = event.target.closest("[data-chat]"); if (b) openChat(Number(b.dataset.chat)); });
$("auditFilter").addEventListener("click", event => { const b = event.target.closest("[data-filter]"); if (b) { filter = b.dataset.filter; renderAudit(); } });
$("search").addEventListener("input", renderAudit);
const reload = () => loadAudit().catch(e => toast(e.message, true));
$("period").addEventListener("change", () => { if ($("period").value === "custom") $("from").focus(); else reload(); });
$("by").addEventListener("change", reload);
for (const id of ["from", "to"]) $(id).addEventListener("change", () => {
  $("period").value = "custom";
  if (!$("from").value || !$("to").value) return;
  if ($("from").value > $("to").value) $(id === "from" ? "to" : "from").value = $(id).value;
  reload();
});

async function show(next) {
  view = next;
  document.querySelectorAll("[data-view]").forEach(b => b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  $("advisors").hidden = view !== "advisors"; $("audit").hidden = view !== "audit"; document.body.classList.toggle("wide", view === "audit");
  history.replaceState(null, "", view === "audit" ? "#auditoria" : location.pathname);
  await (view === "audit" ? loadAudit() : loadAdvisors());
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => show(b.dataset.view).catch(e => toast(e.message, true))));
async function enter() {
  await show(view);
  try { sessionStorage.setItem(KEY, key); } catch {}
  $("login").hidden = true; $("app").hidden = false;
}
$("login").addEventListener("submit", event => { event.preventDefault(); key = $("key").value.trim(); $("loginError").textContent = ""; enter().catch(e => { $("loginError").textContent = e.message; }); });
$("logout").addEventListener("click", () => logout());
setInterval(() => { if (!$("app").hidden && !document.hidden && view === "audit" && $("from").value && $("to").value >= isoDay(0)) loadAudit().catch(() => {}); }, 30000);
if (key) enter().catch(() => {});
