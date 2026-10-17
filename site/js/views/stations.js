// Gasolineras: las que sigues + buscador (lista o mapa) para añadir más.
import { S, shell, saveProfile, errMsg } from '../store.js';
import { esc, fmt, niceName, titleCase, toast, confirmDialog, openSheet, debounce, $, loadScript, loadCss } from '../util.js';
import { icon } from '../icons.js';
import { loadCatalog, search, nearby, toProfileStation } from '../catalog.js';
import { MAX_STATIONS } from '../config.js';

const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
const LEAFLET_JS_SRI = 'sha384-NElt3Op+9NBMCYaef5HxeJmU4Xeard/Lku8ek6hoPTvYkQPh3zLIrJP7KiRocsxO';
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
const LEAFLET_CSS_SRI = 'sha384-c6Rcwz4e4CITMbu/NBmnNS8yN2sC3cUElMEMfP3vqqKFp7GOYaaBBCqmaWBjmkjb';

let cat = null;
let lastQuery = '';
let lastResults = null;   // { items, total, label }
let suggestion = null;    // { mun, ids }
let here = null;          // [lat, lon] de 'Cerca de mí'
let map = null, layer = null, mapView = null, keepView = false;
let busy = false;

const getView = () => { try { return localStorage.getItem('pg-vista') === 'mapa' ? 'mapa' : 'lista'; } catch { return 'lista'; } };
const setViewPref = v => { try { localStorage.setItem('pg-vista', v); } catch { /* nada */ } };
const fuelKey = () => (S.profile?.fuel === 'Diesel' ? 'd' : 'g');
const where = st => [titleCase(String(st.dir || '').split(',')[0]), st.mun].filter(Boolean).join(' · ');

export async function renderStations(root) {
  document.title = 'Gasolineras · Precios Gasolineras';
  root.innerHTML = shell('gasolineras', `<main class="page" id="stPage"><div class="page-head"><h1>Gasolineras</h1></div><div class="skel" style="height:200px"></div></main>`);
  try { cat = await loadCatalog(); } catch {
    $('#stPage').innerHTML = '<div class="page-head"><h1>Gasolineras</h1></div><div class="note err">No se pudo cargar el listado. Recarga la página.</div>';
    return;
  }
  // Un único oyente: draw() repinta dentro de <main>, que se conserva
  $('#stPage').addEventListener('click', onClick);
  draw();
}

