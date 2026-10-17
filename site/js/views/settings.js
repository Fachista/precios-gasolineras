// Ajustes: perfil, coche, avisos por email y contraseña.
import { S, navHtml, errMsg } from '../store.js';
import { esc, fmt, toast, parseNum, $ } from '../util.js';
import { icon } from '../icons.js';
import { carConfig } from '../analytics.js';

/** Botón que envió el formulario (con Enter o requestSubmit() no siempre viene). */
const sub = e => e.submitter || e.target.querySelector('[type=submit]');

export function renderSettings(root) {
  document.title = 'Ajustes · Precios Gasolineras';
  document.body.className = 'v-neutral';
  const p = S.profile || {}, m = S.access?.member || {};
  const car = carConfig(p);
  const fuel = p.fuel === 'Diesel' ? 'Diesel' : 'Gas95';
  const al = p.alerts || {};
  const alertEmail = al.email || m.email || S.user?.email || '';
  root.innerHTML = navHtml('ajustes') + `<main><div class="wrap narrow">
    <div class="sec-head first"><div class="kicker">${icon('ajustes', 14)}Ajustes</div><h1>Tu cuenta</h1>
      <div class="lead">Todo lo que guardes aquí es solo tuyo: nadie más puede verlo.</div></div>
    <div class="settings-grid">
      <form class="card" id="fProfile"><h3>${icon('persona', 14)}Tu perfil</h3><p class="desc">Así te saludamos en la web y en los emails.</p>
        <div class="row"><label class="field grow">Nombre<input name="name" maxlength="60" value="${esc(p.name || m.name || '')}" required></label>
        <button class="btn btn-primary" type="submit">Guardar</button></div></form>

      <form class="card" id="fCar"><h3>${icon('coche', 14)}Tu coche</h3>
        <p class="desc">El carburante decide el veredicto y los avisos. El consumo y el depósito se usan para estimar kilómetros y combustible restante.</p>
        <div class="row" style="margin-bottom:14px"><div class="seg" role="group" aria-label="Carburante">${['Gas95', 'Diesel'].map(f =>
          `<button type="button" class="${f === fuel ? 'on' : ''}" data-fuel="${f}" aria-pressed="${f === fuel}">${f === 'Gas95' ? 'Gasolina 95' : 'Diésel'}</button>`).join('')}</div></div>
        <div class="row">
          <label class="field">Consumo (L/100 km)<input name="consumo" inputmode="decimal" value="${fmt(car.consumo, 1)}" style="width:150px"></label>
          <label class="field">Depósito (litros)<input name="tank" inputmode="decimal" value="${fmt(car.tank, 0)}" style="width:130px"></label>
          <label class="field">Km iniciales<input name="initialKm" inputmode="numeric" value="${car.initialKm || ''}" placeholder="opcional" style="width:150px"></label>
          <button class="btn btn-primary" type="submit">Guardar</button>
        </div>
        <div class="form-hint">Km iniciales: los que tenía el coche antes de tu primer repostaje anotado. Sirven para estimar los km cuando no los escribes.</div></form>

      <form class="card" id="fAlerts"><h3>${icon('campana', 14)}Avisos por email</h3>
        <p class="desc">Te escribimos cuando tu carburante, en tu gasolinera principal, está en su mínimo de los últimos 30 días. Como mucho un aviso cada 3 días, salvo que baje todavía más.</p>
        <label class="switch" style="margin-bottom:16px"><input type="checkbox" name="enabled"${al.enabled ? ' checked' : ''}><span class="tr"></span>Avisarme por email</label>
        <div class="row"><label class="field grow">Email para los avisos<input type="email" name="email" maxlength="120" value="${esc(alertEmail)}"></label>
        <button class="btn btn-primary" type="submit">Guardar</button></div></form>

      <form class="card" id="fPass" autocomplete="on"><h3>${icon('candado', 14)}Contraseña</h3>
        <input type="email" name="username" autocomplete="username" value="${esc(S.user?.email || '')}" hidden>
        <div class="row">
          <label class="field grow">Contraseña actual<input type="password" name="cur" autocomplete="current-password" required></label>
          <label class="field grow">Nueva<input type="password" name="n1" autocomplete="new-password" minlength="6" required></label>
          <label class="field grow">Repite la nueva<input type="password" name="n2" autocomplete="new-password" minlength="6" required></label>
          <button class="btn btn-primary" type="submit">Cambiar</button>
        </div></form>

      <div class="card"><h3>${icon('salir', 14)}Sesión</h3><p class="desc">Has entrado como <b>${esc(S.user?.email || '')}</b>.</p>
        <button type="button" class="btn btn-danger" data-act="logout">Cerrar sesión</button></div>
    </div></div></main>`;
  bind();
}

async function save(patch, msg, btn) {
  if (btn) btn.disabled = true;
  try {
    await S.backend.saveProfile(S.user.uid, patch);
    for (const [k, v] of Object.entries(patch)) {
      const ks = k.split('/'); let cur = S.profile;
      for (let i = 0; i < ks.length - 1; i++) cur = cur[ks[i]] ??= {};
      cur[ks[ks.length - 1]] = v;
    }
    toast(msg);
  } catch (e) { toast(errMsg(e), 'err'); }
  if (btn) btn.disabled = false;
}

function bind() {
  $('#fProfile').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (!name) return toast('Escribe tu nombre.', 'err');
    save({ name }, 'Perfil guardado', sub(e));
  });
  $('#fCar').addEventListener('click', e => {
    const b = e.target.closest('[data-fuel]'); if (!b) return;
    $('#fCar').querySelectorAll('[data-fuel]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    save({ fuel: b.dataset.fuel }, `Carburante: ${b.dataset.fuel === 'Gas95' ? 'gasolina 95' : 'diésel'}`);
  });
  $('#fCar').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    const consumo = parseNum(f.consumo.value), tank = parseNum(f.tank.value);
    const ik = f.initialKm.value.trim() === '' ? 0 : parseNum(f.initialKm.value);
    if (!(consumo > 0 && consumo < 40)) return toast('El consumo debe estar entre 1 y 40 L/100 km.', 'err');
    if (!(tank > 0 && tank < 200)) return toast('El depósito debe estar entre 1 y 200 litros.', 'err');
    if (!(ik >= 0 && ik < 3000000)) return toast('Los km iniciales no son válidos.', 'err');
    save({ car: { consumo: Math.round(consumo * 10) / 10, tank: Math.round(tank), initialKm: Math.round(ik) } }, 'Datos del coche guardados', sub(e));
  });
  $('#fAlerts').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, email = f.email.value.trim(), enabled = f.enabled.checked;
    if (enabled && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Escribe un email válido para los avisos.', 'err');
    save({ alerts: { enabled, email } }, enabled ? 'Avisos activados' : 'Avisos desactivados', sub(e));
  });
  $('#fAlerts').enabled.addEventListener('change', e => $('#fAlerts').requestSubmit());
  $('#fPass').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (f.n1.value.length < 6) return toast('La nueva contraseña debe tener al menos 6 caracteres.', 'err');
    if (f.n1.value !== f.n2.value) return toast('Las dos contraseñas nuevas no coinciden.', 'err');
    sub(e).disabled = true;
    try {
      await S.backend.changePassword(f.cur.value, f.n1.value);
      f.reset();
      toast('Contraseña cambiada');
    } catch (er) { toast(errMsg(er), 'err'); }
    sub(e).disabled = false;
  });
}
