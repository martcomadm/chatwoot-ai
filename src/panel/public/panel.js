const DAYS = [[1, "L", "lunes"], [2, "M", "martes"], [3, "M", "miércoles"], [4, "J", "jueves"], [5, "V", "viernes"], [6, "S", "sábado"], [0, "D", "domingo"]];
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let me = null, data = null, chats = [], filter = "all", selected = null, view = { "#asesores": "advisors", "#auditoria": "audit", "#estadisticas": "stats", "#desempeno": "team", "#usuarios": "users" }[location.hash] || "home", saving = Promise.resolve();

async function api(path, options = {}) {
  const response = await fetch("/panel/api" + path, { ...options, headers: { "Content-Type": "application/json", "x-mia-panel": "1" } });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && me) leave(body.error);
  if (!response.ok) throw new Error(body.error || "No se pudo conectar. Intenta de nuevo.");
  return body;
}
// Al salir se recarga la página para que no quede ningún dato a la vista.
function leave(message = "") {
  me = null;
  try { sessionStorage.setItem("mia_aviso", message); } catch {}
  location.reload();
}
// Círculo con iniciales. Cada persona conserva siempre su color.
function avatar(name) {
  const words = String(name || "?").trim().split(/\s+/).filter((word, i) => !i || !/^(?:de|del|la|las|los|y)$/i.test(word)), text = ((words[0]?.[0] || "?") + (words[1]?.[0] || "")).toUpperCase();
  const tone = [...String(name || "")].reduce((sum, c) => sum + c.codePointAt(0), 0) % 5 + 1;
  return `<span class="ava a${tone}" aria-hidden="true">${esc(text)}</span>`;
}
let toastTimer;
function toast(text, bad = false) {
  $("toast").textContent = text; $("toast").className = "show" + (bad ? " bad" : "");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").className = ""; }, bad ? 6000 : 1800);
}

const PRESENCE = { online: "Disponible", busy: "Ocupado", offline: "Desconectado" };
const presence = a => PRESENCE[a.estado] ? `<span class="pres ${a.estado}">${PRESENCE[a.estado]}</span>` : "";
function shareRow(a) {
  const mode = `<select data-share aria-label="Cómo recibe chats ${esc(a.name)}"><option value="turno" ${a.percent ? "" : "selected"}>Recibe por turno</option><option value="porcentaje" ${a.percent ? "selected" : ""}>Recibe un porcentaje</option></select>`;
  if (!a.percent) return `<div class="share">${mode}</div>`;
  return `<div class="share on">${mode}<label><input type="number" min="1" max="100" data-percent value="${a.percent}" aria-label="Porcentaje de ${esc(a.name)}">% de los chats nuevos</label>
    <label class="check"><input type="checkbox" data-directo aria-label="${esc(a.name)}: sin que Mía escriba" ${a.directo ? "checked" : ""}> Asignar en cuanto llega, sin que Mía escriba</label>
    <label class="check"><input type="checkbox" data-fijo aria-label="${esc(a.name)}: aunque no esté Disponible" ${a.fijo ? "checked" : ""}> Aunque no esté Disponible, y no quitarle sus chats</label></div>`;
}
function advisorRow(a) {
  const days = DAYS.map(([day, letter, name]) => `<label title="${name}"><input type="checkbox" data-day="${day}" aria-label="${esc(a.name)}: ${name}" ${a.days.includes(day) ? "checked" : ""} ${a.active ? "" : "disabled"}><span>${letter}</span></label>`).join("");
  const info = a.missing ? '<small class="error">Ya no existe en Chatwoot</small>' : `<small>${presence(a)}${a.today === 1 ? "1 chat hoy" : a.today + " chats hoy"}</small>`;
  return `<div class="row${a.active ? "" : " off"}" data-id="${a.id}">
    <label class="switch"><input type="checkbox" data-active aria-label="${esc(a.name)} recibe chats" ${a.active ? "checked" : ""}><i></i></label>
    ${avatar(a.name)}<div class="who"><b>${esc(a.name)}</b>${a.active || a.today || a.missing ? info : ""}</div>
    <div class="days">${days}</div>
    <button type="button" class="soft out" data-remove aria-label="Quitar a ${esc(a.name)}">Quitar</button>${a.active ? shareRow(a) : ""}</div>`;
}
const removedRow = a => `<div class="row off" data-id="${a.id}"><div class="who"><b>${esc(a.name)}</b></div><button type="button" class="soft" data-restore aria-label="Regresar a ${esc(a.name)}">Regresar</button></div>`;
function renderAdvisors() {
  const visible = data.advisors.filter(a => !a.hidden), removed = data.advisors.filter(a => a.hidden && !a.missing);
  const known = visible.filter(a => a.active || a.days.length), others = visible.filter(a => !a.active && !a.days.length);
  const notes = [];
  if (!data.enabled) notes.push("La asignación automática está apagada en el servidor (AUTO_HANDOFF).");
  if (data.uncovered.length) notes.push(`Nadie recibe chats en: ${data.uncovered.join(", ")}. Esos días los clientes se quedan esperando con Mía.`);
  if (!data.directoryOk) notes.push("No se pudo leer la lista de usuarios de Chatwoot. Solo aparecen los asesores ya guardados.");
  const shared = data.advisors.filter(a => a.active && a.percent);
  $("notices").innerHTML = notes.map(text => `<p class="notice">${esc(text)}</p>`).join("");
  const [first, ...rest] = data.queue;
  $("queue").innerHTML = first
    ? `<div class="nextup">${avatar(first)}<div><small>${shared.length ? "Por turno, el siguiente es" : "El siguiente chat es para"}</small><b>${esc(first)}</b></div></div>${rest.length ? `<div class="then">Después ${rest.map(name => `<span>${avatar(name)}${esc(name)}</span>`).join("")}</div>` : ""}`
    : data.scheduled ? `<div><b>Ningún asesor está Disponible en Chatwoot.</b><br><small>Los chats esperan y se asignan en cuanto alguien se ponga Disponible.</small></div>`
      : `<div><b>Hoy, ${esc(data.todayName)}, nadie recibe chats.</b><br><small>Prende a un asesor y marca este día.</small></div>`;
  if (shared.length) {
    const left = 100 - shared.reduce((sum, a) => sum + a.percent, 0);
    $("queue").insertAdjacentHTML("beforeend", `<p class="split">${shared.map(a => `<b>${esc(a.name)}</b> recibe ${a.percent}% de los chats nuevos`).join("; ")}. ${left ? `El otro ${left}% se reparte por turno.` : "No queda nada para repartir por turno."}</p>`);
  }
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
  } else if (event.target.matches("[data-share]")) {
    const used = data.advisors.filter(a => a.active && a.id !== advisor.id).reduce((sum, a) => sum + a.percent, 0);
    if (event.target.value === "porcentaje" && used >= 100) { event.target.value = "turno"; toast("Los porcentajes ya suman 100.", true); return; }
    Object.assign(advisor, event.target.value === "porcentaje" ? { percent: Math.min(50, 100 - used), directo: true, fijo: true } : { percent: 0, directo: false, fijo: false });
  } else if (event.target.matches("[data-percent]")) {
    const value = Number(event.target.value);
    if (!Number.isInteger(value) || value < 1 || value > 100) { event.target.value = advisor.percent; toast("Escribe un porcentaje de 1 a 100.", true); return; }
    advisor.percent = value;
  } else if (event.target.matches("[data-directo]")) advisor.directo = event.target.checked;
  else if (event.target.matches("[data-fijo]")) advisor.fijo = event.target.checked;
  else {
    const day = Number(event.target.dataset.day);
    const days = event.target.checked ? [...advisor.days, day] : advisor.days.filter(d => d !== day);
    if (!days.length) { event.target.checked = true; toast("Para que no reciba chats, apágalo con el interruptor.", true); return; }
    advisor.days = days;
  }
  const body = JSON.stringify({ name: advisor.name, active: advisor.active, days: advisor.days, percent: advisor.percent, directo: advisor.directo, fijo: advisor.fijo });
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

