// Estado de la aplicación, carga de datos, modelo calculado y armazón común.
import { todayISO, addDays, daysBetween, esc, initials, stationLabel, niceName } from './util.js';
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
const byDate = (a, x) => (a.date < x.date ? -1 : a.date > x.date ? 1 : 0);

export async function loadAll() {
  const uid = S.user.uid, b = S.backend;
  const [profile, refills, meta] = await Promise.all([b.getProfile(uid), b.getRefills(uid), b.getMeta().catch(() => ({}))]);
  S.profile = profile || {};
  S.refills = refills.map(A.withLiters).sort(byDate);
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
  S.refills = (await S.backend.getRefills(S.user.uid)).map(A.withLiters).sort(byDate);
}

/** Guarda cambios del perfil y los refleja en memoria ('a/b' = ruta anidada). */
export async function saveProfile(patch) {
  await S.backend.saveProfile(S.user.uid, patch);
  for (const [k, v] of Object.entries(patch)) {
    const ks = k.split('/');
    let cur = S.profile;
    for (let i = 0; i < ks.length - 1; i++) cur = cur[ks[i]] ??= {};
    if (v === null) delete cur[ks[ks.length - 1]]; else cur[ks[ks.length - 1]] = v;
  }
}

/** Precio de ahora mismo (Ministerio) + últimos días de gasolineras nuevas. */
export async function refreshLive(onChange) {
  const sts = S.profile?.stations || {};
  if (!Object.keys(sts).length) return;
  S.liveBusy = true; onChange?.();
  try { S.live = await livePrices(sts); } catch { /* se queda el último dato guardado */ }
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
// Modelo: todo lo que muestran Hoy, Evolución y Repostajes
// ---------------------------------------------------------------------------
export function model() {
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
  const place = muns.size === 1 ? [...muns][0] : null;
  const latest = {};
  const recent = addDays(today, -2);
  for (const id of ids) {
    const last = rowsById[id][rowsById[id].length - 1];
    if (last && last.date >= recent) latest[id] = last;
  }
  const myFuel = A.getMyFuel(p, S.refills);
  const k = A.FK[myFuel];
  const ev95 = A.testCheap(rows, 'g', today), evDi = A.testCheap(rows, 'd', today);
  const tr95 = A.priceTrend(rows, 'g'), trDi = A.priceTrend(rows, 'd');
  const r95 = A.ranking(latest, 'g', main), rDi = A.ranking(latest, 'd', main);
  const verdict = A.getVerdict({ ev95, evDi, tr95, trDi, historyDays: rows.length, myFuel });
  const car = A.carConfig(p);
  const stats = A.refillStats(S.refills, r => rowsById[r.station] || rows, today);
  return {
    today, main, mainSt: sts[main], ids, sts, rowsById, rows, names, place, latest, myFuel, k,
    ev: k === 'g' ? ev95 : evDi, tr: k === 'g' ? tr95 : trDi, rank: k === 'g' ? r95 : rDi,
    verdict, car, stats, last: rows[rows.length - 1] || null,
    // Días desde el último precio conocido (si el Ministerio deja de publicar)
    age: rows.length ? daysBetween(rows[rows.length - 1].date, today) : null,
    estimate: A.fuelEstimate(S.refills, car, myFuel, today),
    vsOthers: A.savingsVsOthers(S.refills, rowsById, main),
    spend: A.spendSummary(S.refills, today),
  };
}

// ---------------------------------------------------------------------------
// Armazón: cabecera + pestañas (abajo en el móvil, arriba en el ordenador)
// ---------------------------------------------------------------------------
const TABS = [
  ['hoy', '#/', 'hoy', 'Hoy'],
  ['evolucion', '#/evolucion', 'grafico', 'Evolución'],
  ['repostajes', '#/repostajes', 'surtidor', 'Repostajes'],
  ['gasolineras', '#/gasolineras', 'pin', 'Gasolineras'],
];

export function shell(page, content) {
  const m = S.access?.member || {};
  const name = S.profile?.name || m.name || '';
  // Dos copias: dentro de la cabecera (ordenador) y suelta abajo (móvil). La
  // de abajo no puede ir dentro de la cabecera: su desenfoque la "atraparía".
  const tab = ([id, href, ic, label], withText) =>
    `<a class="tab${id === page ? ' on' : ''}" href="${href}" aria-label="${label}"${id === page ? ' aria-current="page"' : ''}>${icon(ic, withText ? 20 : 24)}${withText ? `<span>${label}</span>` : ''}</a>`;
  // En el móvil, barra flotante solo con iconos y el + (anotar) en medio
  const plus = `<button type="button" class="tab-plus" data-act="new-refill" aria-label="Anotar repostaje">${icon('mas', 26)}</button>`;
  const mob = [...TABS.slice(0, 2).map(t => tab(t)), plus, ...TABS.slice(2).map(t => tab(t))].join('');
  const has = !!S.profile?.main;
  document.body.classList.toggle('has-tabs', has);
  return `<header class="top"><div class="top-in">
    <a class="brand" href="#/">${LOGO}<span>${esc(APP_NAME)}</span></a>
    ${has ? `<nav class="tabs desk" aria-label="Secciones">${TABS.map(t => tab(t, true)).join('')}</nav>` : ''}
    <div class="end">
      <span class="live${S.liveBusy ? ' on' : ''}" id="liveDot" title="Actualizando precios" aria-hidden="true"></span>
      ${has ? `<button type="button" class="btn primary sm desk-only" data-act="new-refill">${icon('mas', 18)}Anotar</button>` : ''}
      <div class="um" id="um">
        <button type="button" class="avatar" aria-haspopup="true" aria-expanded="false" aria-label="Tu cuenta">${esc(initials(name, S.user?.email))}</button>
        <div class="menu" role="menu">
          <div class="menu-head"><b>${esc(name || 'Tu cuenta')}</b><span>${esc(S.user?.email || '')}</span></div>
          <a href="#/ajustes" role="menuitem">${icon('ajustes', 18)}Ajustes</a>
          ${S.access?.isAdmin ? `<a href="#/usuarios" role="menuitem">${icon('usuarios', 18)}Usuarios</a>` : ''}
          <button type="button" data-act="logout" role="menuitem">${icon('salir', 18)}Cerrar sesión</button>
        </div>
      </div>
    </div>
  </div></header>${content}${has ? `<nav class="tabs mob" aria-label="Secciones">${mob}</nav>` : ''}`;
}

/** Mensajes de error comprensibles. */
export function errMsg(e) {
  const c = String(e?.code || e?.message || '');
  const map = {
    'auth/invalid-credential': 'Email o contraseña incorrectos.',
    'auth/wrong-password': 'Email o contraseña incorrectos.',
    'auth/user-not-found': 'Email o contraseña incorrectos.',
    'auth/invalid-login-credentials': 'Email o contraseña incorrectos.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
    'auth/network-request-failed': 'Sin conexión. Revisa tu internet.',
    'auth/invalid-email': 'Ese email no es válido.',
    'auth/missing-email': 'Escribe tu email.',
    'auth/user-disabled': 'Esta cuenta está desactivada.',
    'auth/weak-password': 'La contraseña necesita al menos 6 caracteres.',
    'auth/password-does-not-meet-requirements': 'La contraseña necesita al menos 6 caracteres.',
    'auth/email-already-in-use': 'Ya existe una cuenta con ese email.',
    'auth/requires-recent-login': 'Escribe tu contraseña actual.',
    'auth/missing-password': 'Escribe la contraseña.',
    'invite/invalid': 'La invitación ya no es válida. Pide una nueva.',
  };
  for (const [k, v] of Object.entries(map)) if (c.includes(k)) return v;
  if (/permission[_ ]denied/i.test(c)) return 'No tienes permiso para hacer esto.';
  if (/network|fetch|offline/i.test(c)) return 'Sin conexión. Revisa tu internet.';
  return 'Algo ha fallado. Inténtalo de nuevo.';
}

export { niceName };
