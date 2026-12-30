import { CORE_VERSION } from "../version.js";

const ICONS = {
  home: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z"/>',
  advisors: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.8 19.5c.6-3.4 3-5 6.200-5s5.600 1.600 6.200 5"/><path d="M16 5.300a3.300 3.300 0 0 1 0 6.400M18 14.800c1.900.7 3 2.300 3.300 4.700"/>',
  audit: '<path d="M20 11.500c0 4-3.600 7-8 7-1 0-2-.2-2.900-.5L4.500 19.500l1.200-3.600A6.500 6.500 0 0 1 4 11.500c0-4 3.600-7 8-7s8 3 8 7z"/><path d="m9 11.700 2.100 2.100 4-4.300"/>',
  stats: '<path d="M4 20h16"/><path d="M7 16.500v-5M12 16.500V5.500M17 16.500V9"/>',
  team: '<circle cx="12" cy="9.500" r="5"/><path d="m9 13.800-1.500 6.700L12 18l4.500 2.500-1.500-6.700"/>',
  users: '<circle cx="8.500" cy="12" r="4"/><path d="M12.500 12H21M18 12v3.500"/>',
  key: '<rect x="5" y="10.500" width="14" height="9.500" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>',
  theme: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
  exit: '<path d="M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M14 8.500l3.500 3.500-3.500 3.500M17 12H9.500"/>',
};
const icon = name => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const logo = '<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><path class="bubble" d="M20 4C10.600 4 3 10.300 3 18.200c0 4.500 2.500 8.500 6.300 11.100L8 36l7.400-4.100c1.500.3 3 .5 4.600.5 9.400 0 17-6.300 17-14.200S29.400 4 20 4z"/><path class="letter" d="M12.500 24V13.500l7.500 7 7.500-7V24"/></svg>';
const nav = (view, label) => `<button type="button" data-view="${view}">${icon(view)}<span>${label}</span></button>`;
const head = (title, text, updated = "") => `<div class="head"><div><h1>${title}</h1><p>${text}</p></div>${updated ? `<small id="${updated}" class="updated"></small>` : ""}</div>`;
const period = (id, from, to, selected) => `<div class="segment" data-for="${id}" role="group" aria-label="Periodo"></div>
        <select id="${id}" hidden>${[["today", "Hoy"], ["yesterday", "Ayer"], ["7", "7 días"], ["30", "30 días"], ["custom", "Fechas"]].map(([value, label]) => `<option value="${value}"${value === selected ? " selected" : ""}>${label}</option>`).join("")}</select>
        <span class="dates" data-dates="${id}" hidden><label>Del <input id="${from}" type="date"></label><label>al <input id="${to}" type="date"></label></span>`;