/* ---------- Claro / oscuro ---------- */
const THEME = "mia_panel_tema", systemDark = matchMedia("(prefers-color-scheme: dark)");
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").querySelector("span").textContent = theme === "dark" ? "Modo claro" : "Modo oscuro";
}
const savedTheme = () => { try { return localStorage.getItem(THEME); } catch { return null; } };
setTheme(document.documentElement.dataset.theme);
$("theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(next);
  try { localStorage.setItem(THEME, next); } catch {}
});
systemDark.addEventListener("change", event => { if (!savedTheme()) setTheme(event.matches ? "dark" : "light"); });

/* ---------- Auditoría ---------- */
const FILTERS = [
  ["all", "Todos", c => c.asignado], ["flag", "Con avisos", c => c.avisos.length], ["todo", "Por revisar", c => c.asignado && !c.revision],
  ["open", "Aún con Mía", c => !c.asignado], ["cerrado", "Cerrados", c => c.status === "cerrado"], ["error", "Con error", c => c.revision?.result === "error"],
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
  $("auditList").innerHTML = rows.map(c => `<button type="button" class="chat" data-chat="${c.id}" ${c.id === selected ? 'aria-current="true"' : ""}>${avatar(c.nombre)}<span class="c">
    <span class="top"><b>${esc(c.nombre || "Sin nombre")}</b><small>${esc(when({ entrada: c.creado, asignado: c.asignado }[$("by").value] || c.actividad))}</small></span>
    <span class="last">${esc(c.ultimo || "Sin mensajes")}</span>
    <span class="tags">${tag(c)}${reviewTag(c.revision)}</span>
    ${c.avisos.map(text => `<span class="flag">${esc(text)}</span>`).join("")}</span></button>`).join("") || `<p class="empty">${chats.length ? "Ningún chat coincide." : "Mía no ha asignado chats en este periodo."}</p>`;
}
let auditSeq = 0;
const isoDay = back => new Date(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date()) + "T00:00:00Z") - back * 864e5).toISOString().slice(0, 10);
function syncDates(period = $("period").value, from = $("from"), to = $("to")) {
  if (period !== "custom") {
    to.value = isoDay(period === "yesterday" ? 1 : 0);
    from.value = isoDay({ today: 0, yesterday: 1 }[period] ?? Number(period) - 1);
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
  const data = c.datos ? Object.entries(c.datos).map(([k, v]) => `<li class="${v || k === "NSS" ? "" : "none"}"><small>${esc(k)}</small><b>${esc(v ?? (k === "NSS" ? "No lo dio" : "Falta"))}</b></li>`).join("") : "";
  const first = c.turnos?.[0]?.nombre || c.asignado_a, lost = (c.turnos || []).map(t => t.nombre);
  const story = [c.asignado && `Mía lo asignó a ${first} el ${when(c.asignado).replace(/\.$/, "")}.`, c.motivo, lost.length && `${lost.join(", ")} no ${lost.length === 1 ? "contestó" : "contestaron"} a tiempo y pasó a ${c.asignado_a}.`].filter(Boolean).join(" ");
  $("caseInfo").innerHTML = `<h2>${esc(c.nombre || "Sin nombre")}</h2><p class="tags">${tag(c)}<a href="${esc(c.url)}" target="_blank" rel="noopener">Abrir en Chatwoot</a></p>
    ${c.avisos.map(text => `<p class="flag">${esc(text)}</p>`).join("")}${story ? `<p>${esc(story)}</p>` : ""}${data ? `<ul class="got">${data}</ul>` : ""}`;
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
  catch (error) { if (selected === id && !refresh) $("auditDetail").innerHTML = `<button type="button" class="back linkish" data-back>Volver a la lista</button><p class="empty">${esc(error.message)}</p>`; return; }
  if (selected !== id) return;
  current = c;
  if (!refresh) {
    $("auditDetail").innerHTML = `<button type="button" class="back linkish" data-back>Volver a la lista</button><div id="caseInfo"></div><div id="messages" class="messages" tabindex="0" aria-label="Conversación"></div>
      <form id="review"><label for="note">¿Cómo se atendió este chat?</label><textarea id="note" rows="2" maxlength="2000" placeholder="Escribe una nota si hace falta"></textarea>
      <div class="actions"><button type="button" data-result="bien" class="primary">Está bien</button><button type="button" data-result="error" class="danger">Tiene un error</button><button type="button" data-result="" class="linkish" id="undo">Quitar revisión</button><button type="button" class="soft" id="nextChat" hidden>Siguiente por revisar</button><small id="reviewed"></small></div></form>`;
    $("note").value = c.revision?.note || "";
  }
  renderCase(c); renderReview();
  if (!refresh) $("messages").scrollTop = $("messages").scrollHeight;
}
const nextPending = () => chats.find(c => c.asignado && !c.revision && c.id !== selected);
function renderReview() {
  const r = current.revision;
  $("undo").hidden = !r;
  $("nextChat").hidden = !r || !nextPending();
  $("reviewed").textContent = r ? `${r.result === "bien" ? "Marcado bien" : "Marcado con error"}${r.by ? ` por ${r.by}` : ""} el ${when(Date.parse(r.at))}${r.nuevos ? ". Hay mensajes nuevos." : ""}` : "";
}
$("auditDetail").addEventListener("submit", event => event.preventDefault());
$("auditDetail").addEventListener("click", async event => {
  if (event.target.closest("[data-back]")) { $("auditLayout").classList.remove("open"); return; }
  if (event.target.closest("#nextChat")) { const next = nextPending(); if (next) openChat(next.id); return; }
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
dateFilters("", reload, ["period", "from", "to", "by"]);

/* ---------- Estadísticas ---------- */
const KINDS = { directo: "Asignación directa", datos: "Datos completos", sin_respuesta: "Dejó de contestarle a Mía", pide_asesor: "Pidió un asesor", pago: "Reportó un pago", molestia: "Estaba molesto", especial: "Trámite especial", proveedor: "Proveedor", otro: "Otro" };
const DAY_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const hourText = h => h === 0 || h === 24 ? "12 a.m." : h === 12 ? "12 p.m." : h < 12 ? `${h} a.m.` : `${h - 12} p.m.`;
function span(ms) {
  if (ms === null || ms === undefined) return "Sin datos";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(m / 1440)} d${Math.floor(m % 1440 / 60) ? ` ${Math.floor(m % 1440 / 60)} h` : ""}`;
}
const share = (a, b) => b ? `${Math.round(a / b * 100)}%` : "Sin datos";
const chatsText = n => n === 1 ? "1 chat" : `${n} chats`;
const tile = (label, value, note, attention = false) => `<div class="tile${attention ? " attn" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
function bars(items, text = item => String(item.n)) {
  const max = Math.max(...items.map(item => item.n), 1);
  return `<div class="bars">${items.map(item => `<div class="bar" data-tip="${esc(item.label)}: ${esc(item.tip || item.n)}"><span>${esc(item.label)}</span><i><u style="width:${item.n / max * 100}%"></u></i><b>${esc(text(item))}</b></div>`).join("")}</div>`;
}
const box = (title, note, body, wide = false) => `<section class="card${wide ? " wide" : ""}"><h2>${esc(title)}</h2>${note ? `<p class="hint">${esc(note)}</p>` : ""}${body}</section>`;
function heatmap(rows) {
  const max = Math.max(...rows.flat());
  if (!max) return '<p class="empty">Sin mensajes en este periodo.</p>';
  return `<div class="scroll"><table class="heat"><thead><tr><th></th>${Array.from({ length: 24 }, (_, h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${[1, 2, 3, 4, 5, 6, 0].map(d => `<tr><th scope="row">${DAY_LONG[d]}</th>${rows[d].map((n, h) => { const p = n / max; return `<td data-tip="${DAY_LONG[d]}, ${hourText(h)}: ${n} ${n === 1 ? "mensaje" : "mensajes"}" class="${p > .55 ? "dark" : ""}${p > .75 ? " max" : ""}" style="background:${n ? `color-mix(in srgb, var(--mark) ${Math.round(12 + p * 88)}%, var(--card))` : "transparent"}">${n || ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function columns(items) {
  const max = Math.max(...items.map(i => i.n), 1);
  return `<div class="scroll"><div class="cols">${items.map(i => `<div class="col" data-tip="${esc(i.tip)}"><b>${i.n || ""}</b><i style="height:${i.n / max * 130}px"></i><span>${esc(i.label)}</span></div>`).join("")}</div></div>`;
}
const readingNotes = s => [s.pendientes && `Leyendo ${chatsText(s.pendientes)} de Chatwoot. Los números se completan solos.`, s.sin_leer && `No se pudieron leer ${chatsText(s.sin_leer)}. Se intenta de nuevo en un minuto.`, s.truncated && "El periodo tiene demasiados chats o es muy antiguo; pueden faltar algunos."].filter(Boolean).map(t => `<p class="notice">${esc(t)}</p>`).join("");
function renderStats(s) {
  const c = s.settings, minutes = `${c.target} min`;
  $("sSettings").querySelector("summary").textContent = `Atención de ${hourText(c.from)} a ${hourText(c.to)}, contestar en ${minutes} o menos${c.rotar ? "; si no, pasa al siguiente asesor" : ""}. Cambiar`;
  $("sNotice").innerHTML = readingNotes(s);
  if (!s.asignados && !s.con_mia) { $("sBody").innerHTML = `<p class="empty">${s.pendientes ? "Calculando…" : "Mía no ha asignado chats en este periodo."}</p>`; return; }
  const advisorRows = s.asesores.map(a => `<tr><th scope="row">${esc(a.nombre)}</th><td>${a.asignados}</td><td class="${a.sin_contestar ? "warn" : ""}">${a.sin_contestar}</td><td class="${a.perdidos ? "warn" : ""}">${a.perdidos}</td><td>${esc(span(a.primera.mediana))}</td><td>${esc(span(a.primera.p90))}</td><td>${esc(share(a.cumplen, a.medibles))}</td><td>${esc(span(a.siguientes.mediana))}</td><td>${a.cerrados}</td></tr>`).join("");
  const dayLabel = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
  const hours = s.horas.filter(h => h.n);
  const extra = (label, value, note) => `<div><dt><span>${esc(label)}</span><small>${esc(note)}</small></dt><dd>${esc(value)}</dd></div>`;
  $("sBody").innerHTML = `<div class="tiles">
    ${tile("Contestados a tiempo", share(s.cumplen, s.medibles), `${s.cumplen} de ${chatsText(s.medibles)}, en ${minutes} o menos`, s.medibles >= 5 && s.cumplen / s.medibles < .8)}
    ${tile("Lo que tarda un asesor en contestar", span(s.primera.mediana), "Tiempo usual de su primera respuesta")}
    ${tile("Sin primera respuesta", s.sin_contestar, `de ${chatsText(s.asignados)} asignados`, s.sin_contestar > 0)}
    ${tile("Clientes esperando ahora", s.esperando.length, s.esperando.length ? `El que más: ${span(s.esperando[0].espera)}` : "Todos están atendidos", s.esperando.length > 0)}
  </div><div class="cards">
    ${box("Recomendaciones para el equipo", "", s.recomendaciones.items.length
      ? `<div class="advice">${s.recomendaciones.items.map(x => `<div><h3>${x.urgente ? '<span class="tag bad">Urgente</span> ' : ""}${esc(x.titulo)}</h3><p class="hint">${esc(x.detalle)}</p><p>${esc(x.accion)}</p></div>`).join("")}</div>${s.recomendaciones.suficientes ? "" : '<p class="hint">Con 10 chats asignados o más aparecerán otras recomendaciones.</p>'}`
      : `<p>${s.recomendaciones.suficientes ? "No se detectó nada por corregir en este periodo." : "Hacen falta al menos 10 chats asignados en el periodo para recomendar algo."}</p>`, true)}
    ${box("Otros tiempos", "", `<dl class="more">
      ${extra("Mía contesta en", span(s.mia.mediana), s.mia.n ? `9 de cada 10 veces, en ${span(s.mia.p90)} o menos` : "Sin respuestas")}
      ${extra("De que escribe a que se asigna", span(s.asignacion.mediana), s.asignacion.n ? `9 de cada 10 veces, en ${span(s.asignacion.p90)} o menos` : "Sin asignaciones")}
      ${extra("Respuestas siguientes del asesor", span(s.siguientes.mediana), `${s.siguientes.n} respuestas medidas`)}
      ${extra("Mensajes fuera de horario", share(s.fuera_horario, s.mensajes_cliente), `${s.fuera_horario} de ${s.mensajes_cliente} mensajes`)}
    </dl>`, true)}
    ${box("Por asesor", "Los tiempos son los usuales: la mitad de los chats tardó menos y la otra mitad, más.", advisorRows ? `<div class="scroll"><table><thead><tr><th>Asesor</th><th>Asignados</th><th>Sin contestar</th><th>Se le quitaron</th><th>Primera respuesta</th><th>9 de cada 10</th><th>A tiempo</th><th>Siguientes</th><th>Cerrados</th></tr></thead><tbody>${advisorRows}</tbody></table></div>` : '<p class="empty">Sin chats asignados.</p>', true)}
    ${s.esperando.length ? box("Clientes esperando respuesta ahora", "", `<div class="scroll"><table><thead><tr><th>Cliente</th><th>Lo atiende</th><th>Espera</th></tr></thead><tbody>${s.esperando.slice(0, 15).map(w => `<tr><th scope="row"><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.nombre || "Sin nombre")}</a></th><td>${esc(w.asesor)}</td><td>${esc(span(w.espera))}</td></tr>`).join("")}</tbody></table></div>${s.esperando.length > 15 ? `<p class="hint">Y ${s.esperando.length - 15} más.</p>` : ""}`, true) : ""}
    ${box("Cuánto tarda el asesor en contestar", "Chats según su primera respuesta.", bars(s.distribucion.map(d => ({ ...d, tip: `${chatsText(d.n)} (${share(d.n, s.asignados)})` }))))}
    ${box("A qué hora se contesta más lento", "Tiempo usual en cada hora.", hours.length ? bars(hours.map(h => ({ label: hourText(h.hora), n: h.mediana, tip: `${span(h.mediana)} en ${chatsText(h.n)}`, chats: h.n })), i => span(i.n)) : '<p class="empty">Sin respuestas todavía.</p>')}
    ${box("Cuándo escriben los clientes", "Mensajes por día de la semana y hora (0 a 23).", heatmap(s.calor), true)}
    ${s.dias.length > 1 ? box("Chats asignados por día", "", columns(s.dias.map(d => ({ label: dayLabel(d.fecha), n: d.asignados, tip: `${dayLabel(d.fecha)}: ${chatsText(d.asignados)}, a tiempo ${share(d.cumplen, d.medibles)}` }))), true) : ""}
    ${s.motivos.length ? box("Por qué se asignaron", `Con todos los datos: ${share(s.completos, s.asignados)}.`, bars(s.motivos.map(m => ({ ...m, label: KINDS[m.label] || m.label })))) : ""}
    ${s.necesidades.length ? box("Qué buscan los clientes", "Un cliente puede buscar varias cosas.", bars(s.necesidades.slice(0, 8))) : ""}
  </div>`;
}
let statsSeq = 0, statsTimer = null, settingsLoaded = false;
async function loadStats() {
  const seq = ++statsSeq;
  clearTimeout(statsTimer);
  syncDates($("sPeriod").value, $("sFrom"), $("sTo"));
  $("sUpdated").textContent = "Calculando…";
  let s;
  try { s = await api(`/stats?${new URLSearchParams({ desde: $("sFrom").value, hasta: $("sTo").value, horario: $("sMode").value })}`); }
  catch (error) { if (seq === statsSeq) $("sUpdated").textContent = "No se actualizó"; throw error; }
  if (seq !== statsSeq) return;
  $("sUpdated").textContent = `Actualizado ${new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}`;
  if (!settingsLoaded) {
    settingsLoaded = true;
    $("setFrom").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${hourText(h)}</option>`).join("");
    $("setTo").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h + 1}">${hourText(h + 1)}</option>`).join("");
    $("setDays").innerHTML = DAYS.map(([day, letter, name]) => `<label title="${name}"><input type="checkbox" value="${day}" aria-label="${name}" ${s.settings.days.includes(day) ? "checked" : ""}><span>${letter}</span></label>`).join("");
    $("setFrom").value = s.settings.from; $("setTo").value = s.settings.to; $("setTarget").value = s.settings.target; $("setIdle").value = s.settings.espera; $("setRotate").checked = s.settings.rotar; $("setAvailable").checked = s.settings.disponibles;
  }
  renderStats(s);
  statsTimer = setTimeout(() => { if (view === "stats" && !$("app").hidden && !document.hidden) loadStats().catch(() => {}); }, s.pendientes ? 3000 : 60000);
}
const reloadStats = () => loadStats().catch(e => toast(e.message, true));
// Botones de periodo. Las fechas solo se muestran al elegir "Fechas".
function dateFilters(prefix, reload, ids = ["Period", "From", "To", "Mode"].map(name => prefix + name)) {
  const [period, from, to, mode] = ids.map($), segment = document.querySelector(`[data-for="${period.id}"]`), dates = document.querySelector(`[data-dates="${period.id}"]`);
  const paint = () => {
    segment.innerHTML = [...period.options].map(o => `<button type="button" data-value="${o.value}" aria-pressed="${o.value === period.value}">${esc(o.textContent)}</button>`).join("");
    dates.hidden = period.value !== "custom";
  };
  period.addEventListener("change", () => { paint(); if (period.value === "custom") { syncDates("7", from, to); from.focus(); } reload(); });
  segment.addEventListener("click", event => {
    const value = event.target.closest("[data-value]")?.dataset.value;
    if (!value) return;
    period.value = value; period.dispatchEvent(new Event("change"));
    if (value !== "custom") segment.querySelector(`[data-value="${value}"]`)?.focus();
  });
  mode.addEventListener("change", reload);
  for (const input of [from, to]) input.addEventListener("change", () => {
    if (!from.value || !to.value) return;
    if (from.value > to.value) (input === from ? to : from).value = input.value;
    reload();
  });
  paint();
}
dateFilters("s", reloadStats);
$("settingsForm").addEventListener("submit", async event => {
  event.preventDefault();
  const days = [...$("setDays").querySelectorAll("input:checked")].map(i => Number(i.value));
  try { await api("/stats/settings", { method: "PUT", body: JSON.stringify({ from: Number($("setFrom").value), to: Number($("setTo").value), target: Number($("setTarget").value), espera: Number($("setIdle").value), rotar: $("setRotate").checked, disponibles: $("setAvailable").checked, days }) }); toast("Guardado"); await loadStats(); }
  catch (error) { toast(error.message, true); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && view === "stats" && !$("app").hidden) reloadStats(); });
for (const id of ["sBody", "tPerson", "cBody"]) {
$(id).addEventListener("pointermove", event => {
  const mark = event.target.closest("[data-tip]"), tip = $("tip");
  tip.hidden = !mark;
  if (!mark) return;
  tip.textContent = mark.dataset.tip;
  tip.style.left = `${Math.min(event.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${Math.max(8, event.clientY - tip.offsetHeight - 10)}px`;
});
$(id).addEventListener("pointerleave", () => { $("tip").hidden = true; });
}

/* ---------- Desempeño ---------- */
let team = null, person = null, teamSeq = 0, teamTimer = null;
const rate = value => value === null ? "Sin datos" : `${Math.round(value * 100)}%`;
const clockText = m => { const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`; };
function renderTeam() {
  $("tNotice").innerHTML = readingNotes(team);
  if (!team.asesores.length) { $("tTeam").innerHTML = `<p class="empty">${team.pendientes ? "Calculando…" : "Mía no ha asignado chats en este periodo."}</p>`; $("tPerson").innerHTML = ""; return; }
  if (!team.asesores.some(a => a.id === person)) person = team.asesores[0].id;
  const e = team.equipo;
  const mood = a => !a.suficientes ? "Pocos chats para evaluar" : a.areas.some(x => x.urgente) ? "Tiene algo urgente" : a.areas.length ? `${a.areas.length} ${a.areas.length === 1 ? "cosa" : "cosas"} por mejorar` : "Va bien";
  const row = a => `<tr><th scope="row">${esc(a.nombre)}</th><td>${a.asignados}</td><td>${esc(a.chats_dia ?? "Sin datos")}</td><td>${rate(a.cumple)}</td><td>${esc(span(a.primera))}</td><td class="${a.sin_contestar + a.esperando ? "warn" : ""}">${a.sin_contestar + a.esperando}</td><td>${a.sin_seguimiento}</td><td>${a.ventas}</td></tr>`;
  const open = $("compare")?.open;
  $("tTeam").innerHTML = `${team.general.length ? box("Para todo el equipo", "", `<ul class="points">${team.general.map(t => `<li>${esc(t)}</li>`).join("")}</ul>`) : ""}
    <div class="picker" role="group" aria-label="Elegir asesor">${team.asesores.map(a => `<button type="button" data-person="${a.id}" aria-pressed="${a.id === person}">${avatar(a.nombre)}<span><b>${esc(a.nombre)}</b><small>${esc(mood(a))}</small></span></button>`).join("")}</div>
    <details id="compare" class="fold" ${open ? "open" : ""}><summary>Comparar a todos en una tabla</summary><div class="card scroll"><table><thead><tr><th>Asesor</th><th>Asignados</th><th>Chats por día</th><th>A tiempo</th><th>Primera respuesta</th><th>Esperando</th><th>Sin seguimiento</th><th>Ventas</th></tr></thead><tbody>${team.asesores.map(row).join("")}</tbody>
    <tfoot><tr><th scope="row">Equipo</th><td>${e.asignados}</td><td></td><td>${rate(e.cumple)}</td><td>${esc(span(e.primera))}</td><td>${e.esperando}</td><td>${e.sin_seguimiento}</td><td>${e.ventas}</td></tr></tfoot></table></div></details>`;
  renderPerson();
}
function renderPerson() {
  const a = team.asesores.find(x => x.id === person), e = team.equipo;
  const versus = value => team.asesores.length > 1 ? `Equipo: ${value}` : "";
  const chatLinks = list => list.length ? `<ul class="links">${list.slice(0, 8).map(c => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.nombre || `Chat ${c.id}`)}</a>${c.nota ? ` <small>${esc(c.nota)}</small>` : ""}</li>`).join("")}</ul>${list.length > 8 ? `<small>Y ${list.length - 8} más.</small>` : ""}` : "";
  const dayLabel = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
  $("tPerson").innerHTML = `<h2 class="person">${avatar(a.nombre)}${esc(a.nombre)}</h2>
    ${a.suficientes ? "" : `<p class="notice">Tiene muy pocos chats en este periodo para evaluar su desempeño. Solo se muestra lo urgente.</p>`}
    <div class="tiles">
      ${tile("Contesta a tiempo", rate(a.cumple), `${a.cumplen} de ${chatsText(a.medibles)}. ${versus(rate(e.cumple))}`, a.suficientes && a.cumple !== null && a.cumple < .8)}
      ${tile("Primera respuesta", span(a.primera), versus(span(e.primera)))}
      ${tile("Siguientes respuestas", span(a.siguientes), versus(span(e.siguientes)))}
      ${tile("Chats atendidos por día", a.chats_dia ?? "Sin datos", `${a.mensajes} mensajes en ${a.dias_activos} ${a.dias_activos === 1 ? "día" : "días"} con actividad`)}
      ${tile("Ventas", a.ventas, e.ventas ? `${rate(a.conversion)} de sus chats. ${versus(rate(e.conversion))}` : "Según la etiqueta venta de Chatwoot")}
      ${tile("Horario en que escribe", a.inicio === null ? "Sin datos" : `${clockText(a.inicio)} a ${clockText(a.fin)}`, "Primer y último mensaje de un día usual")}
      ${tile("Chats cerrados", a.cerrados, `de ${a.asignados} asignados${a.reasignados ? `; ${a.reasignados} pasaron a otra persona` : ""}`)}
      ${tile("Auditoría", a.revisados_bien + a.revisados_error ? `${a.revisados_bien} de ${a.revisados_bien + a.revisados_error} bien` : "Sin revisar", "Chats revisados en este periodo")}
    </div>
    <div class="cards">
      ${box("En qué puede mejorar", "", a.areas.length ? a.areas.map(x => `<div class="area${x.urgente ? " urgent" : ""}"><h3>${x.urgente ? '<span class="tag bad">Urgente</span> ' : ""}${esc(x.titulo)}</h3>${x.detalle ? `<p>${esc(x.detalle)}</p>` : ""}<p><b>Qué hacer:</b> ${esc(x.accion)}</p>${chatLinks(x.chats)}</div>`).join("") : `<p>${a.suficientes ? "No se detectó nada por corregir en este periodo." : "Nada urgente por ahora."}</p>`)}
      <div class="stack">${box("Lo que hace bien", "", a.fortalezas.length ? `<ul class="points">${a.fortalezas.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p>${a.suficientes ? "Nada destaca todavía con los datos de este periodo." : "Faltan chats para saberlo."}</p>`)}
      ${a.dias.length ? box("Chats atendidos cada día", "", columns(a.dias.map(d => ({ label: dayLabel(d.fecha), n: d.chats, tip: `${dayLabel(d.fecha)}: ${chatsText(d.chats)}, ${d.mensajes} mensajes` })))) : ""}</div>
    </div>`;
}
async function loadTeam() {
  const seq = ++teamSeq;
  clearTimeout(teamTimer);
  syncDates($("tPeriod").value, $("tFrom"), $("tTo"));
  $("tUpdated").textContent = "Calculando…";
  let result;
  try { result = await api(`/performance?${new URLSearchParams({ desde: $("tFrom").value, hasta: $("tTo").value, horario: $("tMode").value })}`); }
  catch (error) { if (seq === teamSeq) $("tUpdated").textContent = "No se actualizó"; throw error; }
  if (seq !== teamSeq) return;
  team = result;
  $("tUpdated").textContent = `Actualizado ${new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}`;
  renderTeam();
  if (team.pendientes) teamTimer = setTimeout(() => { if (view === "team" && !$("app").hidden) loadTeam().catch(() => {}); }, 3000);
}
dateFilters("t", () => loadTeam().catch(e => toast(e.message, true)));
$("tTeam").addEventListener("click", event => {
  const target = event.target.closest("[data-person]");
  if (!target) return;
  person = Number(target.dataset.person);
  $("tTeam").querySelectorAll("[data-person]").forEach(b => b.setAttribute("aria-pressed", String(b === target)));
  renderPerson();
  $("tPerson").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});

async function show(next) {
  view = next;
  document.querySelectorAll("[data-view]").forEach(b => b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  $("advisors").hidden = view !== "advisors"; $("audit").hidden = view !== "audit"; $("stats").hidden = view !== "stats"; $("home").hidden = view !== "home"; $("team").hidden = view !== "team"; $("users").hidden = view !== "users";
  history.replaceState(null, "", { advisors: "#asesores", audit: "#auditoria", stats: "#estadisticas", team: "#desempeno", users: "#usuarios" }[view] || location.pathname);
  await { audit: loadAudit, stats: loadStats, team: loadTeam, users: loadUsers, home: loadHome, advisors: () => sub === "log" ? loadLog() : loadAdvisors() }[view]();
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => show(b.dataset.view).catch(e => toast(e.message, true))));
async function enter(user) {
  // Inicio resume asesores y estadísticas: solo lo ve quien tiene ambas.
  me = { ...user, vistas: user.vistas.includes("stats") && user.vistas.includes("advisors") ? ["home", ...user.vistas] : user.vistas };
  document.querySelectorAll("[data-view]").forEach(b => { b.hidden = !me.vistas.includes(b.dataset.view); });
  $("meAvatar").innerHTML = avatar(me.nombre); $("meName").textContent = me.nombre; $("meRole").textContent = me.maestra ? "Emergencia" : { auditor: "Auditor", supervisor: "Supervisor", admin: "Administrador" }[me.rol];
  $("account").hidden = Boolean(me.maestra);
  $("login").hidden = true;
  if (me.temporal) { openPassword(true); return; }
  if (!me.vistas.includes(view)) view = me.vistas[0];
  $("app").hidden = false;
  await show(view);
}
let master = false;
$("useMaster").addEventListener("click", () => {
  master = !master;
  $("userField").hidden = master; $("user").required = !master; $("key").value = "";
  $("keyLabel").textContent = master ? "Clave maestra" : "Contraseña";
  $("useMaster").textContent = master ? "Entrar con mi usuario" : "Entrar con la clave maestra";
  $(master ? "key" : "user").focus();
});
$("login").addEventListener("submit", async event => {
  event.preventDefault();
  $("loginError").textContent = "";
  const button = $("login").querySelector(".primary"); button.disabled = true;
  try {
    const { user } = await api("/login", { method: "POST", body: JSON.stringify({ usuario: master ? "" : $("user").value, clave: $("key").value }) });
    if (!user.temporal) $("key").value = "";
    await enter(user).catch(e => toast(e.message, true));
  } catch (e) { $("loginError").textContent = e.message; $("key").select(); }
  button.disabled = false;
});
$("logout").addEventListener("click", async () => { await api("/logout", { method: "POST" }).catch(() => {}); leave(); });

function openPassword(forced = false) {
  $("passForm").reset(); $("passError").textContent = "";
  $("passHint").textContent = forced ? "Entraste con una contraseña temporal. Elige una que solo tú conozcas." : "";
  $("passOld").value = forced ? $("key").value : ""; $("key").value = "";
  $("passCancel").textContent = forced ? "Salir" : "Cancelar";
  $("passDialog").showModal();
  $($("passOld").value ? "passNew" : "passOld").focus();
}
$("account").addEventListener("click", () => { $("menu").open = false; openPassword(); });
document.addEventListener("click", event => { if (!event.target.closest("#menu")) $("menu").open = false; });
document.addEventListener("keydown", event => { if (event.key === "Escape" && $("menu").open) { $("menu").open = false; $("menu").querySelector("summary").focus(); } });
$("passCancel").addEventListener("click", () => { if (me?.temporal) $("logout").click(); else $("passDialog").close(); });
$("passDialog").addEventListener("cancel", event => { if (me?.temporal) event.preventDefault(); });
$("passForm").addEventListener("submit", async event => {
  event.preventDefault();
  if ($("passNew").value !== $("passAgain").value) { $("passError").textContent = "Las contraseñas nuevas no son iguales."; return; }
  try {
    await api("/me/password", { method: "PUT", body: JSON.stringify({ actual: $("passOld").value, nueva: $("passNew").value }) });
    const forced = me.temporal;
    $("passForm").reset(); $("passDialog").close(); toast("Contraseña guardada");
    if (forced) await enter((await api("/me")).user).catch(e => toast(e.message, true));
  } catch (error) { $("passError").textContent = error.message; }
});

/* ---------- Inicio ---------- */
let homeTimer = null;
async function loadHome() {
  clearTimeout(homeTimer);
  if (!$("homeBody").innerHTML) $("homeBody").innerHTML = '<p class="empty">Viendo cómo va el día…</p>';
  const range = new URLSearchParams({ desde: isoDay(6), hasta: isoDay(0) });
  const [advisors, stats, audit] = await Promise.allSettled([api("/advisors"), api(`/stats?${range}&horario=0`), api(`/audit?${range}`)]);
  if (!me) return;
  homeTimer = setTimeout(() => { if (view === "home" && !$("app").hidden && !document.hidden) loadHome().catch(() => {}); }, stats.value?.pendientes ? 4000 : 60000);
  if (advisors.status === "rejected" && stats.status === "rejected") { $("homeBody").innerHTML = `<p class="notice">${esc(advisors.reason.message)}</p>`; return; }
  renderHome(advisors.value, stats.value, audit.value);
}
function renderHome(a, s, audit) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  const hello = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
  const todo = (n, title, text, button, go, now = false, body = "") => `<div class="todo${now ? " now" : ""}"><span class="n">${esc(n)}</span><div class="t"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}${body}</div>${button ? `<button type="button" class="${now ? "primary" : "soft"}" data-go="${go}">${esc(button)}</button>` : ""}</div>`;
  const waiting = s?.esperando || [], stuck = (audit?.items || []).filter(c => c.status === "sin_asesor").length, review = (audit?.items || []).filter(c => c.asignado && !c.revision).length;
  const list = [];
  if (a && !a.enabled) list.push(todo("!", "La asignación automática está apagada", "Mía junta los datos, pero no pasa los chats a nadie. Se prende en EasyPanel (AUTO_HANDOFF).", "", "", true));
  if (a && !a.queue.length && a.scheduled) list.push(todo("!", "Ningún asesor está Disponible en Chatwoot", "Los chats esperan y se asignan en cuanto alguien se ponga Disponible.", "Ver asesores", "advisors", true));
  else if (a && !a.queue.length) list.push(todo("!", `Hoy, ${a.todayName}, nadie recibe chats`, "Los clientes se quedan esperando con Mía.", "Elegir asesores", "advisors", true));
  if (waiting.length) list.push(todo(waiting.length, waiting.length === 1 ? "Un cliente espera respuesta" : "Clientes esperan respuesta", "", "", "", true,
    `<ul class="people">${waiting.slice(0, 5).map(w => `<li><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.nombre || "Sin nombre")}</a><small>${esc(w.asesor)}, hace ${esc(span(w.espera))}</small></li>`).join("")}</ul>${waiting.length > 5 ? `<button type="button" class="linkish" data-go="stats">Ver los ${waiting.length}</button>` : ""}`));
  if (stuck) list.push(todo(stuck, stuck === 1 ? "Chat sin asesor" : "Chats sin asesor", "Mía ya tiene los datos y no pudo asignarlos.", "Ver chats", "audit:open", true));
  const missing = (a?.uncovered || []).filter(day => a.scheduled || day !== a.todayName);
  if (missing.length) list.push(todo(missing.length, missing.length === 1 ? "Un día sin asesores" : "Días sin asesores", `Falta alguien para: ${missing.join(", ")}.`, "Completar", "advisors"));
  if (review) list.push(todo(review, review === 1 ? "Chat por revisar" : "Chats por revisar", "De los últimos 7 días.", "Revisar", "audit:todo"));
  const tip = s?.recomendaciones?.items.find(x => !x.urgente);
  const today = s?.dias.find(d => d.fecha === isoDay(0));
  const urgent = list.filter(x => x.includes("todo now")).length;
  const name = me.maestra ? "" : `, ${me.nombre.split(" ")[0]}`;
  $("homeBody").innerHTML = `<h1 class="hello">${hello}${esc(name)}</h1>
    <p class="lead">${!s ? "No se pudieron leer los chats de Chatwoot. Se intenta de nuevo en un minuto." : urgent ? "Esto necesita atención ahora." : list.length ? "Nada urgente. Esto queda pendiente." : "Todo está al día. No hay nada pendiente."}</p>
    <div class="homegrid"><div>${list.join("") || `<div class="todo"><span class="n">0</span><div class="t"><h3>Sin pendientes</h3><p>Nadie espera respuesta y todos los chats están revisados.</p></div></div>`}</div>
    <div class="stack">
      <div class="card today"><h2>Hoy</h2><dl>
        <div><dt>Chats asignados</dt><dd>${s ? today?.asignados || 0 : "Sin datos"}</dd></div>
        <div><dt>Contestados a tiempo</dt><dd>${today ? share(today.cumplen, today.medibles) : "Sin datos"}</dd></div>
        <div><dt>Asesores recibiendo</dt><dd>${a ? a.queue.length : "Sin datos"}</dd></div></dl>
        ${a?.queue.length ? `<div class="nextup">${avatar(a.queue[0])}<div><small>El siguiente chat es para</small><b>${esc(a.queue[0])}</b></div></div>` : ""}
      </div>
      ${tip ? `<div class="card"><h2>Consejo de la semana</h2><h3>${esc(tip.titulo)}</h3><p class="hint">${esc(tip.detalle)}</p><p>${esc(tip.accion)}</p><button type="button" class="linkish" data-go="stats">Ver más recomendaciones</button></div>` : ""}
    </div></div>`;
}
$("homeBody").addEventListener("click", event => {
  const go = event.target.closest("[data-go]")?.dataset.go;
  if (!go) return;
  const [next, wanted] = go.split(":");
  if (wanted) { filter = wanted; $("period").value = "7"; document.querySelectorAll('[data-for="period"] button').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.value === "7"))); document.querySelector('[data-dates="period"]').hidden = true; }
  $("auditLayout").classList.remove("open");
  show(next).then(() => scrollTo(0, 0)).catch(e => toast(e.message, true));
});

