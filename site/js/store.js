// Estado de la aplicación, carga de datos y cálculo del panel.
import { todayISO, addDays, esc, initials, stationLabel, niceName } from './util.js';
import { icon, LOGO } from './icons.js';
import { APP_NAME } from './config.js';
import { livePrices, recentHistory, dropHistoryCache } from './ministry.js';
import * as A from './analytics.js';

export const S = {
  backend: null,
  user: null,       // { uid, email }
  access: null,     // { member, isAdmin }
  profile: null,
  refills: [],
  prices: {},       // id -> { fecha: {g,d} }   (histórico guardado)
  stMeta: {},       // id -> { histFrom } | null
  meta: {},
  live: null,       // { fecha, prices: {id:{g,d}} }  (precio de ahora mismo)
  liveBusy: false,
  localHist: {},    // id -> { fecha: {g,d} }  (mientras se prepara su histórico)
  loaded: false,
};

export function resetData() {
  Object.assign(S, { access: null, profile: null, refills: [], prices: {}, stMeta: {}, meta: {}, live: null, localHist: {}, loaded: false });
}

export const stationIds = () => Object.keys(S.profile?.stations || {});

export async function loadAll() {
  const uid = S.user.uid, b = S.backend;
  const [profile, refills, meta] = await Promise.all([b.getProfile(uid), b.getRefills(uid), b.getMeta().catch(() => ({}))]);
  S.profile = profile || {};
  S.refills = refills.map(A.withLiters).sort((a, x) => (a.date < x.date ? -1 : a.date > x.date ? 1 : 0));
  S.meta = meta;
  await loadPrices();
  S.loaded = true;
}

export async function loadPrices() {
  const ids = stationIds();
  const missing = ids.filter(id => !(id in S.prices));
  if (!missing.length) return;
  const [prices, metas] = await Promise.all([S.backend.getPrices(missing), S.backend.getStationsMeta(missing)]);
  Object.assign(S.prices, prices);
  Object.assign(S.stMeta, metas);
  for (const id of missing) if (metas[id]?.histFrom) dropHistoryCache(id);
}

export async function reloadRefills() {
  S.refills = (await S.backend.getRefills(S.user.uid)).map(A.withLiters).sort((a, x) => (a.date < x.date ? -1 : 1));
}

/** Precio de ahora mismo (Ministerio) + últimos días de gasolineras nuevas. */
export async function refreshLive(onChange) {
  const sts = S.profile?.stations || {};
  if (!Object.keys(sts).length) return;
  S.liveBusy = true; onChange?.();
  try {
    S.live = await livePrices(sts);
  } catch { /* sin conexión con el Ministerio: se queda el último dato guardado */ }
  // Gasolineras recién añadidas: el proceso automático aún no ha preparado su
  // histórico; mientras tanto se traen sus últimos 31 días desde aquí.
  const today = todayISO();
  const pending = Object.keys(sts).filter(id => !S.stMeta[id]?.histFrom && Object.keys(S.prices[id] || {}).length < 20);
  const byMun = {};
  for (const id of pending) if (sts[id].idm) (byMun[sts[id].idm] ||= []).push(id);
  await Promise.all(Object.entries(byMun).map(async ([idm, ids]) => {
    try { Object.assign(S.localHist, await recentHistory(idm, ids, today, 31)); } catch { /* reintento en la próxima visita */ }
  }));
  S.liveBusy = false; onChange?.();
}

// ---------------------------------------------------------------------------
// Modelo del panel: todo lo que se pinta, calculado de una vez
// ---------------------------------------------------------------------------
export function panelModel() {
  const today = todayISO();
  const p = S.profile || {};
  const sts = p.stations || {};
  const ids = Object.keys(sts);
  const main = p.main && sts[p.main] ? p.main : ids[0];
  const rowsById = {};
  for (const id of ids) {
    let rows = A.rowsFromSeries({ ...(S.localHist[id] || {}), ...(S.prices[id] || {}) });
    const lv = S.live?.prices?.[id];
    if (lv) rows = A.withToday(rows, today, lv);
    rowsById[id] = rows;
  }
  const rows = rowsById[main] || [];
  const names = Object.fromEntries(ids.map(id => [id, stationLabel(sts[id], sts)]));
  const muns = new Set(ids.map(id => sts[id].mun).filter(Boolean));
  const placeTxt = muns.size === 1 ? `de ${[...muns][0]}` : 'de las que sigues';
  const placeShort = muns.size === 1 ? [...muns][0] : 'tus gasolineras';

  // Último precio de cada gasolinera (si es reciente) para el ranking
  const latest = {};
  const recent = addDays(today, -2);
  for (const id of ids) {
    const last = rowsById[id][rowsById[id].length - 1];
    if (last && last.date >= recent) latest[id] = last;
  }
  const r95 = A.ranking(latest, 'g', main), rDi = A.ranking(latest, 'd', main);
  const ev95 = A.testCheap(rows, 'g', today), evDi = A.testCheap(rows, 'd', today);
  const tr95 = A.priceTrend(rows, 'g'), trDi = A.priceTrend(rows, 'd');
  const myFuel = A.getMyFuel(p, S.refills);
  const verdict = A.getVerdict({
    ev95, evDi, tr95, trDi, pos95: r95.pos, posDi: rDi.pos, numStations: Math.max(r95.n, rDi.n),
    historyDays: rows.length, myFuel, placeTxt,
  });
  const car = A.carConfig(p);
  const rowsFor = r => rowsById[r.station] || rows;
  const stats = A.refillStats(S.refills, rowsFor, today);
  const last = rows[rows.length - 1] || null;
  return {
    today, main, mainSt: sts[main], ids, sts, rowsById, rows, names, placeTxt, placeShort,
    latest, r95, rDi, ev95, evDi, tr95, trDi, myFuel, verdict, car, stats, last,
    estimate: A.fuelEstimate(S.refills, car, myFuel, today),
    vsOthers: A.savingsVsOthers(S.refills, rowsById, main),
    spend: A.spendSummary(S.refills, today),
    histPending: ids.some(id => !S.stMeta[id]?.histFrom),
  };
}