function draw() {
  const p = S.profile || {};
  const ids = Object.keys(p.stations || {});
  const onboarding = !p.main;
  const fuel = p.fuel === 'Diesel' ? 'Diesel' : 'Gas95';
  const name = (p.name || S.access?.member?.name || '').split(' ')[0];
  const mine = [p.main, ...ids.filter(i => i !== p.main)].filter(Boolean).map(id => {
    const st = cat.byId.get(id) || { id, rot: p.stations[id].name, dir: p.stations[id].addr, mun: p.stations[id].mun };
    return followedRow(st, id === p.main);
  }).join('');
  const view = getView();
  $('#stPage').innerHTML = `
    <div class="page-head" style="${onboarding ? 'display:block' : ''}"><h1>${onboarding ? `${name ? `Hola, ${esc(name)}` : 'Bienvenido'}` : 'Gasolineras'}</h1>
      ${onboarding ? '<p class="muted" style="margin-top:6px">Busca la gasolinera donde sueles repostar.</p>' : ''}</div>
    ${onboarding ? `<div class="card" style="margin-bottom:16px"><div class="field" style="margin-bottom:10px">Tu coche usa</div>
      <div class="seg full" role="group" aria-label="Carburante">${['Gas95', 'Diesel'].map(f => `<button type="button" class="${f === fuel ? 'on' : ''}" data-fuel="${f}" aria-pressed="${f === fuel}">${f === 'Gas95' ? 'Gasolina 95' : 'Diésel'}</button>`).join('')}</div></div>` : ''}
    ${ids.length ? `<div class="card" style="padding-top:0;padding-bottom:0"><div class="rows">${mine}</div></div>
      <p class="xs faint" style="margin:8px 2px 0">${ids.length} de ${MAX_STATIONS}. Toca una para cambiarla.</p>` : ''}
    ${suggestionHtml()}
    <section class="section"${onboarding ? ' style="margin-top:0"' : ''}>${ids.length ? '<h2>Añadir</h2>' : ''}
      <div class="search">
        <div class="box">${icon('lupa', 18)}<input class="input" id="stQ" type="search" placeholder="Pueblo, marca o código postal" autocomplete="off" value="${esc(lastQuery)}" aria-label="Buscar gasolinera"></div>
        <button type="button" class="btn secondary" data-act="near" aria-label="Cerca de mí" title="Cerca de mí" style="padding:0 13px">${icon('ubicacion', 20)}</button>
      </div>
      <div class="seg full" style="margin-top:10px" role="tablist" aria-label="Ver como">
        <button type="button" role="tab" data-view="lista" class="${view === 'lista' ? 'on' : ''}" aria-selected="${view === 'lista'}">Lista</button>
        <button type="button" role="tab" data-view="mapa" class="${view === 'mapa' ? 'on' : ''}" aria-selected="${view === 'mapa'}">Mapa</button>
      </div>
      <div id="stResults"${view === 'mapa' ? ' hidden' : ''}>${resultsHtml()}</div>
      <div id="stMapWrap"${view === 'mapa' ? '' : ' hidden'}><div id="stMap" class="st-map"></div><div class="map-hint" id="mapHint"></div></div>
    </section>`;
  const q = $('#stQ');
  q.addEventListener('input', () => doSearch(q.value));
  if (view === 'mapa') initMap(); else if (map) { map.remove(); map = null; }
}

function followedRow(st, isMain) {
  const fk = fuelKey(), p = st[fk];
  return `<div class="row tap" data-st="${st.id}" role="button" tabindex="0">
    <div class="main"><div class="name"><span>${esc(niceName(st.rot))}</span>${isMain ? '<span class="tag accent">Principal</span>' : ''}</div><div class="sub">${esc(where(st))}</div></div>
    <div class="end"><span class="price">${p != null ? fmt(p) : '—'}</span></div></div>`;
}

function resultRow(st, cheapest) {
  const p = S.profile || {}, fk = fuelKey();
  const followed = !!p.stations?.[st.id];
  const pr = st[fk];
  const dist = st.km != null ? ` · ${fmt(st.km, 1)} km` : '';
  return `<div class="row">
    <div class="main"><div class="name"><span>${esc(niceName(st.rot))}</span></div><div class="sub">${esc(where(st))}${dist}</div></div>
    <div class="end"><span class="price${cheapest ? ' cheapest' : ''}">${pr != null ? fmt(pr) : '—'}</span></div>
    ${followed ? `<span class="icon-btn" title="Ya la sigues" style="color:var(--good)">${icon('check', 20)}</span>`
      : `<button type="button" class="icon-btn" data-add="${st.id}" aria-label="Añadir ${esc(niceName(st.rot))}" style="color:var(--accent)">${icon('mas', 22)}</button>`}
  </div>`;
}

function resultsHtml() {
  if (!lastResults) return '';
  const { items, total, label } = lastResults;
  if (!items.length) return `<p class="note" style="margin-top:12px">Nada para «${esc(label)}». Prueba con el pueblo o el código postal.</p>`;
  const fk = fuelKey();
  const min = Math.min(...items.map(s => s[fk] ?? 99));
  return `<div class="card" style="padding-top:0;padding-bottom:0;margin-top:12px"><div class="rows">${items.map(s => resultRow(s, s[fk] === min)).join('')}</div></div>
    ${total > items.length ? `<p class="xs faint" style="margin:8px 2px 0">${items.length} de ${total}. Afina la búsqueda para ver más.</p>` : ''}`;
}

