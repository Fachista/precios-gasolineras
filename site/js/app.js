// Arranque, sesión y navegación (#/, #/evolucion, #/repostajes, #/gasolineras,
// #/ajustes, #/usuarios, #/invitacion/<código>).
import { FIREBASE } from './config.js';
import { S, resetData, loadAll, loadPrices, refreshLive, errMsg } from './store.js';
import { LOGO } from './icons.js';
import { esc, applyTheme } from './util.js';
import { hideTip, initTooltips } from './charts.js';
import { renderHome, resetHome } from './views/home.js';
import { renderTrends } from './views/trends.js';
import { renderRefills, openRefillSheet } from './views/refills.js';
import { renderStations } from './views/stations.js';
import { renderSettings } from './views/settings.js';
import { renderAdmin } from './views/admin.js';
import { renderLogin, renderMustChange, renderNoAccess, renderNotConfigured, authShell } from './views/auth.js';
import { renderInvite } from './views/invite.js';

const root = document.getElementById('app');
const BOOT = `<div class="boot">${LOGO}</div>`;
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
let page = '';
let routeSeq = 0, authSeq = 0;
let lastLive = 0;

applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { applyTheme(); if (S.loaded) route(); });

async function boot() {
  try {
    const wantDemo = isLocal && (new URLSearchParams(location.search).has('demo') || !FIREBASE.apiKey);
    if (FIREBASE.apiKey && !wantDemo) S.backend = await (await import('./backend-firebase.js')).createFirebaseBackend();
    else if (wantDemo) S.backend = await (await import('./backend-demo.js')).createDemoBackend();
    else { renderNotConfigured(root); return; }
  } catch {
    root.innerHTML = authShell('<p class="note err">No se pudo abrir la web. Revisa tu conexión y recarga.</p>');
    return;
  }
  initTooltips();
  S.backend.onAuth(onUser);
  addEventListener('hashchange', route);
}

async function onUser(u) {
  // Durante el alta por invitación la sesión cambia a mitad del proceso
  if (S.registering) { S.user = u; return; }
  const seq = ++authSeq;
  resetData();
  resetHome();
  S.user = u;
  if (!u) { route(); return; }
  root.innerHTML = BOOT;
  try { S.access = await S.backend.getAccess(u.uid); }
  catch { if (seq === authSeq) renderNoAccess(root, 'error'); return; }
  if (seq === authSeq) route();
}

async function route() {
  if (!S.backend) return;
  const seq = ++routeSeq;
  hideTip();
  closeMenu();
  document.querySelectorAll('.sheet-bg').forEach(s => s.remove());
  document.documentElement.style.overflow = '';
  const h = location.hash.replace(/^#/, '') || '/';
  if (h.startsWith('/invitacion/')) {
    page = 'invite';
    await renderInvite(root, h.slice('/invitacion/'.length), async who => { location.replace('#/gasolineras'); await onUser(who); });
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
      if (seq === routeSeq) root.innerHTML = authShell(`<p class="note err">${errMsg(e)}</p><div class="alt"><button class="btn secondary" onclick="location.reload()">Reintentar</button></div>`);
      return;
    }
    if (seq !== routeSeq) return;
  }
  window.scrollTo(0, 0);
  if (h.startsWith('/gasolineras')) { page = 'gasolineras'; await renderStations(root); return; }
  if (h.startsWith('/ajustes')) { page = 'ajustes'; renderSettings(root); return; }
  if (h.startsWith('/usuarios')) { page = 'usuarios'; await renderAdmin(root); return; }
  if (!S.profile?.main) { location.replace('#/gasolineras'); return; }
  try { await loadPrices(); } catch (e) { root.innerHTML = authShell(`<p class="note err">${errMsg(e)}</p>`); return; }
  if (seq !== routeSeq) return;
  if (h.startsWith('/evolucion')) { page = 'evolucion'; renderTrends(root); }
  else if (h.startsWith('/repostajes')) { page = 'repostajes'; renderRefills(root); }
  else { page = 'hoy'; renderHome(root); }
  if (!S.live && !S.liveBusy) liveUpdate();
}

/** Precio de ahora mismo: al llegar, se repinta Hoy/Evolución sin molestar. */
function liveUpdate() {
  lastLive = Date.now();
  refreshLive(() => {
    document.getElementById('liveDot')?.classList.toggle('on', S.liveBusy);
    if (S.liveBusy || document.querySelector('.sheet-bg')) return;
    const y = window.scrollY;
    if (page === 'hoy') renderHome(root);
    else if (page === 'evolucion') renderTrends(root);
    else return;
    window.scrollTo(0, y);
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (page === 'hoy' || page === 'evolucion') && !S.liveBusy && Date.now() - lastLive > 10 * 60 * 1000) liveUpdate();
});

// ---------------------------------------------------------------------------
// Menú de cuenta y salir
// ---------------------------------------------------------------------------
function closeMenu() {
  const um = document.getElementById('um');
  if (um) { um.classList.remove('open'); um.querySelector('.avatar')?.setAttribute('aria-expanded', 'false'); }
}

document.addEventListener('click', async e => {
  // El + de la barra (o «Anotar» en el ordenador): desde cualquier pantalla
  if (e.target.closest('[data-act="new-refill"]')) {
    openRefillSheet(null, () => {
      if (page === 'repostajes') renderRefills(root);
      else if (page === 'hoy') renderHome(root);
      else if (page === 'evolucion') renderTrends(root);
    });
    return;
  }
  const av = e.target.closest('.avatar');
  if (av) {
    const um = av.parentElement, open = !um.classList.contains('open');
    um.classList.toggle('open', open);
    av.setAttribute('aria-expanded', String(open));
    return;
  }
  if (e.target.closest('[data-act="logout"]')) {
    closeMenu();
    try { await S.backend.signOut(); } catch { /* nada */ }
    history.replaceState(null, '', location.pathname + location.search);
    return;
  }
  if (!e.target.closest('.menu')) closeMenu();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeMenu();
  // Filas tocables: también con el teclado
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][tabindex]')) { e.preventDefault(); e.target.click(); }
});

// Aviso si una extensión de modo oscuro repinta la web (le quita los colores)
setTimeout(() => {
  const de = document.documentElement;
  if ((de.hasAttribute('data-darkreader-mode') || de.hasAttribute('data-darkreader-scheme') || document.querySelector('style.darkreader')) && !document.querySelector('.darkwarn')) {
    const w = document.createElement('div');
    w.className = 'darkwarn';
    w.textContent = 'Dark Reader está cambiando los colores. Desactívalo para esta web: la web ya tiene modo oscuro.';
    document.body.appendChild(w);
  }
}, 1500);

// Instalable como app (en local no, para no servir versiones viejas mientras se prueba)
if ('serviceWorker' in navigator && location.protocol === 'https:' && !isLocal) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
export { esc };