/* ---------- Conexiones ---------- */
let sub = "turns", logSeq = 0, logData = null;
const timeText = ms => new Date(ms).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit", timeZone: "America/Mexico_City" });
function renderLog() {
  const chosen = $("cMode").value, people = new Map(logData.items.map(x => [String(x.id), x.nombre]));
  $("cMode").innerHTML = `<option value="">Todos los asesores</option>${[...people].sort((a, b) => a[1].localeCompare(b[1], "es")).map(([id, name]) => `<option value="${id}">${esc(name)}</option>`).join("")}`;
  $("cMode").value = people.has(chosen) ? chosen : "";
  $("cNote").textContent = logData.inicio ? `Se revisa cada minuto. Hay registro desde el ${when(logData.inicio)}` : "El registro empieza ahora. En un minuto aparecen los primeros datos.";
  const rows = logData.items.filter(x => !$("cMode").value || String(x.id) === $("cMode").value);
  const opened = new Set([...$("cBody").querySelectorAll("details[open]")].map(d => d.dataset.key));
  const days = new Map(logData.dias.map(d => [d.fecha, d]));
  const card = x => {
    const day = days.get(x.fecha), length = day.hasta - day.desde, key = `${x.fecha}-${x.id}`;
    const came = x.entrada === null ? "No se conectó" : `${x.entrada_exacta ? "Se conectó" : "Conectado desde antes de"} ${x.entrada_exacta ? "a las " : "las "}${timeText(x.entrada)}${x.conectado ? " y sigue conectado" : x.cruza ? " y siguió conectado después de medianoche" : x.sin_registro ? `; hay registro hasta las ${timeText(x.salida)}` : `, se desconectó a las ${timeText(x.salida)}`}`;
    const bits = x.entrada === null ? [] : [`Disponible ${span(x.disponible)}`, x.ocupado && `Ocupado ${span(x.ocupado)}`, x.desconexiones && `${x.desconexiones} ${x.desconexiones === 1 ? "desconexión" : "desconexiones"}`].filter(Boolean);
    return `<div class="conn">${avatar(x.nombre)}<div class="who"><b>${esc(x.nombre)}</b><small>${esc(came)}</small>
      <div class="line" role="img" aria-label="${esc([came, ...bits].join(". "))}">${x.tramos.filter(t => t.hasta > t.desde).map(t => `<i class="${t.estado}" data-tip="${PRESENCE[t.estado]}, de ${esc(timeText(t.desde))} a ${esc(timeText(t.hasta))}" style="left:${(t.desde - day.desde) / length * 100}%;width:${(t.hasta - t.desde) / length * 100}%"></i>`).join("")}</div>
      <div class="hours" aria-hidden="true"><span>12 a.m.</span><span>6 a.m.</span><span>12 p.m.</span><span>6 p.m.</span><span>12 a.m.</span></div>
      ${bits.length ? `<small>${esc(bits.join(", "))}</small>` : ""}
      ${x.entrada === null ? "" : `<details class="fold" data-key="${key}" ${opened.has(key) ? "open" : ""}><summary>Ver cada cambio</summary><ul class="changes">${x.tramos.map(t => `<li><time>${esc(timeText(t.desde))}</time><span class="pres ${t.estado}">${PRESENCE[t.estado]}</span>${t.exacto ? "" : "<small>ya estaba así</small>"}</li>`).join("")}</ul></details>`}</div></div>`;
  };
  const dates = [...new Set(rows.map(x => x.fecha))];
  $("cBody").innerHTML = dates.map(fecha => { const title = new Date(fecha + "T12:00:00Z").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }); return `<h2>${esc(title[0].toUpperCase() + title.slice(1))}</h2><div class="rows">${rows.filter(x => x.fecha === fecha).map(card).join("")}</div>`; }).join("") || '<p class="empty">No hay conexiones registradas en este periodo.</p>';
}
async function loadLog() {
  const seq = ++logSeq;
  syncDates($("cPeriod").value, $("cFrom"), $("cTo"));
  const result = await api(`/advisors/connections?${new URLSearchParams({ desde: $("cFrom").value, hasta: $("cTo").value })}`);
  if (seq !== logSeq) return;
  logData = result; renderLog();
}
dateFilters("c", () => loadLog().catch(e => toast(e.message, true)));
document.querySelector(".sub").addEventListener("click", event => {
  const next = event.target.closest("[data-sub]")?.dataset.sub;
  if (!next) return;
  sub = next;
  document.querySelectorAll("[data-sub]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sub === sub)));
  $("turnsView").hidden = sub !== "turns"; $("logView").hidden = sub !== "log";
  (sub === "log" ? loadLog() : loadAdvisors()).catch(e => toast(e.message, true));
});
setInterval(() => { if (!$("app").hidden && !document.hidden && view === "advisors" && sub === "log" && $("cTo").value >= isoDay(0)) loadLog().catch(() => {}); }, 60000);

/* ---------- Usuarios ---------- */
const ROLE = { auditor: "Auditor", supervisor: "Supervisor", admin: "Administrador" };
let people = [];
async function loadUsers() {
  people = (await api("/users")).items;
  $("uNotice").innerHTML = !people.some(u => u.rol === "admin" && u.activo) ? '<p class="notice">Todavía no hay un administrador con usuario propio. Crea el tuyo primero.</p>' : "";
  $("userList").innerHTML = people.map(u => {
    const self = u.id === me.id;
    const info = !u.activo ? "Desactivado" : u.ultimo ? `Última entrada: ${when(Date.parse(u.ultimo))}` : "Todavía no entra";
    return `<div class="row${u.activo ? "" : " off"}" data-user="${u.id}">${avatar(u.nombre)}<div class="who"><b>${esc(u.nombre)}${self ? " (tú)" : ""}</b><small>${esc(u.usuario)}. ${esc(info)}</small></div>
      ${self ? `<span class="tag">${ROLE[u.rol]}</span>` : `<select data-role aria-label="Acceso de ${esc(u.nombre)}">${Object.entries(ROLE).map(([id, label]) => `<option value="${id}" ${id === u.rol ? "selected" : ""}>${label}</option>`).join("")}</select>
      <button type="button" class="soft" data-act="reset">Nueva contraseña</button><button type="button" class="soft" data-act="toggle">${u.activo ? "Desactivar" : "Activar"}</button><button type="button" class="soft out" data-act="delete">Eliminar</button>`}</div>`;
  }).join("") || '<p class="empty">Aún no hay usuarios.</p>';
}
function showKey({ user, clave }) {
  $("newKey").innerHTML = `<div class="keybox"><p><b>Acceso de ${esc(user.nombre)}</b></p><p>Usuario: <code>${esc(user.usuario)}</code></p><p>Contraseña temporal: <code>${esc(clave)}</code></p>
    <p class="hint">Solo se muestra esta vez. Al entrar, se le pedirá cambiarla.</p><button type="button" class="soft" data-copy>Copiar acceso</button></div>`;
  $("newKey").querySelector("[data-copy]").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`Panel de Mía: ${location.origin}/panel\nUsuario: ${user.usuario}\nContraseña temporal: ${clave}`); toast("Copiado"); }
    catch { toast("No se pudo copiar. Selecciónalo a mano.", true); }
  });
  $("newKey").scrollIntoView({ block: "nearest" });
}
$("newUser").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    showKey(await api("/users", { method: "POST", body: JSON.stringify({ nombre: $("nName").value, usuario: $("nUser").value, rol: $("nRole").value }) }));
    $("newUser").reset(); await loadUsers();
  } catch (error) { toast(error.message, true); }
});
$("userList").addEventListener("change", async event => {
  if (!event.target.matches("[data-role]")) return;
  const id = event.target.closest("[data-user]").dataset.user;
  try { await api(`/users/${id}`, { method: "PUT", body: JSON.stringify({ rol: event.target.value }) }); toast("Guardado"); }
  catch (error) { toast(error.message, true); }
  await loadUsers().catch(() => {});
});
$("userList").addEventListener("click", async event => {
  const button = event.target.closest("[data-act]");
  if (!button) return;
  const user = people.find(u => u.id === button.closest("[data-user]").dataset.user), act = button.dataset.act;
  if (act === "delete" && !confirm(`¿Eliminar el acceso de ${user.nombre}?\n\nYa no podrá entrar. Sus revisiones se conservan.`)) return;
  if (act === "reset" && !confirm(`¿Generar una contraseña nueva para ${user.nombre}?\n\nLa actual dejará de funcionar.`)) return;
  button.disabled = true;
  try {
    if (act === "reset") showKey(await api(`/users/${user.id}/reset`, { method: "POST" }));
    else { await api(`/users/${user.id}`, act === "delete" ? { method: "DELETE" } : { method: "PUT", body: JSON.stringify({ activo: !user.activo }) }); toast("Guardado"); }
  } catch (error) { toast(error.message, true); }
  await loadUsers().catch(() => {});
});

// La disponibilidad cambia sola: se actualiza sin interrumpir a quien está usando la lista.
setInterval(() => { if (!$("app").hidden && !document.hidden && view === "advisors" && sub === "turns" && !document.activeElement?.closest("#advisors")) saving = saving.then(loadAdvisors).catch(() => {}); }, 20000);
setInterval(() => { if (!$("app").hidden && !document.hidden && view === "audit" && $("from").value && $("to").value >= isoDay(0)) loadAudit().catch(() => {}); }, 30000);
(async () => {
  let notice = "";
  try { notice = sessionStorage.getItem("mia_aviso") || ""; sessionStorage.removeItem("mia_aviso"); sessionStorage.removeItem("mia_panel_key"); } catch {}
  try { const { user } = await api("/me"); await enter(user); }
  catch (error) { if (me) toast(error.message, true); else { $("login").hidden = false; $("loginError").textContent = notice; $("user").focus(); } }
})();
