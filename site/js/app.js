// Arranque, sesión y navegación entre pantallas (#/, #/gasolineras, #/ajustes, #/usuarios).
import { FIREBASE } from './config.js';
import { S, resetData, loadAll, loadPrices, refreshLive, errMsg } from './store.js';
import { LOGO } from './icons.js';
import { esc } from './util.js';
import { hideTip } from './charts.js';
import { renderPanel, refreshPanelLive, resetPanelState } from './views/panel.js';
import { renderStations } from './views/stations.js';
import { renderSettings } from './views/settings.js';
import { renderAdmin } from './views/admin.js';
import { renderLogin, renderMustChange, renderNoAccess, renderNotConfigured } from './views/auth.js';
import { renderInvite } from './views/invite.js';

const root = document.getElementById('app');
const BOOT = `<div class="boot">${LOGO}</div>`;
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
let page = '';
let routeSeq = 0, authSeq = 0;
let pendingAnchor = null;
let lastLive = 0;

async function boot() {
  try {
    const wantDemo = isLocal && (new URLSearchParams(location.search).has('demo') || !FIREBASE.apiKey);
    if (FIREBASE.apiKey && !wantDemo) S.backend = await (await import('./backend-firebase.js')).createFirebaseBackend();
    else if (wantDemo) S.backend = await (await import('./backend-demo.js')).createDemoBackend();
    else { renderNotConfigured(root); return; }
  } catch (e) {
    root.innerHTML = `<div class="auth"><div class="auth-card"><div class="note err">No se pudo iniciar la web: ${esc(e.message)}. Comprueba tu conexión y recarga.</div></div></div>`;
    return;
  }
  S.backend.onAuth(onUser);
  addEventListener('hashchange', route);
}

async function onUser(u) {
  // Durante el alta por invitación la sesión cambia a mitad del proceso: se
  // espera a que termine para no mostrar "sin acceso" un instante.
  if (S.registering) { S.user = u; return; }
  const seq = ++authSeq;
  resetData();
  resetPanelState();
  S.user = u;
  if (!u) { route(); return; }
  root.innerHTML = BOOT;
  try {
    S.access = await S.backend.getAccess(u.uid);
  } catch {
    if (seq === authSeq) renderNoAccess(root, 'error');
    return;
  }
  if (seq === authSeq) route();
}

async function route() {
  if (!S.backend) return;
  const seq = ++routeSeq;
  hideTip();
  closeMenu();
  const h = location.hash.replace(/^#/, '') || '/';
  if (h.startsWith('/invitacion/')) {
    page = 'invite';
    await renderInvite(root, h.slice('/invitacion/'.length), async who => {
      location.replace('#/gasolineras');
      await onUser(who);
    });
    return;
  }
  if (!S.user) { page = 'login'; renderLogin(root); return; }
  if (!S.access) return;
  const m = S.access.member;
  if (!m || !m.active) { page = 'noaccess'; renderNoAccess(root); return; }
  if (m.mustChangePassword) { page = 'must'; renderMustChange(root, route); return; }
  if (!S.loaded) {
    root.innerHTML = BOOT;
    try { await loadAll(); } catch (e) {
      if (seq === routeSeq) root.innerHTML = `<div class="auth"><div class="auth-card"><div class="note err">${errMsg(e)}</div><div class="alt"><button class="btn btn-soft" onclick="location.reload()">Reintentar</button></div></div></div>`;
      return;
    }
    if (seq !== routeSeq) return;
  }
  if (h.startsWith('/gasolineras')) { page = 'stations'; await renderStations(root); return; }
  if (h.startsWith('/ajustes')) { page = 'settings'; renderSettings(root); window.scrollTo(0, 0); return; }
  if (h.startsWith('/usuarios')) { page = 'admin'; await renderAdmin(root); return; }
  if (!S.profile?.main) { location.replace('#/gasolineras'); return; }
  try { await loadPrices(); } catch (e) { root.innerHTML = `<div class="wrap"><div class="note err" style="margin-top:40px">${errMsg(e)}</div></div>`; return; }
  if (seq !== routeSeq) return;
  page = 'panel';
  renderPanel(root);
  watchSections();
  if (pendingAnchor) { const a = pendingAnchor; pendingAnchor = null; requestAnimationFrame(() => document.getElementById(a)?.scrollIntoView({ block: 'start' })); }
  else window.scrollTo(0, 0);
  if (!S.live && !S.liveBusy) liveUpdate();
}

function liveUpdate() {
  lastLive = Date.now();
  refreshLive(() => { if (page === 'panel' && document.getElementById('resumen')) { refreshPanelLive(); watchSections(); } });
}

// Al volver a la app tras un rato (p. ej. abierta como app en el móvil), precios frescos
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && page === 'panel' && !S.liveBusy && Date.now() - lastLive > 10 * 60 * 1000) liveUpdate();
});

// ---------------------------------------------------------------------------
// Navegación, menú de usuario y salir
// ---------------------------------------------------------------------------
function closeMenu() {
  const um = document.getElementById('um');
  if (um) { um.classList.remove('open'); um.querySelector('.um-btn')?.setAttribute('aria-expanded', 'false'); }
}

document.addEventListener('click', async e => {
  const goto = e.target.closest('[data-goto]');
  if (goto) {
    const id = goto.dataset.goto;
    if (page === 'panel') { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else pendingAnchor = id === 'resumen' ? null : id;
    return;
  }
  const umBtn = e.target.closest('.um-btn');
  if (umBtn) {
    const um = umBtn.parentElement, open = !um.classList.contains('open');
    um.classList.toggle('open', open);
    umBtn.setAttribute('aria-expanded', String(open));
    return;
  }
  if (e.target.closest('[data-act="logout"]')) {
    closeMenu();
    try { await S.backend.signOut(); } catch { /* nada */ }
    history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  if (!e.target.closest('.um-menu')) closeMenu();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

/** Resalta en la barra la sección que se está viendo. */
let io = null;
function watchSections() {
  io?.disconnect();
  if (!('IntersectionObserver' in window)) return;
  const links = {};
  document.querySelectorAll('.n-links a[data-goto]').forEach(a => { links[a.dataset.goto] = a; });
  io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    Object.values(links).forEach(l => l.classList.remove('here'));
    links[en.target.id]?.classList.add('here');
  }), { rootMargin: '-45% 0px -50% 0px' });
  Object.keys(links).forEach(id => { const el = document.getElementById(id); if (el) io.observe(el); });
}

// Aviso si una extensión de modo oscuro repinta la web (le quita los colores)
setTimeout(() => {
  const de = document.documentElement;
  if ((de.hasAttribute('data-darkreader-mode') || de.hasAttribute('data-darkreader-scheme') || document.querySelector('style.darkreader')) && !document.querySelector('.darkwarn')) {
    const w = document.createElement('div');
    w.className = 'darkwarn';
    w.textContent = 'La extensión Dark Reader está cambiando los colores de la web. Desactívala para este sitio (icono de la extensión → desactivar para este sitio).';
    document.body.appendChild(w);
  }
}, 1500);

// Instalable como app (en local no, para no servir versiones viejas mientras se prueba)
if ('serviceWorker' in navigator && location.protocol === 'https:' && !isLocal) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
