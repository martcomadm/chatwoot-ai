import { CORE_VERSION } from "../version.js";

export function panelPage() {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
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
  <h1>Panel de Mía</h1>
  <div id="userField"><label for="user">Usuario</label>
  <input id="user" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
  <label for="key" id="keyLabel">Contraseña</label>
  <input id="key" type="password" autocomplete="current-password" required>
  <button type="submit" class="primary">Entrar</button>
  <p id="loginError" class="error" role="alert"></p>
  <button type="button" id="useMaster" class="linkish">Entrar con la clave maestra</button>
</form>
<div id="app" hidden>
  <header>
    <strong>Panel de Mía</strong>
    <nav>
      <button type="button" data-view="advisors" aria-current="page">Asesores</button>
      <button type="button" data-view="audit">Auditoría</button>
      <button type="button" data-view="stats">Estadísticas</button>
      <button type="button" data-view="team">Desempeño</button>
      <button type="button" data-view="users">Usuarios</button>
    </nav>
    <button type="button" id="account" class="plain" title="Cambiar mi contraseña"></button>
    <button type="button" id="theme" class="plain"></button>
    <button type="button" id="logout" class="plain">Salir</button>
  </header>
  <main>
    <section id="advisors">
      <div id="notices"></div>
      <div class="next"><span id="nextLabel"></span><b id="nextName"></b><small id="nextRest"></small></div>
      <h2>Quién recibe chats</h2>
      <p class="hint">Prende al asesor y marca los días que trabaja. Los cambios se guardan solos. Cada chat le toca a quien lleva más tiempo sin recibir uno.</p>
      <div id="advisorList" class="rows"></div>
      <details id="others"><summary></summary><div id="otherList" class="rows"></div></details>
      <details id="removed"><summary></summary><div id="removedList" class="rows"></div></details>
    </section>
    <section id="audit" hidden>
      <div id="auditNotice"></div>
      <div class="filters">
        <select id="period" aria-label="Periodo"><option value="today">Hoy</option><option value="yesterday">Ayer</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="custom">Elegir fechas</option></select>
        <label class="date">Desde <input id="from" type="date"></label>
        <label class="date">Hasta <input id="to" type="date"></label>
        <select id="by" aria-label="Qué fecha se usa"><option value="asignado">Por fecha de asignación</option><option value="actividad">Por último mensaje</option><option value="entrada">Por fecha de entrada</option></select>
        <input id="search" type="search" placeholder="Buscar cliente, asesor o número" aria-label="Buscar chat">
        <small id="updated"></small>
      </div>
      <div id="auditFilter" class="chips"></div>
      <div id="auditLayout" class="audit">
        <div id="auditList" class="rows"></div>
        <article id="auditDetail" class="detail"><p class="empty">Elige un chat para revisarlo.</p></article>
      </div>
    </section>
    <section id="stats" hidden>
      <div class="filters">
        <select id="sPeriod" aria-label="Periodo"><option value="today">Hoy</option><option value="yesterday">Ayer</option><option value="7" selected>Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="custom">Elegir fechas</option></select>
        <label class="date">Desde <input id="sFrom" type="date"></label>
        <label class="date">Hasta <input id="sTo" type="date"></label>
        <select id="sMode" aria-label="Cómo se cuenta el tiempo"><option value="0">Tiempo real completo</option><option value="1">Solo horario de atención</option></select>
        <small id="sUpdated"></small>
      </div>
      <details id="sSettings"><summary></summary>
        <form id="settingsForm" class="settings">
          <label>Abre <select id="setFrom"></select></label><label>Cierra <select id="setTo"></select></label>
          <div class="days" id="setDays"></div>
          <label>Meta para contestar <input id="setTarget" type="number" min="1" max="1440" required> min</label>
          <button type="submit" class="primary">Guardar</button>
        </form>
      </details>
      <div id="sNotice"></div>
      <div id="sBody"></div>
    </section>
    <section id="team" hidden>
      <div class="filters">
        <select id="tPeriod" aria-label="Periodo"><option value="today">Hoy</option><option value="yesterday">Ayer</option><option value="7" selected>Últimos 7 días</option><option value="30">Últimos 30 días</option><option value="custom">Elegir fechas</option></select>
        <label class="date">Desde <input id="tFrom" type="date"></label>
        <label class="date">Hasta <input id="tTo" type="date"></label>
        <select id="tMode" aria-label="Cómo se cuenta el tiempo"><option value="1">Solo horario de atención</option><option value="0">Tiempo real completo</option></select>
        <small id="tUpdated"></small>
      </div>
      <div id="tNotice"></div>
      <div id="tTeam"></div>
      <div id="tPerson"></div>
    </section>
    <section id="users" hidden>
      <h2 class="first">Usuarios del panel</h2>
      <p class="hint"><b>Administrador:</b> todo, incluidos los usuarios. <b>Supervisor:</b> asesores, auditoría, estadísticas y desempeño. <b>Auditor:</b> solo auditoría.</p>
      <div id="uNotice"></div>
      <form id="newUser" class="settings">
        <label>Nombre <input id="nName" required maxlength="80" autocomplete="off"></label>
        <label>Usuario <input id="nUser" required maxlength="60" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <label>Acceso <select id="nRole"><option value="auditor">Auditor</option><option value="supervisor">Supervisor</option><option value="admin">Administrador</option></select></label>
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
