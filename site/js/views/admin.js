// Usuarios (solo administrador): invitaciones y cuentas. El administrador no
// puede ver los datos de los demás.
import { S, shell, errMsg } from '../store.js';
import { esc, toast, confirmDialog, openSheet, copyText, canShare, loadScript, fmtFecha, $ } from '../util.js';
import { icon } from '../icons.js';
import { APP_NAME } from '../config.js';

const sub = e => e.submitter || e.target.querySelector('[type=submit]');
const QR_JS = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const QR_SRI = 'sha384-8FWZA6BGMXhsfO+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE/NIAkl9z2k';
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dmes = ms => { const d = new Date(ms); return `${d.getDate()} ${MES3[d.getMonth()]}`; };
const shareText = 'Te invito a Precios Gasolineras: te dice cuándo conviene repostar. Crea tu cuenta aquí:';

let members = [], invites = [], fresh = null;
const linkOf = code => `${location.origin}${location.pathname}#/invitacion/${code}`;

export async function renderAdmin(root) {
  document.title = 'Usuarios · ' + APP_NAME;
  if (!S.access?.isAdmin) { location.hash = '#/'; return; }
  fresh = null;
  root.innerHTML = shell('usuarios', `<main class="page">
    <div class="page-head"><h1>Usuarios</h1></div>
    <div class="card"><form id="fInvite" class="form" novalidate autocomplete="off">
      <div><h2>Invitar a alguien</h2><p class="small muted" style="margin-top:2px">El enlace vale para una persona y caduca en 7 días.</p></div>
      <label class="field">Para quién (solo lo ves tú)<input class="input" name="label" maxlength="60" placeholder="Madre de Pablo"></label>
      <button class="btn primary" type="submit">Crear invitación</button>
    </form><div id="invFresh"></div></div>
    <div id="invList"></div>
    <div id="mList"><div class="skel" style="height:120px;margin-top:28px"></div></div>
  </main>`);
  bind();
  await load();
}

async function load() {
  try { [members, invites] = await Promise.all([S.backend.listMembers(), S.backend.listInvites()]); }
  catch (e) { $('#mList').innerHTML = `<p class="note err" style="margin-top:20px">${errMsg(e)}</p>`; return; }
  draw();
}

function shareBtns(code) {
  return `<button type="button" class="icon-btn" data-copy="${code}" aria-label="Copiar enlace" title="Copiar enlace">${icon('copiar', 19)}</button>`
    + (canShare() ? `<button type="button" class="icon-btn" data-share="${code}" aria-label="Compartir" title="Compartir">${icon('compartir', 19)}</button>` : '')
    + `<button type="button" class="icon-btn" data-qr="${code}" aria-label="Código QR" title="Código QR">${icon('qr', 19)}</button>`;
}

function draw() {
  const now = Date.now();
  $('#invFresh').innerHTML = fresh ? `<div class="invite-box">
      <div class="small" style="font-weight:600">${fresh.label ? `Para ${esc(fresh.label)}` : 'Invitación creada'}</div>
      <input class="invite-link" readonly value="${esc(linkOf(fresh.code))}" aria-label="Enlace de invitación">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canShare() ? `<button type="button" class="btn primary sm" data-share="${fresh.code}">${icon('compartir', 17)}Compartir</button>` : ''}
        <button type="button" class="btn ${canShare() ? 'secondary' : 'primary'} sm" data-copy="${fresh.code}">${icon('copiar', 17)}Copiar enlace</button>
        <button type="button" class="btn secondary sm" data-qr="${fresh.code}">${icon('qr', 17)}QR</button>
      </div></div>` : '';

  const pending = invites.filter(i => !i.usedBy).sort((a, b) => b.created - a.created);
  $('#invList').innerHTML = pending.length ? `<section class="section"><h2>Invitaciones sin usar</h2><div class="card" style="padding-top:0;padding-bottom:0"><div class="rows">${
    pending.map(i => {
      const dead = i.expires < now;
      return `<div class="row"><div class="main"><div class="name"><span>${i.label ? esc(i.label) : 'Sin nota'}</span>${dead ? '<span class="tag bad">Caducada</span>' : ''}</div>
        <div class="sub">${dead ? `Caducó el ${dmes(i.expires)}` : `Caduca el ${dmes(i.expires)}`}</div></div>
        <div style="display:flex">${dead ? '' : shareBtns(i.code)}<button type="button" class="icon-btn" data-revoke="${i.code}" aria-label="${dead ? 'Borrar' : 'Anular'}" title="${dead ? 'Borrar' : 'Anular'}">${icon('basura', 19)}</button></div></div>`;
    }).join('')}</div></div></section>` : '';

  const me = S.user.uid;
  const labelOf = code => invites.find(i => i.code === code)?.label;
  const rows = [...members].sort((a, b) => (a.uid === me ? -1 : b.uid === me ? 1 : (b.created || 0) - (a.created || 0))).map(m => {
    const state = m.deleting ? '<span class="tag bad">Eliminándose</span>' : m.active ? '' : '<span class="tag bad">Desactivado</span>';
    const via = labelOf(m.invite);
    return `<div class="row${m.uid === me || m.deleting ? '' : ' tap'}"${m.uid === me || m.deleting ? '' : ` data-m="${m.uid}" role="button" tabindex="0"`}>
      <div class="main"><div class="name"><span>${esc(m.name || '—')}</span>${m.uid === me ? '<span class="tag accent">Tú</span>' : ''}${state}</div>
      <div class="sub">${esc(m.email || '')}${via ? ` · ${esc(via)}` : ''}</div></div>
      ${m.uid === me || m.deleting ? '' : icon('derecha', 18)}</div>`;
  }).join('');
  $('#mList').innerHTML = `<section class="section"><h2>Cuentas (${members.length})</h2><div class="card" style="padding-top:0;padding-bottom:0"><div class="rows">${rows}</div></div></section>`;
}

