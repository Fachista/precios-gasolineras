// Mis gasolineras: buscador por pueblo/marca/calle/CP, "cerca de mí" y gestión
// de las gasolineras que sigue el usuario (una principal + comparativa).
import { S, navHtml, errMsg } from '../store.js';
import { esc, fmt, niceName, titleCase, toast, confirmDialog, debounce, $, norm, loadScript, loadCss, pageTheme } from '../util.js';
import { icon } from '../icons.js';
import { loadCatalog, search, nearby, toProfileStation } from '../catalog.js';
import { MAX_STATIONS } from '../config.js';

let cat = null;
let lastQuery = '';
let lastResults = null;   // { items, total, mode: 'text'|'near', label }
let suggestion = null;    // { idm, mun, ids }
let here = null;          // [lat, lon] de 'Cerca de mí'
// Mapa (Leaflet + teselas CARTO oscuras / OpenStreetMap claras, sin claves ni costes)
const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
const LEAFLET_JS_SRI = 'sha384-NElt3Op+9NBMCYaef5HxeJmU4Xeard/Lku8ek6hoPTvYkQPh3zLIrJP7KiRocsxO';
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
const LEAFLET_CSS_SRI = 'sha384-c6Rcwz4e4CITMbu/NBmnNS8yN2sC3cUElMEMfP3vqqKFp7GOYaaBBCqmaWBjmkjb';
let map = null, layer = null, mapView = null, keepView = false;
const getView = () => { try { return localStorage.getItem('pg-vista') === 'mapa' ? 'mapa' : 'lista'; } catch { return 'lista'; } };
const setViewPref = v => { try { localStorage.setItem('pg-vista', v); } catch { /* nada */ } };

export async function renderStations(root) {
  document.title = 'Mis gasolineras · Precios Gasolineras';
  document.body.className = 'v-neutral';
  root.innerHTML = navHtml('gasolineras') + `<main><div class="wrap narrow" id="stWrap">${skeleton()}</div></main>`;
  try { cat = await loadCatalog(); } catch (e) {
    $('#stWrap').innerHTML = `<div class="sec-head first"><h1>Mis gasolineras</h1></div><div class="note err">No se pudo cargar el listado de gasolineras. ${esc(e.message)}. Recarga la página para reintentarlo.</div>`;
    return;
  }
  // Un único oyente por pantalla: draw() repinta el contenido pero <main> se
  // conserva, así que si se enganchara en draw() cada clic contaría varias veces
  document.querySelector('main').addEventListener('click', onClick);
  draw();
}

function skeleton() {
  return `<div class="sec-head first"><div class="kicker">${icon('pin', 14)}Mis gasolineras</div><h1>Tus gasolineras</h1></div>
    <div class="skel" style="height:120px;margin-bottom:16px"></div><div class="skel" style="height:220px"></div>`;
}

const fuelKey = () => (S.profile?.fuel === 'Diesel' ? 'd' : 'g');

