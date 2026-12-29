const DAYS = [[1, "L", "lunes"], [2, "M", "martes"], [3, "M", "miércoles"], [4, "J", "jueves"], [5, "V", "viernes"], [6, "S", "sábado"], [0, "D", "domingo"]];
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let me = null, data = null, chats = [], filter = "all", selected = null, view = { "#auditoria": "audit", "#estadisticas": "stats", "#desempeno": "team", "#usuarios": "users" }[location.hash] || "advisors", saving = Promise.resolve();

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

/* ---------- Claro / oscuro ---------- */
const THEME = "mia_panel_tema", systemDark = matchMedia("(prefers-color-scheme: dark)");
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").textContent = theme === "dark" ? "Claro" : "Oscuro";
  $("theme").setAttribute("aria-label", theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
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
  ["all", "Asignados por Mía", c => c.asignado], ["flag", "Con avisos", c => c.avisos.length], ["todo", "Por revisar", c => c.asignado && !c.revision],
  ["open", "Aún con Mía", c => !c.asignado], ["cerrado", "Cerrados", c => c.status === "cerrado"], ["error", "Marcados con error", c => c.revision?.result === "error"],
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
    <span class="top"><b>${esc(c.nombre || "Sin nombre")}</b><small>${esc(when({ entrada: c.creado, asignado: c.asignado }[$("by").value] || c.actividad))}</small></span>
    <span class="last">${esc(c.ultimo || "Sin mensajes")}</span>
    <span class="tags">${tag(c)}${reviewTag(c.revision)}</span>
    ${c.avisos.map(text => `<span class="flag">${esc(text)}</span>`).join("")}</button>`).join("") || `<p class="empty">${chats.length ? "Ningún chat coincide." : "Mía no ha asignado chats en este periodo."}</p>`;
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
  const data = c.datos ? Object.entries(c.datos).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="${v || k === "NSS" ? "" : "none"}">${esc(v ?? (k === "NSS" ? "No lo dio" : "Falta"))}</dd></div>`).join("") : "";
  $("caseInfo").innerHTML = `<h2>${esc(c.nombre || "Sin nombre")}</h2><p class="tags">${tag(c)} <a href="${esc(c.url)}" target="_blank" rel="noopener">Abrir en Chatwoot</a></p>
    ${c.avisos.map(text => `<p class="flag">${esc(text)}</p>`).join("")}${c.asignado ? `<p>Mía lo asignó a ${esc(c.asignado_a)} el ${esc(when(c.asignado))}</p>` : ""}${c.motivo ? `<p>Se asignó porque: ${esc(c.motivo)}</p>` : ""}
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
  $("reviewed").textContent = r ? `${r.result === "bien" ? "Marcado bien" : "Marcado con error"}${r.by ? ` por ${r.by}` : ""} el ${when(Date.parse(r.at))}${r.nuevos ? ". Hay mensajes nuevos." : ""}` : "";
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

/* ---------- Estadísticas ---------- */
const KINDS = { datos: "Datos completos", pide_asesor: "Pidió un asesor", pago: "Reportó un pago", molestia: "Estaba molesto", especial: "Trámite especial", proveedor: "Proveedor", otro: "Otro" };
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
const tile = (label, value, note) => `<div class="tile"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
function bars(items, text = item => String(item.n)) {
  const max = Math.max(...items.map(item => item.n), 1);
  return `<div class="bars">${items.map(item => `<div class="bar" data-tip="${esc(item.label)}: ${esc(item.tip || item.n)}"><span>${esc(item.label)}</span><i><u style="width:${item.n / max * 100}%"></u></i><b>${esc(text(item))}</b></div>`).join("")}</div>`;
}
const box = (title, note, body, wide = false) => `<section class="card${wide ? " wide" : ""}"><h2>${esc(title)}</h2>${note ? `<p class="hint">${esc(note)}</p>` : ""}${body}</section>`;
function heatmap(rows) {
  const max = Math.max(...rows.flat());
  if (!max) return '<p class="empty">Sin mensajes en este periodo.</p>';
  return `<div class="scroll"><table class="heat"><thead><tr><th></th>${Array.from({ length: 24 }, (_, h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${[1, 2, 3, 4, 5, 6, 0].map(d => `<tr><th scope="row">${DAY_LONG[d]}</th>${rows[d].map((n, h) => { const p = n / max; return `<td data-tip="${DAY_LONG[d]}, ${hourText(h)}: ${n} ${n === 1 ? "mensaje" : "mensajes"}" class="${p > .55 ? "dark" : ""}${p > .75 ? " top" : ""}" style="background:${n ? `color-mix(in srgb, var(--mark) ${Math.round(12 + p * 88)}%, var(--card))` : "transparent"}">${n || ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function columns(items) {
  const max = Math.max(...items.map(i => i.n), 1);
  return `<div class="scroll"><div class="cols">${items.map(i => `<div class="col" data-tip="${esc(i.tip)}"><b>${i.n || ""}</b><i style="height:${i.n / max * 130}px"></i><span>${esc(i.label)}</span></div>`).join("")}</div></div>`;
}
const readingNotes = s => [s.pendientes && `Leyendo ${chatsText(s.pendientes)} de Chatwoot. Los números se completan solos.`, s.sin_leer && `No se pudieron leer ${chatsText(s.sin_leer)}. Se intenta de nuevo en un minuto.`, s.truncated && "El periodo tiene demasiados chats o es muy antiguo; pueden faltar algunos."].filter(Boolean).map(t => `<p class="notice">${esc(t)}</p>`).join("");
function renderStats(s) {
  const c = s.settings, minutes = `${c.target} min`;
  $("sSettings").querySelector("summary").textContent = `Horario de atención: ${hourText(c.from)} a ${hourText(c.to)} · Meta del asesor: ${minutes}`;
  $("sNotice").innerHTML = readingNotes(s);
  if (!s.asignados && !s.con_mia) { $("sBody").innerHTML = `<p class="empty">${s.pendientes ? "Calculando…" : "Mía no ha asignado chats en este periodo."}</p>`; return; }
  const advisorRows = s.asesores.map(a => `<tr><th scope="row">${esc(a.nombre)}</th><td>${a.asignados}</td><td class="${a.sin_contestar ? "warn" : ""}">${a.sin_contestar}</td><td>${esc(span(a.primera.mediana))}</td><td>${esc(span(a.primera.p90))}</td><td>${esc(share(a.cumplen, a.medibles))}</td><td>${esc(span(a.siguientes.mediana))}</td><td>${a.cerrados}</td></tr>`).join("");
  const dayLabel = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
  const hours = s.horas.filter(h => h.n);
  $("sBody").innerHTML = `<div class="tiles">
    ${tile("Cumplen la meta", share(s.cumplen, s.medibles), `${s.cumplen} de ${chatsText(s.medibles)} con asesor en ${minutes} o menos`)}
    ${tile("Primera respuesta del asesor", span(s.primera.mediana), s.primera.n ? `9 de cada 10 en ${span(s.primera.p90)} o menos` : "Nadie ha contestado todavía")}
    ${tile("Chats que el asesor no ha contestado", s.sin_contestar, `de ${s.asignados} asignados`)}
    ${tile("Clientes esperando ahora", s.esperando.length, s.esperando.length ? `El que más: ${span(s.esperando[0].espera)}` : "Nadie espera respuesta")}
    ${tile("Respuesta de Mía", span(s.mia.mediana), s.mia.n ? `9 de cada 10 en ${span(s.mia.p90)} o menos` : "Sin respuestas")}
    ${tile("De que escribe a que se asigna", span(s.asignacion.mediana), s.asignacion.n ? `9 de cada 10 en ${span(s.asignacion.p90)} o menos` : "Sin asignaciones")}
    ${tile("Respuestas siguientes del asesor", span(s.siguientes.mediana), `${s.siguientes.n} respuestas medidas`)}
    ${tile("Mensajes fuera de horario", share(s.fuera_horario, s.mensajes_cliente), `${s.fuera_horario} de ${s.mensajes_cliente} mensajes de clientes`)}
  </div><div class="cards">
    ${box("Recomendaciones para el equipo", "", s.recomendaciones.items.length
      ? `<div class="advice">${s.recomendaciones.items.map(x => `<div><h3>${x.urgente ? '<span class="tag bad">Urgente</span> ' : ""}${esc(x.titulo)}</h3><p class="hint">${esc(x.detalle)}</p><p>${esc(x.accion)}</p></div>`).join("")}</div>${s.recomendaciones.suficientes ? "" : '<p class="hint">Con 10 chats asignados o más aparecerán otras recomendaciones.</p>'}`
      : `<p>${s.recomendaciones.suficientes ? "No se detectó nada por corregir en este periodo." : "Hacen falta al menos 10 chats asignados en el periodo para recomendar algo."}</p>`, true)}
    ${box("Por asesor", "Los tiempos son la mediana: la mitad de los chats tardó menos y la otra mitad, más.", advisorRows ? `<div class="scroll"><table><thead><tr><th>Asesor</th><th>Asignados</th><th>Sin contestar</th><th>Primera respuesta</th><th>9 de cada 10</th><th>Cumple meta</th><th>Siguientes</th><th>Cerrados</th></tr></thead><tbody>${advisorRows}</tbody></table></div>` : '<p class="empty">Sin chats asignados.</p>', true)}
    ${s.esperando.length ? box("Clientes esperando respuesta ahora", "", `<div class="scroll"><table><thead><tr><th>Cliente</th><th>Lo atiende</th><th>Espera</th></tr></thead><tbody>${s.esperando.slice(0, 15).map(w => `<tr><th scope="row"><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.nombre || "Sin nombre")}</a></th><td>${esc(w.asesor)}</td><td>${esc(span(w.espera))}</td></tr>`).join("")}</tbody></table></div>${s.esperando.length > 15 ? `<p class="hint">Y ${s.esperando.length - 15} más.</p>` : ""}`, true) : ""}
    ${box("Cuánto tarda el asesor en contestar", "Chats según su primera respuesta.", bars(s.distribucion.map(d => ({ ...d, tip: `${chatsText(d.n)} (${share(d.n, s.asignados)})` }))))}
    ${box("Primera respuesta según la hora de asignación", "Mediana por hora del día.", hours.length ? bars(hours.map(h => ({ label: hourText(h.hora), n: h.mediana, tip: `${span(h.mediana)} en ${chatsText(h.n)}`, chats: h.n })), i => span(i.n)) : '<p class="empty">Sin respuestas todavía.</p>')}
    ${box("Cuándo escriben los clientes", "Mensajes por día de la semana y hora (0 a 23).", heatmap(s.calor), true)}
    ${s.dias.length > 1 ? box("Chats asignados por día", "", columns(s.dias.map(d => ({ label: dayLabel(d.fecha), n: d.asignados, tip: `${dayLabel(d.fecha)}: ${chatsText(d.asignados)}, cumple meta ${share(d.cumplen, d.medibles)}` }))), true) : ""}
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
    $("setFrom").value = s.settings.from; $("setTo").value = s.settings.to; $("setTarget").value = s.settings.target;
  }
  renderStats(s);
  statsTimer = setTimeout(() => { if (view === "stats" && !$("app").hidden && !document.hidden) loadStats().catch(() => {}); }, s.pendientes ? 3000 : 60000);
}
const reloadStats = () => loadStats().catch(e => toast(e.message, true));
function dateFilters(prefix, reload) {
  const [period, from, to] = ["Period", "From", "To"].map(name => $(prefix + name));
  period.addEventListener("change", () => { if (period.value === "custom") from.focus(); else reload(); });
  $(prefix + "Mode").addEventListener("change", reload);
  for (const input of [from, to]) input.addEventListener("change", () => {
    period.value = "custom";
    if (!from.value || !to.value) return;
    if (from.value > to.value) (input === from ? to : from).value = input.value;
    reload();
  });
}
dateFilters("s", reloadStats);
$("settingsForm").addEventListener("submit", async event => {
  event.preventDefault();
  const days = [...$("setDays").querySelectorAll("input:checked")].map(i => Number(i.value));
  try { await api("/stats/settings", { method: "PUT", body: JSON.stringify({ from: Number($("setFrom").value), to: Number($("setTo").value), target: Number($("setTarget").value), days }) }); toast("Guardado"); await loadStats(); }
  catch (error) { toast(error.message, true); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && view === "stats" && !$("app").hidden) reloadStats(); });