async function showQr(code) {
  try { await loadScript(QR_JS, QR_SRI); } catch { return toast('No se pudo generar el QR', 'err'); }
  const qr = window.qrcode(0, 'M');
  qr.addData(linkOf(code));
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const inv = invites.find(i => i.code === code) || fresh;
  openSheet(`<div class="sheet-head"><h2>${inv?.label ? esc(inv.label) : 'Invitación'}</h2><button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x', 20)}</button></div>
    <div style="text-align:center"><div class="qr"><svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges" role="img" aria-label="Código QR de la invitación"><rect x="-3" y="-3" width="${n + 6}" height="${n + 6}" fill="#fff"/><path d="${d}" fill="#101318"/></svg></div>
    <p class="small muted" style="margin-top:12px">Que lo escanee con la cámara del móvil.</p></div>`, { label: 'Código QR' });
}

function memberMenu(m) {
  const s = openSheet(`<div class="sheet-head"><div><h2>${esc(m.name)}</h2><p class="small muted">${esc(m.email)}</p></div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x', 20)}</button></div>
    <div class="stack">
      <button type="button" class="btn secondary block" data-do="reset">Enviarle email para cambiar la contraseña</button>
      <button type="button" class="btn secondary block" data-do="toggle">${m.active ? 'Quitarle el acceso' : 'Devolverle el acceso'}</button>
      <button type="button" class="btn danger block" data-do="delete">Eliminar cuenta</button>
    </div>`, { label: m.name });
  s.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    s.close();
    try {
      if (b.dataset.do === 'reset') { await S.backend.sendReset(m.email); toast('Email enviado'); }
      else if (b.dataset.do === 'toggle') {
        await S.backend.setMemberActive(m.uid, !m.active);
        m.active = !m.active;
        toast(m.active ? 'Acceso devuelto' : 'Ya no puede entrar');
        draw();
      } else {
        if (!(await confirmDialog({ title: `¿Eliminar a ${m.name}?`, text: 'Se borrarán su cuenta, sus gasolineras y sus repostajes. No se puede deshacer.', ok: 'Eliminar', danger: true }))) return;
        await S.backend.requestDelete(m.uid);
        toast('Cuenta eliminada');
        await load();
      }
    } catch (er) { toast(errMsg(er), 'err'); }
  });
}

function bind() {
  $('#fInvite').addEventListener('submit', async e => {
    e.preventDefault();
    const b = sub(e); b.disabled = true;
    try {
      fresh = await S.backend.createInvite({ label: e.target.label.value.trim().slice(0, 60) });
      invites.push(fresh);
      e.target.label.value = '';
      draw();
    } catch (er) { toast(errMsg(er), 'err'); }
    b.disabled = false;
  });
  document.querySelector('main').addEventListener('click', async e => {
    const b = e.target.closest('button, [data-m]'); if (!b) return;
    const d = b.dataset;
    try {
      if (d.copy) { const ok = await copyText(linkOf(d.copy)); toast(ok ? 'Enlace copiado' : 'No se pudo copiar el enlace', ok ? 'good' : 'err'); }
      else if (d.share) { try { await navigator.share({ title: APP_NAME, text: shareText, url: linkOf(d.share) }); } catch { /* cancelado */ } }
      else if (d.qr) showQr(d.qr);
      else if (d.revoke) {
        const inv = invites.find(i => i.code === d.revoke), dead = inv && inv.expires < Date.now();
        if (!dead && !(await confirmDialog({ title: '¿Anular la invitación?', text: 'El enlace dejará de funcionar.', ok: 'Anular', danger: true }))) return;
        await S.backend.deleteInvite(d.revoke);
        invites = invites.filter(i => i.code !== d.revoke);
        if (fresh?.code === d.revoke) fresh = null;
        draw();
      } else if (d.m) { const m = members.find(x => x.uid === d.m); if (m) memberMenu(m); }
    } catch (er) { toast(errMsg(er), 'err'); }
  });
}

export { fmtFecha };