// ---------------------------------------------------------------------------
// Barra de navegación
// ---------------------------------------------------------------------------
export function navHtml(page) {
  const m = S.access?.member || {};
  const name = S.profile?.name || m.name || '';
  const onPanel = page === 'panel';
  const links = onPanel
    ? `<span class="sync${S.liveBusy ? ' on' : ''}" id="syncBadge" role="status" aria-live="polite"><span class="dot"></span><span class="t">Actualizando precios…</span></span>
       <a href="#/" data-goto="precios">Precios</a><a href="#/" data-goto="historico">Evolución</a><a href="#/" data-goto="comparativa">Comparativa</a>
       <a class="n-cta" href="#/" data-goto="repostajes">Anotar repostaje</a>`
    : `<a href="#/">${icon('panel', 15)}Mi panel</a>`;
  return `<nav class="topnav"><div class="nav-in">
    <a class="n-logo" href="#/" data-goto="resumen">${LOGO}<span class="n-name">${esc(APP_NAME)}</span></a>
    <div class="n-links">${links}</div>
    <div class="um" id="um">
      <button type="button" class="um-btn" aria-haspopup="true" aria-expanded="false" aria-label="Menú de usuario">${esc(initials(name, S.user?.email))}</button>
      <div class="um-menu" role="menu">
        <div class="um-head"><b>${esc(name || 'Tu cuenta')}</b><span>${esc(S.user?.email || '')}</span></div>
        <a href="#/" role="menuitem">${icon('panel', 16)}Mi panel</a>
        <a href="#/gasolineras" role="menuitem">${icon('pin', 16)}Mis gasolineras</a>
        <a href="#/ajustes" role="menuitem">${icon('ajustes', 16)}Ajustes</a>
        ${S.access?.isAdmin ? `<a href="#/usuarios" role="menuitem">${icon('usuarios', 16)}Usuarios</a>` : ''}
        <button type="button" class="danger" data-act="logout" role="menuitem">${icon('salir', 16)}Cerrar sesión</button>
      </div>
    </div>
  </div></nav>`;
}

/** Mensajes de error comprensibles. */
export function errMsg(e) {
  const c = String(e?.code || e?.message || '');
  const map = {
    'auth/invalid-credential': 'Email o contraseña incorrectos.',
    'auth/wrong-password': 'Email o contraseña incorrectos.',
    'auth/user-not-found': 'Email o contraseña incorrectos.',
    'auth/invalid-login-credentials': 'Email o contraseña incorrectos.',
    'auth/too-many-requests': 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.',
    'auth/network-request-failed': 'Sin conexión. Revisa tu internet.',
    'auth/invalid-email': 'Ese email no es válido.',
    'auth/missing-email': 'Escribe tu email.',
    'auth/user-disabled': 'Esta cuenta está desactivada.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/password-does-not-meet-requirements': 'La contraseña no cumple los requisitos (mínimo 6 caracteres).',
    'auth/email-already-in-use': 'Ya existe una cuenta con ese email.',
    'auth/requires-recent-login': 'Por seguridad, escribe tu contraseña actual.',
    'auth/missing-password': 'Escribe la contraseña.',
    'invite/invalid': 'La invitación ya no es válida (se ha usado, ha caducado o se anuló). Pide una nueva.',
  };
  for (const [k, v] of Object.entries(map)) if (c.includes(k)) return v;
  if (/permission[_ ]denied/i.test(c)) return 'No tienes permiso para hacer esto.';
  if (/network|fetch|offline/i.test(c)) return 'Sin conexión. Revisa tu internet.';
  return 'Algo ha fallado: ' + esc(e?.message || c || 'error desconocido');
}

export { niceName };