export function panelPage() {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Mía · Panel de asesores</title>
<script>
// Antes de pintar la página, para que no parpadee en claro.
(function(){var t=null;try{t=localStorage.getItem("mia_panel_tema")}catch(e){}
if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})();
</script>
<link rel="stylesheet" href="/panel/assets/panel.css?v=${CORE_VERSION}">
<script src="/panel/assets/panel.js?v=${CORE_VERSION}" defer></script>
</head>
<body>
<form id="login" class="login" hidden>
  ${logo}
  <h1>Panel de Mía</h1>
  <div id="userField"><label for="user">Usuario</label>
  <input id="user" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
  <label for="key" id="keyLabel">Contraseña</label>
  <input id="key" type="password" autocomplete="current-password" required>
  <p id="loginError" class="error" role="alert"></p>
  <button type="submit" class="primary">Entrar</button>
  <button type="button" id="useMaster" class="linkish">Entrar con la clave maestra</button>
</form>
<div id="app" hidden>
  <aside>
    <div class="brand">${logo}<strong>Panel de Mía</strong></div>
    <nav aria-label="Secciones">
      ${nav("home", "Inicio")}
      ${nav("advisors", "Asesores")}
      ${nav("audit", "Auditoría")}
      ${nav("stats", "Estadísticas")}
      ${nav("team", "Desempeño")}
      ${nav("users", "Usuarios")}
    </nav>
    <details id="menu">
      <summary><span id="meAvatar"></span><span class="me"><b id="meName"></b><small id="meRole"></small></span></summary>
      <div class="menu">
        <button type="button" id="account">${icon("key")}<span>Cambiar contraseña</span></button>
        <button type="button" id="theme">${icon("theme")}<span></span></button>
        <button type="button" id="logout">${icon("exit")}<span>Salir</span></button>
      </div>
    </details>
  </aside>
  <main>
    <section id="home" hidden>
      <div id="homeBody"></div>
    </section>
    <section id="advisors" hidden>
      ${head("Asesores", "Prende a quien recibe chats y marca los días que trabaja. Se guarda solo.")}
      <div class="segment sub" role="group" aria-label="Ver"><button type="button" data-sub="turns" aria-pressed="true">Quién recibe chats</button><button type="button" data-sub="log" aria-pressed="false">Conexiones</button></div>
      <div id="logView" hidden>
        <div class="filters">
          ${period("cPeriod", "cFrom", "cTo", "today")}
          <select id="cMode" aria-label="Asesor"><option value="">Todos los asesores</option></select>
        </div>
        <p id="cNote" class="hint"></p>
        <div id="cBody"></div>
      </div>
      <div id="turnsView">
      <div id="notices"></div>
      <div id="queue" class="card queue"></div>
      <h2>Turnos</h2>
      <div id="advisorList" class="rows"></div>
      <details id="others" class="fold"><summary></summary><div id="otherList" class="rows"></div></details>
      <details id="removed" class="fold"><summary></summary><div id="removedList" class="rows"></div></details>
      </div>
    </section>
    <section id="audit" hidden>
      ${head("Auditoría", "Lee los chats que asignó Mía y marca si se atendieron bien.", "updated")}
      <div id="auditNotice"></div>
      <div class="filters">
        ${period("period", "from", "to", "today")}
        <select id="by" aria-label="Qué fecha se usa"><option value="asignado">Según cuándo se asignó</option><option value="actividad">Según el último mensaje</option><option value="entrada">Según cuándo entró</option></select>
      </div>
      <div id="auditFilter" class="chips" role="group" aria-label="Mostrar"></div>
      <div id="auditLayout" class="audit">
        <div class="list">
          <input id="search" type="search" placeholder="Buscar cliente o asesor" aria-label="Buscar chat">
          <div id="auditList"></div>
        </div>
        <article id="auditDetail" class="detail"><p class="empty">Elige un chat de la lista para leerlo.</p></article>
      </div>
    </section>
    <section id="stats" hidden>
      ${head("Estadísticas", "Qué tan rápido se atiende a los clientes y cuándo escriben.", "sUpdated")}
      <div class="filters">
        ${period("sPeriod", "sFrom", "sTo", "7")}
        <select id="sMode" aria-label="Cómo se cuenta el tiempo"><option value="0">Contar todo el tiempo</option><option value="1">Contar solo el horario de atención</option></select>
      </div>
      <details id="sSettings" class="fold"><summary></summary>
        <form id="settingsForm" class="settings card">
          <label>Abre <select id="setFrom"></select></label><label>Cierra <select id="setTo"></select></label>
          <div class="field"><span>Días de atención</span><div class="days" id="setDays"></div></div>
          <label>Minutos para contestar <input id="setTarget" type="number" min="1" max="1440" required></label>
          <label>Minutos sin respuesta del cliente a Mía <input id="setIdle" type="number" min="5" max="1440" required></label>
          <label class="check"><input id="setRotate" type="checkbox"> Si el asesor no contesta a tiempo, pasar el chat al siguiente</label>
          <label class="check"><input id="setAvailable" type="checkbox"> Asignar solo a asesores que estén Disponibles en Chatwoot</label>
          <button type="submit" class="primary">Guardar</button>
        </form>
      </details>
      <div id="sNotice"></div>
      <div id="sBody"></div>
    </section>
    <section id="team" hidden>
      ${head("Desempeño", "Cómo va cada asesor, qué hace bien y en qué puede mejorar.", "tUpdated")}
      <div class="filters">
        ${period("tPeriod", "tFrom", "tTo", "7")}
        <select id="tMode" aria-label="Cómo se cuenta el tiempo"><option value="1">Contar solo el horario de atención</option><option value="0">Contar todo el tiempo</option></select>
      </div>
      <div id="tNotice"></div>
      <div id="tTeam"></div>
      <div id="tPerson"></div>
    </section>
    <section id="users" hidden>
      ${head("Usuarios", "Quién puede entrar a este panel y qué puede ver.")}
      <div id="uNotice"></div>
      <form id="newUser" class="settings card">
        <label>Nombre <input id="nName" required maxlength="80" autocomplete="off"></label>
        <label>Usuario para entrar <input id="nUser" required maxlength="60" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <label>Qué puede ver <select id="nRole"><option value="auditor">Auditor: solo auditoría</option><option value="supervisor">Supervisor: todo menos usuarios</option><option value="admin">Administrador: todo</option></select></label>
        <button type="submit" class="primary">Crear acceso</button>
      </form>
      <div id="newKey" role="status"></div>
      <div id="userList" class="rows"></div>
    </section>
  </main>
</div>
<dialog id="passDialog">
  <form id="passForm" class="login">
    <h1>Cambia tu contraseña</h1>
    <p id="passHint" class="hint"></p>
    <label for="passOld">Contraseña actual</label><input id="passOld" type="password" autocomplete="current-password" required>
    <label for="passNew">Contraseña nueva (mínimo 10 caracteres)</label><input id="passNew" type="password" autocomplete="new-password" minlength="10" required>
    <label for="passAgain">Repite la contraseña nueva</label><input id="passAgain" type="password" autocomplete="new-password" minlength="10" required>
    <p id="passError" class="error" role="alert"></p>
    <button type="submit" class="primary">Guardar contraseña</button>
    <button type="button" id="passCancel" class="linkish">Cancelar</button>
  </form>
</dialog>
<div id="tip" hidden></div>
<div id="toast" role="status" aria-live="polite"></div>
</body>
</html>`;
}