function suggestionHtml() {
  if (!suggestion) return '';
  const left = suggestion.ids.filter(id => !S.profile?.stations?.[id]);
  if (!left.length) { suggestion = null; return ''; }
  return `<div class="card" style="margin-top:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
    <p style="flex:1;min-width:200px">¿Comparar con las otras ${left.length} de ${esc(suggestion.mun)}?</p>
    <button type="button" class="btn ghost sm" data-act="no-sugg">No</button>
    <button type="button" class="btn primary sm" data-act="add-all">Añadir</button></div>`;
}

const doSearch = debounce(q => {
  lastQuery = q;
  here = null;
  const r = search(cat, q, fuelKey());
  lastResults = q.trim().length >= 2 ? { ...r, label: q } : null;
  $('#stResults').innerHTML = resultsHtml();
  if (map) markers(!!lastResults);
}, 200);

async function onClick(e) {
  const t = e.target.closest('button, [data-st]');
  if (!t || busy) return;
  busy = true;
  try { await handle(t); } finally { busy = false; }
}

async function handle(t) {
  const d = t.dataset;
  if (d.fuel) { await save({ fuel: d.fuel }); draw(); return; }
  if (d.add) return add([d.add], true);
  if (d.st) return stationMenu(d.st);
  if (d.act === 'near') return near(t);
  if (d.act === 'add-all' && suggestion) { const ids = suggestion.ids.filter(id => !S.profile?.stations?.[id]); suggestion = null; return add(ids, false); }
  if (d.act === 'no-sugg') { suggestion = null; draw(); return; }
  if (d.view) {
    setViewPref(d.view);
    t.parentElement.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-selected', String(b === t)); });
    const isMap = d.view === 'mapa';
    $('#stResults').hidden = isMap;
    $('#stMapWrap').hidden = !isMap;
    if (isMap) initMap(); else if (map) { map.remove(); map = null; }
  }
}

function stationMenu(id) {
  const p = S.profile, st = cat.byId.get(id) || { rot: p.stations[id]?.name, dir: p.stations[id]?.addr, mun: p.stations[id]?.mun };
  const isMain = p.main === id;
  const s = openSheet(`<div class="sheet-head"><div><h2>${esc(niceName(st.rot))}</h2><p class="small muted">${esc(where(st))}</p></div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x', 20)}</button></div>
    <div class="stack">
      ${isMain ? '<p class="note">Es tu gasolinera principal: decide el veredicto y los avisos.</p>' : `<button type="button" class="btn secondary block" data-do="main">${icon('estrella', 18)}Hacer principal</button>`}
      <button type="button" class="btn danger block" data-do="rm">Quitar</button>
    </div>`, { label: niceName(st.rot) });
  s.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    s.close();
    if (b.dataset.do === 'main') await setMain(id); else await remove(id);
  });
}

async function save(patch, okMsg) {
  try {
    await saveProfile(patch);
    if (okMsg) toast(okMsg);
    S.live = null;   // al volver a Hoy se pide otra vez el precio en vivo
    return true;
  } catch (e) { toast(errMsg(e), 'err'); return false; }
}

async function add(ids, suggest) {
  const p = S.profile;
  const have = Object.keys(p.stations || {}).length;
  if (have + ids.length > MAX_STATIONS) return toast(`Máximo ${MAX_STATIONS} gasolineras. Quita alguna antes.`, 'err');
  const patch = {};
  for (const id of ids) { const st = cat.byId.get(id); if (st) patch[`stations/${id}`] = toProfileStation(st); }
  const first = !p.main;
  if (first) patch.main = ids[0];
  if (!p.created) patch.created = Date.now();
  if (first && !p.alerts) {
    const email = S.access?.member?.email || S.user?.email || '';
    if (email) patch.alerts = { enabled: true, email };   // avisos activados de serie
  }
  if (!p.name && S.access?.member?.name) patch.name = S.access.member.name;
  const st0 = cat.byId.get(ids[0]);
  const ok = await save(patch, ids.length > 1 ? `${ids.length} gasolineras añadidas` : `${niceName(st0?.rot)} añadida`);
  if (!ok) return;
  if (first && suggest && st0) {
    const same = cat.list.filter(s => s.idm === st0.idm && s.id !== st0.id);
    if (same.length && same.length <= 10) suggestion = { mun: st0.mun, ids: same.map(s => s.id) };
  }
  if (first) {
    // Ya hay gasolinera principal: se repinta todo para que aparezcan las pestañas
    await renderStations(document.getElementById('app'));
    toast(`Listo. Mira el precio en «Hoy»`);
  } else draw();
}

