// Alta por invitación: la persona abre el enlace que le has enviado y crea su
// cuenta (nombre, email y contraseña). Cada enlace sirve una vez y caduca.
import { S, errMsg } from '../store.js';
import { esc, toast, fmtFecha, $ } from '../util.js';
import { LOGO } from '../icons.js';
import { APP_NAME } from '../config.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');
const shell = inner => `<div class="auth"><div class="auth-card">
  <div class="auth-logo">${LOGO}<div><h1>${esc(APP_NAME)}</h1><p>Echa gasolina cuando está barata</p></div></div>
  ${inner}</div></div>`;
const isoOf = ms => new Date(ms).toISOString().slice(0, 10);

export async function renderInvite(root, code, onRegistered) {
  document.title = 'Invitación · ' + APP_NAME;
  document.body.className = 'v-neutral';
  if (S.user && S.access?.member) {
    root.innerHTML = shell(`<div class="note">Ya has entrado como <b>${esc(S.user.email)}</b>. Esta invitación es para otra persona: compártela con ella.</div>
      <div class="alt" style="margin-top:18px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
      <a class="btn btn-primary" href="#/">Ir a mi panel</a><button type="button" class="btn btn-soft" data-act="logout">Salir para usarla</button></div>`);
    return;
  }
  root.innerHTML = shell('<div class="skel" style="height:220px"></div>');
  let st;
  try { st = await S.backend.checkInvite(code); } catch (e) {
    root.innerHTML = shell(`<div class="note err">${errMsg(e)}</div>`); return;
  }
  const back = '<div class="alt" style="margin-top:18px"><a class="btn-link" href="#/">Ir a la página de entrada</a></div>';
  if (!st.exists) { root.innerHTML = shell(`<div class="note warn">Esta invitación no existe o ha sido anulada. Pide una nueva a quien te la envió.</div>${back}`); return; }
  if (st.used) { root.innerHTML = shell(`<div class="note warn">Esta invitación ya se ha usado. Si la usaste tú, entra con tu email y tu contraseña.</div>${back}`); return; }
  if (st.expires < Date.now()) { root.innerHTML = shell(`<div class="note warn">Esta invitación caducó el ${fmtFecha(isoOf(st.expires))}. Pide una nueva a quien te la envió.</div>${back}`); return; }

  root.innerHTML = shell(`<p style="margin:0 0 18px;font-size:15px;line-height:1.6">Te han invitado. Aquí verás cuándo te conviene repostar en tus gasolineras y te avisaremos por email cuando sea buen momento. <b>Crea tu cuenta:</b></p>
    <form id="fInv" novalidate>
      <label class="field">Tu nombre<input name="name" maxlength="60" autocomplete="given-name" required></label>
      <label class="field">Tu email<input type="email" name="email" maxlength="120" autocomplete="email" required>
        <span class="help">Lo usarás para entrar y para recibir los avisos.</span></label>
      <label class="field">Elige una contraseña<input type="password" name="p1" minlength="6" autocomplete="new-password" required>
        <span class="help">Mínimo 6 caracteres.</span></label>
      <label class="field">Repítela<input type="password" name="p2" minlength="6" autocomplete="new-password" required></label>
      <button class="btn btn-primary" type="submit">Crear mi cuenta</button>
    </form>
    <div class="foot">Invitación personal · válida hasta el ${fmtFecha(isoOf(st.expires))}</div>`);
  $('#fInv').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, b = sub(e);
    const name = f.name.value.trim(), email = f.email.value.trim().toLowerCase();
    if (!name) return toast('Escribe tu nombre.', 'err');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Revisa el email: no parece válido.', 'err');
    if (f.p1.value.length < 6) return toast('La contraseña debe tener al menos 6 caracteres.', 'err');
    if (f.p1.value !== f.p2.value) return toast('Las dos contraseñas no coinciden.', 'err');
    b.disabled = true; b.textContent = 'Creando tu cuenta…';
    S.registering = true;
    try {
      const res = await S.backend.registerWithInvite({ code, name, email, password: f.p1.value });
      S.registering = false;
      if (res.already) toast('Ya tenías cuenta y has entrado con ella. La invitación no se ha gastado.', 'info', 7000);
      else toast(`¡Bienvenido/a, ${esc(name.split(' ')[0])}! Tu cuenta está lista.`);
      await onRegistered({ uid: res.uid, email });
    } catch (er) {
      S.registering = false;
      const c = String(er?.code || '');
      toast(c.includes('invalid-credential') || c.includes('wrong-password')
        ? 'Ese email ya tiene una cuenta y la contraseña no coincide. Si es tuya, entra desde la página de inicio.'
        : errMsg(er), 'err', 8000);
      b.disabled = false; b.textContent = 'Crear mi cuenta';
    }
  });
}
