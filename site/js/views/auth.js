// Entrar, recuperar contraseña, cambiar la provisional y cuentas sin acceso.
import { S, errMsg } from '../store.js';
import { esc, toast, $ } from '../util.js';
import { LOGO } from '../icons.js';
import { APP_NAME } from '../config.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');
export const authShell = (inner, tagline = 'Sabe cuándo te conviene repostar') => `<div class="auth"><div class="auth-card">
  <div class="auth-logo">${LOGO}<div><h1>${esc(APP_NAME)}</h1><p>${esc(tagline)}</p></div></div>
  ${inner}</div></div>`;

export function renderLogin(root, mode = 'login') {
  document.title = 'Entrar · ' + APP_NAME;
  document.body.classList.remove('has-tabs');
  if (mode === 'reset') {
    root.innerHTML = authShell(`<div class="card"><form id="fReset" class="form" novalidate>
      <p class="muted">Te enviaremos un enlace para elegir una contraseña nueva.</p>
      <label class="field">Email<input class="input" type="email" name="email" autocomplete="email" autofocus></label>
      <button class="btn primary block" type="submit">Enviar enlace</button></form></div>
      <div class="alt"><button type="button" class="btn ghost" data-mode="login">Volver</button></div>`);
    $('#fReset').addEventListener('submit', async e => {
      e.preventDefault();
      const email = e.target.email.value.trim();
      if (!email) return toast('Escribe tu email', 'err');
      sub(e).disabled = true;
      try {
        await S.backend.sendReset(email);
        e.target.outerHTML = `<p class="note ok">Si hay una cuenta con ${esc(email)}, te llegará el enlace en unos minutos. Mira también en spam.</p>`;
      } catch (er) { toast(errMsg(er), 'err'); sub(e).disabled = false; }
    });
  } else {
    root.innerHTML = authShell(`<div class="card"><form id="fLogin" class="form" novalidate>
      <label class="field">Email<input class="input" type="email" name="email" autocomplete="username" autofocus></label>
      <label class="field">Contraseña<input class="input" type="password" name="pass" autocomplete="current-password"></label>
      <button class="btn primary block" type="submit">Entrar</button></form></div>
      <div class="alt"><button type="button" class="btn ghost" data-mode="reset">He olvidado mi contraseña</button></div>
      ${S.backend?.kind === 'demo' ? '<p class="foot">Modo de pruebas local</p>' : ''}`);
    $('#fLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, b = sub(e), email = f.email.value.trim(), pass = f.pass.value;
      if (!email || !pass) return toast('Escribe tu email y tu contraseña', 'err');
      b.disabled = true; b.textContent = 'Entrando…';
      try { await S.backend.signIn(email, pass); }
      catch (er) { toast(errMsg(er), 'err'); b.disabled = false; b.textContent = 'Entrar'; }
    });
  }
  root.querySelector('[data-mode]')?.addEventListener('click', ev => renderLogin(root, ev.currentTarget.dataset.mode));
}

export function renderMustChange(root, onDone) {
  document.title = 'Elige tu contraseña · ' + APP_NAME;
  root.innerHTML = authShell(`<div class="card"><form id="fMust" class="form" novalidate>
    <p class="muted">Cambia la contraseña provisional por una tuya.</p>
    <input type="email" name="username" autocomplete="username" value="${esc(S.user?.email || '')}" hidden>
    <label class="field">Contraseña provisional<input class="input" type="password" name="cur" autocomplete="current-password"></label>
    <label class="field">Nueva contraseña<input class="input" type="password" name="n1" autocomplete="new-password"></label>
    <label class="field">Repítela<input class="input" type="password" name="n2" autocomplete="new-password"></label>
    <button class="btn primary block" type="submit">Continuar</button></form></div>
    <div class="alt"><button type="button" class="btn ghost" data-act="logout">Salir</button></div>`);
  $('#fMust').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, b = sub(e);
    if (f.n1.value.length < 6) return toast('Al menos 6 caracteres', 'err');
    if (f.n1.value !== f.n2.value) return toast('Las contraseñas no coinciden', 'err');
    if (f.n1.value === f.cur.value) return toast('Elige una distinta de la provisional', 'err');
    b.disabled = true;
    try {
      await S.backend.changePassword(f.cur.value, f.n1.value);
      await S.backend.clearMustChange(S.user.uid);
      S.access.member.mustChangePassword = false;
      onDone();
    } catch (er) { toast(errMsg(er), 'err'); b.disabled = false; }
  });
}

export function renderNoAccess(root, reason) {
  document.title = APP_NAME;
  document.body.classList.remove('has-tabs');
  root.innerHTML = authShell(`<div class="card"><p class="muted">${reason === 'error'
    ? 'No se ha podido comprobar tu cuenta. Revisa tu conexión y recarga.'
    : 'Esta cuenta no tiene acceso. Habla con quien te invitó.'}</p></div>
    <div class="alt"><button type="button" class="btn ghost" data-act="logout">Salir</button></div>`);
}

export function renderNotConfigured(root) {
  root.innerHTML = authShell('<p class="note">La web aún no está conectada a su base de datos.</p>');
}
