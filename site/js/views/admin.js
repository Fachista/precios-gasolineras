// Usuarios (solo administrador): invitaciones, desactivar, restablecer
// contraseña y bajas. El administrador NO puede ver los datos de los demás.
import { S, navHtml, errMsg } from '../store.js';
import { esc, toast, confirmDialog, copyText, canShare, loadScript, fmtFecha, $ } from '../util.js';
import { icon } from '../icons.js';
import { APP_NAME } from '../config.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');
const QR_JS = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const QR_SRI = 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k';

let members = [];
let invites = [];
let fresh = null;   // invitación recién creada (se muestra destacada)

const linkOf = code => `${location.origin}${location.pathname}#/invitacion/${code}`;
const dmy = ms => fmtFecha(new Date(ms).toISOString().slice(0, 10));
const shareText = 'Te invito a Precios Gasolineras: te dice cuándo conviene repostar en tus gasolineras y te avisa por email. Crea tu cuenta aquí:';

export async function renderAdmin(root) {
  document.title = 'Usuarios · ' + APP_NAME;
  document.body.className = 'v-neutral';
  if (!S.access?.isAdmin) { location.hash = '#/'; return; }
  fresh = null;
  root.innerHTML = navHtml('usuarios') + `<main><div class="wrap narrow">
    <div class="sec-head first"><div class="kicker">${icon('usuarios', 14)}Administración</div><h1>Usuarios</h1>
      <div class="lead">Solo entra quien tenga una invitación tuya. Cada persona ve únicamente sus datos: tú tampoco ves los repostajes ni el coche de los demás.</div></div>
    <form class="card" id="fInvite" autocomplete="off"><h3>${icon('mas', 14)}Invitar a alguien</h3>
      <p class="muted" style="margin:0 0 14px;font-size:13.5px">Se crea un enlace personal: sirve para <b>una sola persona</b> y caduca a los 7 días. Al abrirlo, ella misma pone su nombre, su email y su contraseña.</p>
      <div class="row">
        <label class="field grow">¿Para quién es? (opcional, solo lo ves tú)<input name="label" maxlength="60" placeholder="Ej.: Madre de Pablo"></label>
        <button class="btn btn-primary" type="submit">Crear invitación</button>
      </div>
      <div id="invFresh"></div>
    </form>
    <div class="card flush" id="invList" style="margin-top:16px"></div>
    <div class="card flush" id="mList" style="margin-top:16px"><h3>${icon('usuarios', 14)}Cuentas</h3><div class="skel" style="height:120px;margin:0 20px 20px"></div></div>
  </div></main>`;
  bind();
  await load();
}

async function load() {
  try {
    [members, invites] = await Promise.all([S.backend.listMembers(), S.backend.listInvites()]);
  } catch (e) { $('#mList').innerHTML = `<div class="note err" style="margin:20px">${errMsg(e)}</div>`; return; }
  draw();
}

function inviteActions(code) {
  return `<button type="button" class="act" data-copy="${code}">Copiar enlace</button>`
    + (canShare() ? `<button type="button" class="act" data-share="${code}">Compartir</button>` : '')
    + `<button type="button" class="act" data-qr="${code}">Código QR</button>`;
}