function draw() {
  const p = S.profile || {};
  const sts = p.stations || {};
  const ids = Object.keys(sts);
  const name = (p.name || S.access?.member?.name || '').split(' ')[0];
  const onboarding = !p.main;
  const fuel = p.fuel === 'Diesel' ? 'Diesel' : 'Gas95';
  const upd = cat.fecha ? `Precios del Ministerio de las ${esc(cat.fecha.slice(11, 16))} del ${esc(cat.fecha.slice(0, 5))}.` : '';
  const mine = ids.sort((a, b) => (a === p.main ? -1 : b === p.main ? 1 : 0)).map(id => row(cat.byId.get(id) || fromProfile(id, sts[id]), true)).join('');
  $('#stWrap').innerHTML = `
    <div class="sec-head first"><div class="kicker">${icon('pin', 14)}Mis gasolineras</div>
      <h1>${onboarding ? `${name ? 'Hola, ' + esc(name) + '. ' : ''}Elige tu gasolinera` : 'Tus gasolineras'}</h1>
      <div class="lead">${onboarding ? 'Empieza por la gasolinera donde sueles repostar. Después puedes añadir otras de tu zona para compararlas.' : 'La principal es la que decide el veredicto y los avisos. El resto se usan para comparar.'}</div></div>
    ${onboarding ? `<div class="card" style="margin-bottom:16px"><h3>${icon('coche', 14)}¿Qué carburante usa tu coche?</h3>
      <div class="seg" role="group" aria-label="Carburante">${['Gas95', 'Diesel'].map(f => `<button type="button" class="${f === fuel ? 'on' : ''}" data-fuel="${f}" aria-pressed="${f === fuel}">${f === 'Gas95' ? 'Gasolina 95' : 'Diésel'}</button>`).join('')}</div>
      <p class="muted" style="font-size:13px;margin:14px 0 0">Cuando sea buen momento para repostar te avisaremos por email${S.access?.member?.email ? ` a <b>${esc(S.access.member.email)}</b>` : ''}. Puedes cambiarlo en Ajustes.</p></div>` : ''}
    ${ids.length ? `<div class="card" style="margin-bottom:16px"><h3>${icon('estrella', 14)}Las que sigues (${ids.length}/${MAX_STATIONS})</h3>
      <div class="st-list" style="margin-top:6px">${mine}</div>
      ${p.main ? `<div style="margin-top:16px;display:flex;justify-content:flex-end"><a class="btn btn-primary" href="#/">Ver mi panel ${icon('flecha', 15, 'currentColor', 'ico')}</a></div>` : ''}</div>` : ''}
    ${suggestionHtml()}
    <div class="card"><h3>${icon('lupa', 14)}${ids.length ? 'Añadir más gasolineras' : 'Buscar gasolinera'}</h3>
      <div class="search-big">
        <div class="inp">${icon('lupa', 18, '#93a0b8', '')}<input id="stQ" type="search" placeholder="Pueblo, ciudad, marca, calle o código postal" autocomplete="off" value="${esc(lastQuery)}" aria-label="Buscar gasolinera"></div>
        <button type="button" class="btn btn-soft" data-act="near">${icon('pin', 15)}Cerca de mí</button>
      </div>
      <div class="seg view-seg" role="tablist" aria-label="Ver como">
        <button type="button" role="tab" data-view="lista" class="${getView() === 'lista' ? 'on' : ''}" aria-selected="${getView() === 'lista'}">Lista</button>
        <button type="button" role="tab" data-view="mapa" class="${getView() === 'mapa' ? 'on' : ''}" aria-selected="${getView() === 'mapa'}">${icon('pin', 14)}Mapa</button>
      </div>
      <div id="stResults"${getView() === 'mapa' ? ' hidden' : ''}>${resultsHtml()}</div>
      <div id="stMapWrap"${getView() === 'mapa' ? '' : ' hidden'}><div id="stMap" class="st-map"></div><div class="results-meta" id="mapHint"></div></div>
      <div class="results-meta">${upd}</div>
    </div>`;
  bind();
  if (getView() === 'mapa') initMap();
  else if (map) { map.remove(); map = null; }
}

