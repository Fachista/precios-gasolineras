// Alta por invitación: la persona abre el enlace y crea su cuenta.
// Cada enlace sirve una vez y caduca.
import { S, errMsg } from '../store.js';
import { esc, toast, $ } from '../util.js';
import { authShell } from './auth.js';
import { APP_NAME } from '../config.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dlong = ms => { const d = new Date(ms); return `${d.getDate()} de ${MES[d.getMonth()]}`; };

export async function renderInvite(root, code, onRegistered) {
  document.title = 'Invitación · ' + APP_NAME;
  document.body.classList.remove('has-tabs');
  if (S.user && S.access?.member) {
    root.innerHTML = authShell(`<div class="card"><p class="muted">Ya has entrado como ${esc(S.user.email)}. Esta invitación es para otra persona.</p></div>
      <div class="alt" style="display:flex;gap:8px;justify-content:center"><a class="btn secondary" href="#/">Ir a mi cuenta</a><button type="button" class="btn ghost" data-act="logout">Salir</button></div>`);
    return;
  }
  root.innerHTML = authShell('<div class="skel" style="height:280px"></div>');
  let st;
  try { st = await S.backend.checkInvite(code); } catch (e) { root.innerHTML = authShell(`<p class="note err">${errMsg(e)}</p>`); return; }
  const back = '<div class="alt"><a class="btn ghost" href="#/">Ir a entrar</a></div>';
  const fail = msg => { root.innerHTML = authShell(`<div class="card"><p class="muted">${msg}</p></div>${back}`); };
  if (!st.exists) return fail('Esta invitación no existe o se ha anulado. Pide una nueva.');
  if (st.used) return fail('Esta invitación ya se ha usado. Si fuiste tú, entra con tu email.');
  if (st.expires < Date.now()) return fail(`Esta invitación caducó el ${dlong(st.expires)}. Pide una nueva.`);

  root.innerHTML = authShell(`<div class="card"><form id="fInv" class="form" novalidate>
      <h2>Crea tu cuenta</h2>
      <label class="field">Nombre<input class="input" name="name" maxlength="60" autocomplete="given-name"></label>
      <label class="field">Email<input class="input" type="email" name="email" maxlength="120" autocomplete="email">
        <span class="help">Para entrar y para avisarte cuando sea buen momento.</span></label>
      <label class="field">Contraseña<input class="input" type="password" name="p1" autocomplete="new-password" placeholder="Mínimo 6 caracteres"></label>
      <label class="field">Repite la contraseña<input class="input" type="password" name="p2" autocomplete="new-password"></label>
      <button class="btn primary block" type="submit">Crear cuenta</button>
    </form></div>
    <p class="foot">Invitación personal · válida hasta el ${dlong(st.expires)}</p>`, 'Te han invitado');
  $('#fInv').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, b = sub(e);
    const name = f.name.value.trim(), email = f.email.value.trim().toLowerCase();
    if (!name) return toast('Escribe tu nombre', 'err');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Revisa el email', 'err');
    if (f.p1.value.length < 6) return toast('La contraseña necesita al menos 6 caracteres', 'err');
    if (f.p1.value !== f.p2.value) return toast('Las contraseñas no coinciden', 'err');
    b.disabled = true; b.textContent = 'Creando…';
    S.registering = true;
    try {
      const res = await S.backend.registerWithInvite({ code, name, email, password: f.p1.value });
      S.registering = false;
      toast(res.already ? 'Ya tenías cuenta: has entrado con ella' : `Bienvenido/a, ${esc(name.split(' ')[0])}`);
      await onRegistered({ uid: res.uid, email });
    } catch (er) {
      S.registering = false;
      const c = String(er?.code || '');
      toast(c.includes('invalid-credential') || c.includes('wrong-password') ? 'Ese email ya tiene cuenta y la contraseña no coincide' : errMsg(er), 'err');
      b.disabled = false; b.textContent = 'Crear cuenta';
    }
  });
}