async function remove(id) {
  const p = S.profile, isMain = p.main === id;
  const others = Object.keys(p.stations || {}).filter(x => x !== id);
  const st = cat.byId.get(id) || { rot: p.stations[id]?.name };
  if (isMain && !(await confirmDialog({ title: '¿Quitar tu gasolinera principal?', text: others.length ? 'Otra de las que sigues pasará a ser la principal.' : '', ok: 'Quitar', danger: true }))) return;
  const patch = { [`stations/${id}`]: null };
  if (isMain) patch.main = others[0] || null;
  if (await save(patch, `${niceName(st.rot)} quitada`)) { delete S.prices[id]; draw(); }
}

async function setMain(id) {
  const st = cat.byId.get(id) || { rot: S.profile.stations[id]?.name };
  if (await save({ main: id }, `${niceName(st.rot)} es ahora tu principal`)) draw();
}

function near(btn) {
  if (!navigator.geolocation) return toast('Tu navegador no permite usar la ubicación.', 'err');
  btn.disabled = true;
  navigator.geolocation.getCurrentPosition(pos => {
    btn.disabled = false;
    const { latitude: la, longitude: lo } = pos.coords;
    let items = nearby(cat, la, lo, 6);
    if (items.length < 6) items = nearby(cat, la, lo, 20);
    lastQuery = ''; $('#stQ').value = '';
    here = [la, lo];
    lastResults = { items, total: items.length, label: 'tu ubicación' };
    $('#stResults').innerHTML = resultsHtml();
    if (map) markers(true);
  }, err => {
    btn.disabled = false;
    toast(err.code === 1 ? 'Sin permiso de ubicación. Busca por pueblo o código postal.' : 'No se pudo obtener tu ubicación.', 'err');
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}

// ---------------------------------------------------------------------------
// Mapa (Leaflet + OpenStreetMap; en modo oscuro se oscurece con CSS)
// ---------------------------------------------------------------------------
async function initMap() {
  const el = $('#stMap');
  if (!el) return;
  if (map) { map.remove(); map = null; }
  el.innerHTML = '<div class="map-msg">Cargando mapa…</div>';
  try { await Promise.all([loadCss(LEAFLET_CSS, LEAFLET_CSS_SRI), loadScript(LEAFLET_JS, LEAFLET_JS_SRI)]); }
  catch { el.innerHTML = '<div class="map-msg">No se pudo cargar el mapa.</div>'; return; }
  if (!document.body.contains(el)) return;
  el.innerHTML = '';
  const L = window.L;
  map = L.map(el, { scrollWheelZoom: false, preferCanvas: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on('click', () => map.scrollWheelZoom.enable());
  el.addEventListener('mouseleave', () => map?.scrollWheelZoom.disable());
  map.on('moveend', () => { mapView = { c: map.getCenter(), z: map.getZoom() }; if (!lastResults) markers(false); });
  el.addEventListener('click', e => {
    const t = e.target.closest('button[data-add],button[data-pm]');
    if (!t) return;
    e.stopPropagation();
    keepView = true;
    map.closePopup();
    if (t.dataset.add) onClick({ target: t }); else stationMenu(t.dataset.pm);
  });
  if (keepView && mapView) { keepView = false; map.setView(mapView.c, mapView.z, { animate: false }); markers(false); return; }
  if (lastResults?.items.length) { markers(true); return; }
  const mine = Object.keys(S.profile?.stations || {}).map(id => cat.byId.get(id)).filter(s => s?.lat != null);
  if (mapView) map.setView(mapView.c, mapView.z, { animate: false });
  else if (mine.length) map.fitBounds(L.latLngBounds(mine.map(s => [s.lat, s.lon])), { padding: [40, 40], maxZoom: 13, animate: false });
  else map.setView([40.2, -3.7], 6, { animate: false });
  markers(false);
}

function markers(fit) {
  if (!map) return;
  const L = window.L, p = S.profile || {}, fk = fuelKey();
  layer.clearLayers();
  let items = [], msg = '';
  if (lastResults) items = lastResults.items;
  else if (map.getZoom() < 11) msg = 'Acerca el mapa o busca un pueblo.';
  else {
    const b = map.getBounds();
    items = cat.list.filter(s => s.lat != null && b.contains([s.lat, s.lon]));
    if (items.length > 400) { msg = 'Acerca más el mapa para verlas todas.'; items = items.slice(0, 400); }
  }
  const all = new Map(items.map(s => [s.id, s]));
  for (const id of Object.keys(p.stations || {})) { const s = cat.byId.get(id); if (s && !all.has(id)) all.set(id, s); }
  // Color según dónde cae el precio entre la más barata y la más cara visibles
  const ps = [...all.values()].map(s => s[fk]).filter(v => v != null);
  const lo = Math.min(...ps), span = Math.max(...ps) - lo;
  const cs = getComputedStyle(document.documentElement);
  const C = { good: cs.getPropertyValue('--good').trim(), warn: cs.getPropertyValue('--warn').trim(), bad: cs.getPropertyValue('--bad').trim(), none: cs.getPropertyValue('--text-3').trim(), ring: cs.getPropertyValue('--surface').trim(), accent: cs.getPropertyValue('--accent').trim() };
  const colorOf = v => { if (v == null) return C.none; const t = span < 0.02 ? 0 : (v - lo) / span; return t <= 1 / 3 ? C.good : t <= 2 / 3 ? C.warn : C.bad; };
  for (const s of all.values()) {
    if (s.lat == null) continue;
    const isMain = p.main === s.id, followed = !!p.stations?.[s.id];
    L.circleMarker([s.lat, s.lon], { radius: isMain ? 11 : followed ? 9 : 7, color: isMain || followed ? C.accent : C.ring, weight: isMain || followed ? 3 : 2, fillColor: colorOf(s[fk]), fillOpacity: 1 })
      .bindPopup(() => popupHtml(s), { maxWidth: 260, minWidth: 210 }).addTo(layer);
  }
  if (here) L.circleMarker(here, { radius: 7, color: '#fff', weight: 3, fillColor: C.accent, fillOpacity: 1 }).bindTooltip('Estás aquí').addTo(layer);
  if (fit && lastResults) {
    const f = lastResults.items.filter(s => s.lat != null).map(s => [s.lat, s.lon]);
    if (here) f.push(here);
    if (f.length) map.fitBounds(L.latLngBounds(f), { padding: [36, 36], maxZoom: 15, animate: false });
  }
  const hint = $('#mapHint');
  if (hint) hint.innerHTML = msg || (ps.length > 1 ? `<span><i style="background:${C.good}"></i>Más baratas</span><span><i style="background:${C.warn}"></i>Intermedias</span><span><i style="background:${C.bad}"></i>Más caras</span>` : '');
}

function popupHtml(s) {
  const p = S.profile || {}, fk = fuelKey();
  const followed = !!p.stations?.[s.id];
  const pr = (k, lbl) => `<div class="${k === fk ? 'mine' : ''}">${lbl}<b>${s[k] != null ? fmt(s[k]) : '—'}</b></div>`;
  return `<div class="mp-name">${esc(niceName(s.rot))}</div><div class="mp-sub">${esc(where(s))}</div>
    <div class="mp-prices">${pr('g', 'Gasolina 95')}${pr('d', 'Diésel')}</div>
    ${followed ? `<button type="button" class="btn secondary sm" data-pm="${s.id}" style="width:100%">Opciones</button>`
      : `<button type="button" class="btn primary sm" data-add="${s.id}" style="width:100%">${icon('mas', 16)}Añadir</button>`}`;
}