// ---------------------------------------------------------------------------
// Mapa
// ---------------------------------------------------------------------------
async function initMap() {
  const el = $('#stMap');
  if (!el) return;
  if (map) { map.remove(); map = null; }
  el.innerHTML = '<div class="map-msg">Cargando mapa…</div>';
  try {
    await Promise.all([loadCss(LEAFLET_CSS, LEAFLET_CSS_SRI), loadScript(LEAFLET_JS, LEAFLET_JS_SRI)]);
  } catch {
    el.innerHTML = '<div class="map-msg">No se pudo cargar el mapa. Revisa la conexión o usa la lista.</div>';
    return;
  }
  if (!document.body.contains(el)) return;
  el.innerHTML = '';
  const L = window.L;
  map = L.map(el, { scrollWheelZoom: false, preferCanvas: true });
  // OpenStreetMap (gratis y sin claves). En modo oscuro se oscurece con un
  // filtro CSS para ir a juego con la web; en modo claro, el clásico de calles.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className: pageTheme() === 'dark' ? 'tiles-dark' : '',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  layer = L.layerGroup().addTo(map);
  // La rueda del ratón solo hace zoom tras pulsar en el mapa (si no, secuestra el scroll de la página)
  map.on('click', () => map.scrollWheelZoom.enable());
  el.addEventListener('mouseleave', () => map?.scrollWheelZoom.disable());
  map.on('moveend', () => {
    mapView = { c: map.getCenter(), z: map.getZoom() };
    if (!lastResults) markers(false);
  });
  // Botones de las fichas del mapa
  el.addEventListener('click', e => {
    const t = e.target.closest('button[data-add],button[data-rm],button[data-main]');
    if (!t) return;
    e.stopPropagation();
    keepView = true;
    map.closePopup();
    onClick({ target: t });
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
  const hint = $('#mapHint');
  let items = [], msg = '';
  if (lastResults) {
    items = lastResults.items;
    msg = items.length ? `${items.length} gasolinera${items.length === 1 ? '' : 's'} de «${esc(lastResults.label)}».` : '';
  } else if (map.getZoom() < 11) {
    msg = 'Acerca el mapa o busca un pueblo para ver las gasolineras.';
  } else {
    const b = map.getBounds();
    items = cat.list.filter(s => s.lat != null && b.contains([s.lat, s.lon]));
    msg = items.length > 400 ? 'Hay muchas en esta zona: acerca el mapa para verlas todas.' : `${items.length} gasolinera${items.length === 1 ? '' : 's'} en esta zona.`;
    items = items.slice(0, 400);
  }
  const all = new Map(items.map(s => [s.id, s]));
  for (const id of Object.keys(p.stations || {})) { const s = cat.byId.get(id); if (s && !all.has(id)) all.set(id, s); }
  // Colores por precio de TU carburante dentro de lo que se ve, según dónde cae
  // entre la más barata y la más cara (no por puestos: con empates engañaba)
  const ps = [...all.values()].map(s => s[fk]).filter(v => v != null);
  const lo = Math.min(...ps), span = Math.max(...ps) - lo;
  const colorOf = v => {
    if (v == null) return '#5e6a82';
    const t = span < 0.02 ? 0 : (v - lo) / span;
    return t <= 1 / 3 ? '#34d399' : t <= 2 / 3 ? '#fbbf24' : '#f87171';
  };
  const pts = [];
  for (const s of all.values()) {
    if (s.lat == null || s.lon == null) continue;
    const isMain = p.main === s.id, followed = !!p.stations?.[s.id];
    L.circleMarker([s.lat, s.lon], {
      radius: isMain ? 11 : followed ? 9 : 7,
      color: isMain ? '#38bdf8' : followed ? '#e8edf8' : '#0a0e1a',
      weight: followed ? 3 : 1.5, fillColor: colorOf(s[fk]), fillOpacity: 0.95,
    }).bindPopup(() => popupHtml(s), { maxWidth: 270, minWidth: 220 }).addTo(layer);
    if (items.includes(s) || !lastResults) pts.push([s.lat, s.lon]);
  }
  if (here) L.circleMarker(here, { radius: 7, color: '#ffffff', weight: 2.5, fillColor: '#38bdf8', fillOpacity: 1 }).bindTooltip('Estás aquí').addTo(layer);
  if (fit && lastResults) {
    const f = lastResults.items.filter(s => s.lat != null).map(s => [s.lat, s.lon]);
    if (here) f.push(here);
    if (f.length) map.fitBounds(L.latLngBounds(f), { padding: [36, 36], maxZoom: 15, animate: false });
  }
  if (hint) hint.innerHTML = msg + (ps.length > 2 ? ` <span class="map-legend"><i style="background:#34d399"></i>más baratas <i style="background:#fbbf24"></i>intermedias <i style="background:#f87171"></i>más caras (${fk === 'g' ? 'gasolina 95' : 'diésel'})</span>` : '');
}

function popupHtml(s) {
  const p = S.profile || {};
  const followed = !!p.stations?.[s.id], isMain = p.main === s.id, fk = fuelKey();
  const where = [titleCase(s.dir || ''), s.mun].filter(Boolean).join(', ');
  const pr = (k, lbl) => `<span class="${k === fk ? 'mine' : ''}">${lbl} <b>${s[k] != null ? fmt(s[k]) : '—'}</b></span>`;
  const acts = followed
    ? (isMain ? '<span class="tag main">Tu principal</span>' : `<button type="button" class="btn btn-sm btn-soft" data-main="${s.id}">Hacer principal</button>`)
      + `<button type="button" class="btn btn-sm btn-danger" data-rm="${s.id}">Quitar</button>`
    : `<button type="button" class="btn btn-sm btn-primary" data-add="${s.id}">${icon('mas', 14)}Añadir</button>`;
  return `<div class="mp"><div class="mp-name">${esc(niceName(s.rot))}</div><div class="mp-addr">${esc(where)}</div>
    <div class="mp-prices">${pr('g', '95')}${pr('d', 'Diésel')}</div>${s.hor ? `<div class="mp-addr">${esc(s.hor)}</div>` : ''}
    <div class="mp-acts">${acts}</div></div>`;
}

function fromProfile(id, st) {
  return { id, rot: st.name, dir: st.addr, mun: st.mun, prov: st.prov, g: null, d: null, idm: st.idm };
}

function row(st, followedList = false) {
  const p = S.profile || {};
  const followed = !!p.stations?.[st.id];
  const isMain = p.main === st.id;
  const fk = fuelKey();
  const price = (v, cheap) => (v != null ? `${cheap ? '<span class="cheap-dot" title="La más barata de la lista"></span>' : ''}${fmt(v)}` : '<span class="na">—</span>');
  const where = [titleCase(st.dir || ''), st.loc && norm(st.loc) !== norm(st.mun) ? st.loc : '', st.mun, st.prov ? `(${titleCase(st.prov)})` : ''].filter(Boolean).join(', ').replace(', (', ' (');
  let acts;
  if (followed) {
    acts = (isMain ? '' : `<button type="button" class="btn btn-sm btn-soft" data-main="${st.id}" title="Usar como principal">${icon('estrella', 14)}Principal</button>`)
      + `<button type="button" class="btn btn-sm btn-danger" data-rm="${st.id}">Quitar</button>`;
  } else {
    acts = `<button type="button" class="btn btn-sm btn-primary" data-add="${st.id}">${icon('mas', 14)}Añadir</button>`;
  }
  return `<div class="st-row${isMain ? ' is-main' : ''}">
    <div class="st-ico">${icon(isMain ? 'estrella' : 'surtidor', 18, isMain ? '#7dd3fc' : '#93a0b8', '')}</div>
    <div class="st-main"><div class="st-name">${esc(niceName(st.rot))}${isMain ? ' <span class="tag main">Principal</span>' : ''}${!followedList && followed && !isMain ? ' <span class="tag good">Añadida</span>' : ''}${st.km != null ? ` <span class="st-dist">${fmt(st.km, 1)} km</span>` : ''}</div>
      <div class="st-addr" title="${esc(where)}">${esc(where)}</div></div>
    <div class="st-prices"><div><small>95</small>${price(st.g, st._cheap === 'g' && fk === 'g')}</div><div><small>Diésel</small>${price(st.d, st._cheap === 'd' && fk === 'd')}</div></div>
    <div class="st-act">${acts}</div>
  </div>`;
}

function resultsHtml() {
  if (!lastResults) return '<div class="results-meta" style="margin-top:14px">Escribe al menos 2 letras. Ejemplos: «Utebo», «Repsol Zaragoza», «50180».</div>';
  const { items, total, label } = lastResults;
  if (!items.length) return `<div class="note" style="margin-top:14px">No hay gasolineras para «${esc(label)}». Prueba con el nombre del pueblo o el código postal.</div>`;
  const fk = fuelKey();
  const min = Math.min(...items.map(s => s[fk] ?? 99));
  const shown = items.map(s => ({ ...s, _cheap: s[fk] === min ? fk : null }));
  return `<div class="st-list">${shown.map(s => row(s)).join('')}</div>
    <div class="results-meta">${total > items.length ? `Mostrando ${items.length} de ${total}. Afina la búsqueda para ver otras.` : `${total} gasolinera${total === 1 ? '' : 's'}.`} El punto verde marca la más barata de la lista.</div>`;
}

function suggestionHtml() {
  if (!suggestion) return '';
  const left = suggestion.ids.filter(id => !S.profile?.stations?.[id]);
  if (!left.length) { suggestion = null; return ''; }
  return `<div class="note ok" style="margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
    <span style="flex:1;min-width:220px">¿Quieres comparar con las otras ${left.length} gasolinera${left.length === 1 ? '' : 's'} de ${esc(suggestion.mun)}?</span>
    <button type="button" class="btn btn-sm btn-primary" data-act="add-all">Añadir ${left.length === 1 ? 'la' : 'las ' + left.length}</button>
    <button type="button" class="btn btn-sm btn-soft" data-act="no-sugg">No, gracias</button></div>`;
}

const doSearch = debounce(q => {
  lastQuery = q;
  const r = search(cat, q, fuelKey());
  lastResults = q.trim().length >= 2 ? { ...r, label: q, mode: 'text' } : null;
  here = null;
  $('#stResults').innerHTML = resultsHtml();
  if (map) markers(!!lastResults);
}, 220);

function bind() {
  const q = $('#stQ');
  q.addEventListener('input', () => doSearch(q.value));
}

let busy = false;
async function onClick(e) {
  const t = e.target.closest('button');
  if (!t || busy) return;
  busy = true;   // evita dobles pulsaciones mientras se guarda
  try { await handle(t); } finally { busy = false; }
}

async function handle(t) {
  {
    if (t.dataset.fuel) return saveFuel(t.dataset.fuel);
    if (t.dataset.add) return add([t.dataset.add], true);
    if (t.dataset.rm) return remove(t.dataset.rm);
    if (t.dataset.main) return setMain(t.dataset.main);
    if (t.dataset.act === 'near') return near(t);
    if (t.dataset.view) {
      setViewPref(t.dataset.view);
      document.querySelectorAll('.view-seg [data-view]').forEach(b => { b.classList.toggle('on', b === t); b.setAttribute('aria-selected', String(b === t)); });
      const isMap = t.dataset.view === 'mapa';
      $('#stResults').hidden = isMap;
      $('#stMapWrap').hidden = !isMap;
      if (isMap) initMap(); else if (map) { map.remove(); map = null; }
      return;
    }
    if (t.dataset.act === 'add-all' && suggestion) { const ids = suggestion.ids.filter(id => !S.profile?.stations?.[id]); suggestion = null; return add(ids, false); }
    if (t.dataset.act === 'no-sugg') { suggestion = null; draw(); }
  }
}

async function save(patch, okMsg) {
  try {
    await S.backend.saveProfile(S.user.uid, patch);
    for (const [k, v] of Object.entries(patch)) {
      const ks = k.split('/');
      let cur = S.profile;
      for (let i = 0; i < ks.length - 1; i++) cur = cur[ks[i]] ??= {};
      if (v === null) delete cur[ks[ks.length - 1]]; else cur[ks[ks.length - 1]] = v;
    }
    if (okMsg) toast(okMsg);
    S.live = null;   // se vuelve a pedir el precio en vivo al volver al panel
    return true;
  } catch (e) { toast(errMsg(e), 'err'); return false; }
}

async function saveFuel(f) {
  if (await save({ fuel: f })) draw();
}

async function add(ids, suggest) {
  const p = S.profile;
  const have = Object.keys(p.stations || {}).length;
  if (have + ids.length > MAX_STATIONS) return toast(`Puedes seguir hasta ${MAX_STATIONS} gasolineras. Quita alguna antes de añadir más.`, 'err');
  const patch = {};
  for (const id of ids) {
    const st = cat.byId.get(id);
    if (st) patch[`stations/${id}`] = toProfileStation(st);
  }
  const first = !p.main;
  if (first) patch.main = ids[0];
  if (!p.created) patch.created = Date.now();
  // Avisos por email activados de serie (se pueden quitar en Ajustes)
  if (first && !p.alerts) {
    const email = S.access?.member?.email || S.user?.email || '';
    if (email) patch.alerts = { enabled: true, email };
  }
  if (!p.name && S.access?.member?.name) patch.name = S.access.member.name;
  const st0 = cat.byId.get(ids[0]);
  const ok = await save(patch, ids.length > 1 ? `${ids.length} gasolineras añadidas` : first ? `${niceName(st0?.rot)} es ahora tu gasolinera principal` : `${niceName(st0?.rot)} añadida`);
  if (!ok) return;
  if (first && suggest && st0) {
    const same = cat.list.filter(s => s.idm === st0.idm && s.id !== st0.id);
    if (same.length && same.length <= 10) suggestion = { idm: st0.idm, mun: st0.mun, ids: same.map(s => s.id) };
  }
  draw();
}

async function remove(id) {
  const p = S.profile, isMain = p.main === id;
  const others = Object.keys(p.stations || {}).filter(x => x !== id);
  const st = cat.byId.get(id) || { rot: p.stations[id]?.name };
  if (isMain) {
    const ok = await confirmDialog({
      title: '¿Quitar tu gasolinera principal?',
      text: others.length ? 'Otra de las que sigues pasará a ser la principal.' : 'Te quedarás sin gasolinera principal hasta que elijas otra.',
      ok: 'Quitar', danger: true,
    });
    if (!ok) return;
  }
  const patch = { [`stations/${id}`]: null };
  if (isMain) patch.main = others[0] || null;
  if (await save(patch, `${niceName(st.rot)} quitada`)) { delete S.prices[id]; draw(); }
}

async function setMain(id) {
  const st = cat.byId.get(id) || { rot: S.profile.stations[id]?.name };
  if (await save({ main: id }, `${niceName(st.rot)} es ahora tu gasolinera principal`)) draw();
}

function near(btn) {
  if (!navigator.geolocation) return toast('Tu navegador no permite usar la ubicación.', 'err');
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = 'Buscando…';
  navigator.geolocation.getCurrentPosition(pos => {
    btn.disabled = false; btn.innerHTML = old;
    const { latitude: la, longitude: lo } = pos.coords;
    let items = nearby(cat, la, lo, 6);
    if (items.length < 6) items = nearby(cat, la, lo, 20);
    lastQuery = '';
    $('#stQ').value = '';
    here = [la, lo];
    lastResults = { items, total: items.length, label: 'tu ubicación', mode: 'near' };
    $('#stResults').innerHTML = resultsHtml();
    if (map) markers(true);
  }, err => {
    btn.disabled = false; btn.innerHTML = old;
    toast(err.code === 1 ? 'No has dado permiso para usar tu ubicación. Puedes buscar por pueblo o código postal.' : 'No se pudo obtener tu ubicación. Prueba a buscar por pueblo.', 'err', 7000);
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}