for (const id of ["sBody", "tPerson"]) {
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
  const row = a => `<tr class="pick" aria-selected="${a.id === person}"><th scope="row"><button type="button" data-person="${a.id}">${esc(a.nombre)}</button></th><td>${a.asignados}</td><td>${esc(a.chats_dia ?? "Sin datos")}</td><td>${rate(a.cumple)}</td><td>${esc(span(a.primera))}</td><td class="${a.sin_contestar + a.esperando ? "warn" : ""}">${a.sin_contestar + a.esperando}</td><td>${a.sin_seguimiento}</td><td>${a.ventas}</td><td>${a.areas.length}</td></tr>`;
  $("tTeam").innerHTML = `${team.general.length ? box("Recomendaciones para el equipo", "", `<ul class="points">${team.general.map(t => `<li>${esc(t)}</li>`).join("")}</ul>`) : ""}
    ${box("Comparación del equipo", "Elige a un asesor para ver su detalle.", `<div class="scroll"><table><thead><tr><th>Asesor</th><th>Asignados</th><th>Chats por día</th><th>Cumple meta</th><th>Primera respuesta</th><th>Esperando</th><th>Sin seguimiento</th><th>Ventas</th><th>Por mejorar</th></tr></thead><tbody>${team.asesores.map(row).join("")}</tbody>
    <tfoot><tr><th scope="row">Equipo</th><td>${e.asignados}</td><td></td><td>${rate(e.cumple)}</td><td>${esc(span(e.primera))}</td><td>${e.esperando}</td><td>${e.sin_seguimiento}</td><td>${e.ventas}</td><td></td></tr></tfoot></table></div>`)}`;
  renderPerson();
}
function renderPerson() {
  const a = team.asesores.find(x => x.id === person), e = team.equipo;
  const versus = value => team.asesores.length > 1 ? `Equipo: ${value}` : "";
  const chatLinks = list => list.length ? `<ul class="links">${list.slice(0, 8).map(c => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.nombre || `Chat ${c.id}`)}</a>${c.nota ? ` <small>${esc(c.nota)}</small>` : ""}</li>`).join("")}</ul>${list.length > 8 ? `<small>Y ${list.length - 8} más.</small>` : ""}` : "";
  const dayLabel = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
  $("tPerson").innerHTML = `<h2 class="person">${esc(a.nombre)}</h2>
    ${a.suficientes ? "" : `<p class="notice">Tiene muy pocos chats en este periodo para evaluar su desempeño. Solo se muestra lo urgente.</p>`}
    <div class="tiles">
      ${tile("Cumple la meta", rate(a.cumple), `${a.cumplen} de ${chatsText(a.medibles)}. ${versus(rate(e.cumple))}`)}
      ${tile("Primera respuesta", span(a.primera), versus(span(e.primera)))}
      ${tile("Siguientes respuestas", span(a.siguientes), versus(span(e.siguientes)))}
      ${tile("Chats atendidos por día", a.chats_dia ?? "Sin datos", `${a.mensajes} mensajes en ${a.dias_activos} ${a.dias_activos === 1 ? "día" : "días"} con actividad`)}
      ${tile("Ventas", a.ventas, e.ventas ? `${rate(a.conversion)} de sus chats. ${versus(rate(e.conversion))}` : "Según la etiqueta venta de Chatwoot")}
      ${tile("Horario en que escribe", a.inicio === null ? "Sin datos" : `${clockText(a.inicio)} a ${clockText(a.fin)}`, "Primer y último mensaje de un día usual")}
      ${tile("Chats cerrados", a.cerrados, `de ${a.asignados} asignados${a.reasignados ? `; ${a.reasignados} pasaron a otra persona` : ""}`)}
      ${tile("Auditoría", a.revisados_bien + a.revisados_error ? `${a.revisados_bien} de ${a.revisados_bien + a.revisados_error} bien` : "Sin revisar", "Chats revisados en este periodo")}
    </div>
    <div class="cards">
      ${box("Áreas de oportunidad y qué hacer", "", a.areas.length ? a.areas.map(x => `<div class="area${x.urgente ? " urgent" : ""}"><h3>${x.urgente ? '<span class="tag bad">Urgente</span> ' : ""}${esc(x.titulo)}</h3>${x.detalle ? `<p>${esc(x.detalle)}</p>` : ""}<p><b>Recomendación:</b> ${esc(x.accion)}</p>${chatLinks(x.chats)}</div>`).join("") : `<p>${a.suficientes ? "No se detectó nada por corregir en este periodo." : "Nada urgente por ahora."}</p>`)}
      <div class="stack">${box("Fortalezas", "", a.fortalezas.length ? `<ul class="points">${a.fortalezas.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p>${a.suficientes ? "Ninguna destaca todavía con los datos de este periodo." : "Faltan chats para saberlo."}</p>`)}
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
  $("tUpdated").textContent = `Meta: ${team.settings.target} min. Actualizado ${new Date().toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}`;
  renderTeam();
  if (team.pendientes) teamTimer = setTimeout(() => { if (view === "team" && !$("app").hidden) loadTeam().catch(() => {}); }, 3000);
}
dateFilters("t", () => loadTeam().catch(e => toast(e.message, true)));
$("tTeam").addEventListener("click", event => {
  const target = event.target.closest("tr.pick")?.querySelector("[data-person]");
  if (!target) return;
  person = Number(target.dataset.person);
  $("tTeam").querySelectorAll("tr.pick").forEach(tr => tr.setAttribute("aria-selected", String(tr.contains(target))));
  renderPerson();
  $("tPerson").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});

