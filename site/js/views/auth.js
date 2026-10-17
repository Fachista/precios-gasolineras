// Pantallas de acceso: entrar, recuperar contraseña, cambiar la provisional,
// cuenta sin acceso y web sin configurar.
import { S, errMsg } from '../store.js';
import { esc, toast, $ } from '../util.js';
import { LOGO } from '../icons.js';
import { APP_NAME } from '../config.js';

/** Botón que envió el formulario (con Enter o requestSubmit() no siempre viene). */
const sub = e => e.submitter || e.target.querySelector('[type=submit]');

const shell = inner => `<div class="auth"><div class="auth-card">
  <div class="auth-logo">${LOGO}<div><h1>${esc(APP_NAME)}</h1><p>Echa gasolina cuando está barata</p></div></div>
  ${inner}</div></div>`;

export function renderLogin(root, mode = 'login') {
  document.title = 'Entrar · ' + APP_NAME;
  document.body.className = 'v-neutral';
  if (mode === 'reset') {
    root.innerHTML = shell(`<form id="fReset" novalidate>
      <p class="muted" style="margin:0;font-size:14px">Escribe tu email y te enviaremos un enlace para elegir una contraseña nueva.</p>
      <label class="field">Email<input type="email" name="email" autocomplete="email" required autofocus></label>
      <button class="btn btn-primary" type="submit">Enviar enlace</button></form>
      <div class="alt"><button type="button" class="btn-link" data-mode="login">Volver a entrar</button></div>
      ${S.backend?.kind === 'demo' ? '<div class="foot">Modo de pruebas local</div>' : ''}`);
    $('#fReset').addEventListener('submit', async e => {
      e.preventDefault();
      const email = e.target.email.value.trim();
      if (!email) return toast('Escribe tu email.', 'err');
      sub(e).disabled = true;
      try {
        await S.backend.sendReset(email);
        e.target.outerHTML = `<div class="note ok">Si existe una cuenta con <b>${esc(email)}</b>, te llegará un email en unos minutos. Mira también en la carpeta de spam.</div>`;
      } catch (er) { toast(errMsg(er), 'err'); sub(e).disabled = false; }
    });
  } else {
    root.innerHTML = shell(`<form id="fLogin" novalidate>
      <label class="field">Email<input type="email" name="email" autocomplete="username" required autofocus></label>
      <label class="field">Contraseña<input type="password" name="pass" autocomplete="current-password" required></label>
      <button class="btn btn-primary" type="submit">Entrar</button></form>
      <div class="alt"><button type="button" class="btn-link" data-mode="reset">¿Has olvidado tu contraseña?</button></div>
      <div class="foot">${S.backend?.kind === 'demo' ? 'Modo de pruebas local' : 'Solo con invitación. Pide tu cuenta a quien te pasó la web.'}</div>`);
    $('#fLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, email = f.email.value.trim(), pass = f.pass.value;
      if (!email || !pass) return toast('Escribe tu email y tu contraseña.', 'err');
      sub(e).disabled = true;
      sub(e).textContent = 'Entrando…';
      try { await S.backend.signIn(email, pass); }
      catch (er) { toast(errMsg(er), 'err'); sub(e).disabled = false; sub(e).textContent = 'Entrar'; }
    });
  }
  root.querySelector('[data-mode]')?.addEventListener('click', ev => renderLogin(root, ev.target.dataset.mode));
}

export function renderMustChange(root, onDone) {
  document.title = 'Elige tu contraseña · ' + APP_NAME;
  const name = (S.access?.member?.name || '').split(' ')[0];
  root.innerHTML = shell(`<form id="fMust" novalidate>
    <p style="margin:0;font-size:15px">${name ? `Hola, <b>${esc(name)}</b>. ` : ''}Antes de empezar, cambia la contraseña provisional por una tuya.</p>
    <input type="email" name="username" autocomplete="username" value="${esc(S.user?.email || '')}" hidden>
    <label class="field">Contraseña provisional<input type="password" name="cur" autocomplete="current-password" required></label>
    <label class="field">Nueva contraseña<input type="password" name="n1" autocomplete="new-password" minlength="6" required></label>
    <label class="field">Repítela<input type="password" name="n2" autocomplete="new-password" minlength="6" required></label>
    <button class="btn btn-primary" type="submit">Guardar y continuar</button></form>
    <div class="alt"><button type="button" class="btn-link" data-act="logout">Salir</button></div>`);
  $('#fMust').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (f.n1.value.length < 6) return toast('La contraseña debe tener al menos 6 caracteres.', 'err');
    if (f.n1.value !== f.n2.value) return toast('Las dos contraseñas no coinciden.', 'err');
    if (f.n1.value === f.cur.value) return toast('La nueva contraseña debe ser distinta de la provisional.', 'err');
    sub(e).disabled = true;
    try {
      await S.backend.changePassword(f.cur.value, f.n1.value);
      await S.backend.clearMustChange(S.user.uid);
      S.access.member.mustChangePassword = false;
      toast('Contraseña guardada');
      onDone();
    } catch (er) { toast(errMsg(er), 'err'); sub(e).disabled = false; }
  });
}

export function renderNoAccess(root, reason) {
  document.title = APP_NAME;
  root.innerHTML = shell(`<div class="note warn">${reason === 'error'
    ? 'No se ha podido comprobar tu acceso. Revisa tu conexión y recarga la página.'
    : 'Tu cuenta no tiene acceso a la web. Si crees que es un error, habla con quien te dio de alta.'}</div>
    <div class="alt" style="margin-top:18px"><button type="button" class="btn btn-soft" data-act="logout">Salir</button></div>`);
}

export function renderNotConfigured(root) {
  root.innerHTML = shell('<div class="note warn">La web aún no está conectada a su base de datos.</div>');
}
