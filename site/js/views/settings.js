// Ajustes: perfil, coche, avisos, apariencia y contraseña.
import { S, shell, saveProfile, errMsg } from '../store.js';
import { esc, fmt, toast, parseNum, $, applyTheme, getThemePref } from '../util.js';
import { icon } from '../icons.js';
import { carConfig } from '../analytics.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');

export function renderSettings(root) {
  document.title = 'Ajustes · Precios Gasolineras';
  const p = S.profile || {}, m = S.access?.member || {};
  const car = carConfig(p);
  const fuel = p.fuel === 'Diesel' ? 'Diesel' : 'Gas95';
  const al = p.alerts || {};
  const theme = getThemePref();
  const segBtns = (name, opts, cur) => opts.map(([v, t]) => `<button type="button" data-${name}="${v}" class="${v === cur ? 'on' : ''}" aria-pressed="${v === cur}">${t}</button>`).join('');
  root.innerHTML = shell('ajustes', `<main class="page">
    <div class="page-head"><h1>Ajustes</h1></div>

    <section class="section" style="margin-top:0"><h2>Tu coche</h2><div class="card">
      <form class="form" id="fCar" novalidate>
        <div class="seg full" role="group" aria-label="Carburante">${segBtns('fuel', [['Gas95', 'Gasolina 95'], ['Diesel', 'Diésel']], fuel)}</div>
        <div class="grid2">
          <label class="field">Consumo (L/100 km)<input class="input" name="consumo" inputmode="decimal" value="${fmt(car.consumo, 1)}"></label>
          <label class="field">Depósito (L)<input class="input" name="tank" inputmode="decimal" value="${fmt(car.tank, 0)}"></label>
        </div>
        <label class="field">Kilómetros al empezar<input class="input" name="initialKm" inputmode="numeric" value="${car.initialKm || ''}" placeholder="opcional">
          <span class="help">Para calcular los km cuando no los anotas.</span></label>
        <button class="btn secondary" type="submit">Guardar</button>
      </form></div></section>

    <section class="section"><h2>Avisos</h2><div class="card">
      <form class="form" id="fAlerts" novalidate>
        <label class="switch"><span>Avisarme por email cuando sea buen momento</span><input type="checkbox" name="enabled"${al.enabled ? ' checked' : ''}><span class="tr"></span></label>
        <label class="field">Email<input class="input" type="email" name="email" maxlength="120" value="${esc(al.email || m.email || S.user?.email || '')}"></label>
        <button class="btn secondary" type="submit">Guardar</button>
      </form></div></section>

    <section class="section"><h2>Apariencia</h2><div class="card">
      <div class="seg full" role="group" aria-label="Apariencia">${segBtns('th', [['auto', 'Automática'], ['light', 'Clara'], ['dark', 'Oscura']], theme)}</div>
    </div></section>

    <section class="section"><h2>Perfil</h2><div class="card">
      <form class="form" id="fProfile" novalidate>
        <label class="field">Nombre<input class="input" name="name" maxlength="60" value="${esc(p.name || m.name || '')}"></label>
        <button class="btn secondary" type="submit">Guardar</button>
      </form></div></section>

    <section class="section"><h2>Contraseña</h2><div class="card">
      <form class="form" id="fPass" novalidate>
        <input type="email" name="username" autocomplete="username" value="${esc(S.user?.email || '')}" hidden>
        <label class="field">Actual<input class="input" type="password" name="cur" autocomplete="current-password"></label>
        <div class="grid2">
          <label class="field">Nueva<input class="input" type="password" name="n1" autocomplete="new-password"></label>
          <label class="field">Repítela<input class="input" type="password" name="n2" autocomplete="new-password"></label>
        </div>
        <button class="btn secondary" type="submit">Cambiar contraseña</button>
      </form></div></section>

    ${S.access?.isAdmin ? `<section class="section"><a class="card" href="#/usuarios" style="display:flex;align-items:center;gap:12px;color:var(--text)">${icon('usuarios', 20)}<span style="flex:1;font-weight:560">Usuarios e invitaciones</span>${icon('derecha', 18)}</a></section>` : ''}

    <button type="button" class="btn danger block" style="margin-top:28px" data-act="logout">${icon('salir', 18)}Cerrar sesión</button>
    <p class="foot">${esc(S.user?.email || '')}</p>
  </main>`);
  bind();
}

async function save(patch, msg, btn) {
  if (btn) btn.disabled = true;
  try { await saveProfile(patch); toast(msg); } catch (e) { toast(errMsg(e), 'err'); }
  if (btn) btn.disabled = false;
}

function bind() {
  $('#fCar').addEventListener('click', e => {
    const b = e.target.closest('[data-fuel]'); if (!b) return;
    b.parentElement.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    save({ fuel: b.dataset.fuel }, b.dataset.fuel === 'Gas95' ? 'Usas gasolina 95' : 'Usas diésel');
  });
  $('#fCar').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const consumo = parseNum(f.consumo.value), tank = parseNum(f.tank.value);
    const ik = f.initialKm.value.trim() === '' ? 0 : parseNum(f.initialKm.value);
    if (!(consumo > 0 && consumo < 40)) return toast('El consumo debe estar entre 1 y 40', 'err');
    if (!(tank > 0 && tank < 200)) return toast('El depósito debe estar entre 1 y 200 litros', 'err');
    if (!(ik >= 0 && ik < 3000000)) return toast('Revisa los kilómetros', 'err');
    save({ car: { consumo: Math.round(consumo * 10) / 10, tank: Math.round(tank), initialKm: Math.round(ik) } }, 'Guardado', sub(e));
  });
  $('#fAlerts').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, email = f.email.value.trim(), enabled = f.enabled.checked;
    if (enabled && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Revisa el email', 'err');
    save({ alerts: { enabled, email } }, enabled ? 'Avisos activados' : 'Avisos desactivados', sub(e));
  });
  $('#fAlerts').enabled.addEventListener('change', () => $('#fAlerts').requestSubmit());
  document.querySelector('[aria-label="Apariencia"]').addEventListener('click', e => {
    const b = e.target.closest('button[data-th]'); if (!b) return;
    b.parentElement.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    applyTheme(b.dataset.th);
  });
  $('#fProfile').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) return toast('Escribe tu nombre', 'err');
    save({ name }, 'Guardado', sub(e));
  });
  $('#fPass').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, b = sub(e);
    if (!f.cur.value) return toast('Escribe tu contraseña actual', 'err');
    if (f.n1.value.length < 6) return toast('La nueva necesita al menos 6 caracteres', 'err');
    if (f.n1.value !== f.n2.value) return toast('Las contraseñas nuevas no coinciden', 'err');
    b.disabled = true;
    try { await S.backend.changePassword(f.cur.value, f.n1.value); f.reset(); toast('Contraseña cambiada'); }
    catch (er) { toast(errMsg(er), 'err'); }
    b.disabled = false;
  });
}