async function show(next) {
  view = next;
  document.querySelectorAll("[data-view]").forEach(b => b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  $("advisors").hidden = view !== "advisors"; $("audit").hidden = view !== "audit"; $("stats").hidden = view !== "stats"; $("team").hidden = view !== "team"; $("users").hidden = view !== "users"; document.body.classList.toggle("wide", !["advisors", "users"].includes(view));
  history.replaceState(null, "", { audit: "#auditoria", stats: "#estadisticas", team: "#desempeno", users: "#usuarios" }[view] || location.pathname);
  await { audit: loadAudit, stats: loadStats, team: loadTeam, users: loadUsers, advisors: loadAdvisors }[view]();
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => show(b.dataset.view).catch(e => toast(e.message, true))));
async function enter(user) {
  me = user;
  document.querySelectorAll("[data-view]").forEach(b => { b.hidden = !me.vistas.includes(b.dataset.view); });
  $("account").textContent = me.nombre; $("account").disabled = Boolean(me.maestra);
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
$("account").addEventListener("click", () => openPassword());
$("passCancel").addEventListener("click", () => { if (me?.temporal) $("logout").click(); else $("passDialog").close(); });
$("passDialog").addEventListener("cancel", event => { if (me?.temporal) event.preventDefault(); });
$("passForm").addEventListener("submit", async event => {
  event.preventDefault();
  if ($("passNew").value !== $("passAgain").value) { $("passError").textContent = "Las contraseñas nuevas no son iguales."; return; }
  try {
    await api("/me/password", { method: "PUT", body: JSON.stringify({ actual: $("passOld").value, nueva: $("passNew").value }) });
    const forced = me.temporal;
    $("passForm").reset(); $("passDialog").close(); toast("Contraseña guardada");
    if (forced) await enter({ ...me, temporal: false }).catch(e => toast(e.message, true));
  } catch (error) { $("passError").textContent = error.message; }
});

/* ---------- Usuarios ---------- */
const ROLE = { auditor: "Auditor", supervisor: "Supervisor", admin: "Administrador" };
let people = [];
async function loadUsers() {
  people = (await api("/users")).items;
  $("uNotice").innerHTML = !people.some(u => u.rol === "admin" && u.activo) ? '<p class="notice">Todavía no hay un administrador con usuario propio. Crea el tuyo primero.</p>' : "";
  $("userList").innerHTML = people.map(u => {
    const self = u.id === me.id;
    const info = !u.activo ? "Desactivado" : u.ultimo ? `Última entrada: ${when(Date.parse(u.ultimo))}` : "Todavía no entra";
    return `<div class="row${u.activo ? "" : " off"}" data-user="${u.id}"><div class="who"><b>${esc(u.nombre)}${self ? " (tú)" : ""}</b><small>${esc(u.usuario)} · ${esc(info)}</small></div>
      ${self ? `<span class="tag">${ROLE[u.rol]}</span>` : `<select data-role aria-label="Acceso de ${esc(u.nombre)}">${Object.entries(ROLE).map(([id, label]) => `<option value="${id}" ${id === u.rol ? "selected" : ""}>${label}</option>`).join("")}</select>
      <button type="button" class="restore" data-act="reset">Nueva contraseña</button><button type="button" class="restore" data-act="toggle">${u.activo ? "Desactivar" : "Activar"}</button><button type="button" class="remove" data-act="delete">Eliminar</button>`}</div>`;
  }).join("") || '<p class="empty">Aún no hay usuarios.</p>';
}
function showKey({ user, clave }) {
  $("newKey").innerHTML = `<div class="keybox"><p><b>Acceso de ${esc(user.nombre)}</b></p><p>Usuario: <code>${esc(user.usuario)}</code></p><p>Contraseña temporal: <code>${esc(clave)}</code></p>
    <p class="hint">Solo se muestra esta vez. Al entrar, se le pedirá cambiarla.</p><button type="button" class="restore" data-copy>Copiar acceso</button></div>`;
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

setInterval(() => { if (!$("app").hidden && !document.hidden && view === "audit" && $("from").value && $("to").value >= isoDay(0)) loadAudit().catch(() => {}); }, 30000);
(async () => {
  let notice = "";
  try { notice = sessionStorage.getItem("mia_aviso") || ""; sessionStorage.removeItem("mia_aviso"); sessionStorage.removeItem("mia_panel_key"); } catch {}
  try { const { user } = await api("/me"); await enter(user); }
  catch (error) { if (me) toast(error.message, true); else { $("login").hidden = false; $("loginError").textContent = notice; $("user").focus(); } }
})();