function draw() {
  const now = Date.now();
  // Invitación recién creada
  $('#invFresh').innerHTML = fresh ? `<div class="invite-box">
      <div class="small muted">Enlace de invitación${fresh.label ? ` para <b style="color:var(--text)">${esc(fresh.label)}</b>` : ''} · válido hasta el ${dmy(fresh.expires)}</div>
      <input class="invite-link" readonly value="${esc(linkOf(fresh.code))}" aria-label="Enlace de invitación">
      <div class="invite-acts">
        <button type="button" class="btn btn-sm btn-primary" data-copy="${fresh.code}">${icon('check', 14)}Copiar enlace</button>
        ${canShare() ? `<button type="button" class="btn btn-sm btn-soft" data-share="${fresh.code}">Compartir…</button>` : ''}
        <button type="button" class="btn btn-sm btn-soft" data-qr="${fresh.code}">Código QR</button>
      </div></div>` : '';

  // Invitaciones pendientes (sin usar)
  const pending = invites.filter(i => !i.usedBy).sort((a, b) => b.created - a.created);
  $('#invList').innerHTML = `<h3>${icon('calendario', 14)}Invitaciones pendientes (${pending.length})</h3>` + (pending.length
    ? `<div class="table-wrap"><table class="table"><thead><tr><th>Para</th><th>Creada</th><th>Caduca</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>${
      pending.map(i => {
        const dead = i.expires < now;
        return `<tr><td>${i.label ? `<b>${esc(i.label)}</b>` : '<span class="muted">Sin nota</span>'}</td><td class="nowrap">${dmy(i.created)}</td>
          <td class="nowrap">${dead ? '<span class="tag bad">Caducada</span>' : dmy(i.expires)}</td>
          <td class="nowrap">${dead ? '' : inviteActions(i.code)}<button type="button" class="act del" data-revoke="${i.code}">${dead ? 'Borrar' : 'Anular'}</button></td></tr>`;
      }).join('')}</tbody></table></div>`
    : '<p class="muted" style="margin:0 26px 22px;font-size:13.5px">No hay invitaciones esperando. Cuando alguien use la suya, aparecerá abajo en Cuentas.</p>');

  // Cuentas
  const me = S.user.uid;
  const labelOf = code => invites.find(i => i.code === code)?.label;
  const rows = [...members].sort((a, b) => (a.uid === me ? -1 : b.uid === me ? 1 : (b.created || 0) - (a.created || 0))).map(m => {
    const alta = m.created ? new Date(m.created).toLocaleDateString('es-ES') : '—';
    const state = m.deleting ? '<span class="tag bad">Eliminándose</span>' : m.active ? '<span class="tag good">Activo</span>' : '<span class="tag bad">Desactivado</span>';
    const via = m.invite && labelOf(m.invite) ? `<div class="small muted">Invitación: ${esc(labelOf(m.invite))}</div>` : '';
    const acts = m.uid === me
      ? '<span class="muted small">(tú)</span>'
      : m.deleting ? '<span class="muted small">Se borra en la próxima actualización</span>'
      : `<button type="button" class="act" data-toggle="${m.uid}">${m.active ? 'Desactivar' : 'Activar'}</button>
         <button type="button" class="act" data-reset="${m.uid}">Email de contraseña</button>
         <button type="button" class="act del" data-delete="${m.uid}">Eliminar</button>`;
    return `<tr><td><b>${esc(m.name || '—')}</b>${via}</td><td>${esc(m.email || '')}</td><td class="nowrap">${state}</td><td class="nowrap">${alta}</td><td class="nowrap">${acts}</td></tr>`;
  }).join('');
  $('#mList').innerHTML = `<h3>${icon('usuarios', 14)}Cuentas (${members.length})</h3>
    <div class="table-wrap"><table class="table"><thead><tr><th>Nombre</th><th>Email</th><th>Estado</th><th>Alta</th><th><span class="sr-only">Acciones</span></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

async function showQr(code) {
  const url = linkOf(code);
  try { await loadScript(QR_JS, QR_SRI); } catch { return toast('No se pudo generar el QR. Usa «Copiar enlace».', 'err'); }
  const qr = window.qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const inv = invites.find(i => i.code === code) || fresh;
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="qrT" style="text-align:center">
    <h3 id="qrT">Escanéalo con la cámara del móvil</h3>
    <p style="margin-bottom:16px">${inv?.label ? `Invitación para <b>${esc(inv.label)}</b> · ` : ''}válida hasta el ${dmy(inv?.expires || Date.now())}</p>
    <div class="qr-card"><svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="Código QR de la invitación"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${d}" fill="#0a0e1a"/></svg></div>
    <div class="acts" style="justify-content:center;margin-top:18px"><button type="button" class="btn btn-soft" data-close>Cerrar</button></div></div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg);
}

function bind() {
  $('#fInvite').addEventListener('submit', async e => {
    e.preventDefault();
    const b = sub(e);
    b.disabled = true;
    try {
      fresh = await S.backend.createInvite({ label: e.target.label.value.trim().slice(0, 60) });
      invites.push(fresh);
      e.target.label.value = '';
      draw();
      toast('Invitación creada. Envíasela por WhatsApp o enséñale el código QR.');
    } catch (er) { toast(errMsg(er), 'err'); }
    b.disabled = false;
  });
  document.querySelector('main').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    try {
      if (d.copy) { toast(await copyText(linkOf(d.copy)) ? 'Enlace copiado. Pégalo en WhatsApp, un SMS o un email.' : 'No se pudo copiar: selecciona el enlace y cópialo a mano.', 'good'); return; }
      if (d.share) { try { await navigator.share({ title: APP_NAME, text: shareText, url: linkOf(d.share) }); } catch { /* cancelado */ } return; }
      if (d.qr) { showQr(d.qr); return; }
      if (d.revoke) {
        const inv = invites.find(i => i.code === d.revoke);
        const dead = inv && inv.expires < Date.now();
        if (!dead && !(await confirmDialog({ title: '¿Anular esta invitación?', text: 'El enlace dejará de funcionar. Podrás crear otra cuando quieras.', ok: 'Anular', danger: true }))) return;
        await S.backend.deleteInvite(d.revoke);
        invites = invites.filter(i => i.code !== d.revoke);
        if (fresh?.code === d.revoke) fresh = null;
        toast(dead ? 'Invitación borrada' : 'Invitación anulada');
        draw();
        return;
      }
      const m = members.find(x => x.uid === (d.toggle || d.reset || d.delete));
      if (!m) return;
      if (d.toggle) {
        await S.backend.setMemberActive(m.uid, !m.active);
        m.active = !m.active;
        toast(m.active ? `${esc(m.name)} vuelve a tener acceso` : `${esc(m.name)} ya no puede entrar`);
        draw();
      } else if (d.reset) {
        await S.backend.sendReset(m.email);
        toast(`Enviado a ${esc(m.email)} un enlace para elegir contraseña`);
      } else if (d.delete) {
        const ok = await confirmDialog({ title: `¿Eliminar a ${m.name}?`, text: 'Pierde el acceso al momento. Su cuenta y todos sus datos (gasolineras y repostajes) se borran en la siguiente actualización automática. No se puede deshacer.', ok: 'Eliminar', danger: true });
        if (!ok) return;
        await S.backend.requestDelete(m.uid);
        toast(`${esc(m.name)} eliminado`);
        await load();
      }
    } catch (er) { toast(errMsg(er), 'err'); }
  });
}
