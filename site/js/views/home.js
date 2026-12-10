// Hoy: lo que hay que saber de un vistazo — ¿echo o espero?
import { S, model, shell, saveProfile, errMsg } from '../store.js';
import { esc, fmt, niceName, titleCase, toast, openSheet, round } from '../util.js';
import { icon } from '../icons.js';
import { sparkSvg } from '../charts.js';
import { openRefillSheet, tankCard } from './refills.js';
import * as A from '../analytics.js';

let expanded = false;
const FUEL = { Gas95: 'Gasolina 95', Diesel: 'Diésel' };

export function renderHome(root) {
  const M = model();
  const price = M.last?.[M.k];
  document.title = price != null ? `${fmt(price)} € · ${niceName(M.mainSt?.name)}` : 'Precios Gasolineras';
  root.innerHTML = shell('hoy', `<main class="page hoy">${body(M)}</main>`);
  fitSpark(M);
  bind(root);
}

/** La mini gráfica se dibuja al ancho real de su hueco (una o dos columnas). */
function fitSpark(M) {
  const box = root().querySelector('.spark');
  if (box) box.innerHTML = sparkSvg(M.rows, M.k, M.today, Math.max(240, box.clientWidth));
}
const root = () => document.getElementById('app');

function body(M) {
  const v = M.verdict, k = M.k, st = M.mainSt || {};
  const price = M.last?.[k];
  const tr = M.tr;
  let delta = '';
  if (tr) {
    const when = tr.gapDays > 1 ? `en ${tr.gapDays} días` : 'desde ayer';
    delta = tr.diff < 0 ? `<p class="delta down">▼ ${fmt(-tr.diff, 1)} cts ${when}</p>`
      : tr.diff > 0 ? `<p class="delta up">▲ ${fmt(tr.diff, 1)} cts ${when}</p>`
      : `<p class="delta flat">Igual que ${tr.gapDays > 1 ? `hace ${tr.gapDays} días` : 'ayer'}</p>`;
  }
  const hasSpark = !!sparkSvg(M.rows, k, M.today, 300);
  const avg = M.ev?.avg;
  // Precio viejo (el Ministerio no ha publicado en 2 días o más): se dice
  // claramente y no se da veredicto, que sería sobre un precio que ya no vale
  const stale = M.age != null && M.age >= 2;
  const verdict = stale
    ? `<span class="pill">Precio sin actualizar</span>
        <div class="price-xl">${price != null ? fmt(price) : '—'}<small>€/L</small></div>
        <p class="verdict-sub">${FUEL[M.myFuel]} · precio del ${dlong(M.last.date)}</p>`
    : `<span class="pill ${v.level}">${esc(v.title)}</span>
        <div class="price-xl">${price != null ? fmt(price) : '—'}<small>€/L</small></div>
        <p class="verdict-sub">${FUEL[M.myFuel]} · ${esc(v.short.charAt(0).toLowerCase() + v.short.slice(1))}</p>
        <div style="margin-top:6px">${delta}</div>`;
  return `<div class="hoy-grid">
    <div class="hoy-a">
      <button type="button" class="station-btn" data-act="switch" aria-label="Cambiar de gasolinera"><span>${esc(niceName(st.name))} · ${esc(st.mun || '')}</span>${icon('chevron', 18)}</button>
      <section class="verdict" aria-live="polite">${verdict}</section>
      ${hasSpark ? `<div class="spark"></div><div class="spark-legend"><span>hace 30 días</span>${avg != null ? `<span>media ${fmt(avg)}</span>` : ''}<span>hoy</span></div>` : ''}
    </div>
    <div class="hoy-b">
      ${compareCard(M)}
      ${tankCard(M.estimate)}
      <button type="button" class="btn primary block" style="margin-top:16px" data-act="refill">${icon('mas', 20)}Anotar repostaje</button>
    </div>
  </div>`;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dlong = iso => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}`;

function compareCard(M) {
  const k = M.k;
  const list = M.rank.valid;   // [[id, fila]] ordenado por precio
  if (M.ids.length < 2) {
    return `<section class="card" style="margin-top:20px;display:flex;align-items:center;justify-content:space-between;gap:12px">
      <div><h2>Compara con otras</h2><p class="small muted" style="margin-top:2px">Añade gasolineras de tu zona.</p></div>
      <a class="btn secondary sm" href="#/gasolineras">Añadir</a></section>`;
  }
  if (!list.length) return '';
  const mine = M.latest[M.main]?.[k];
  const shown = expanded ? list : list.slice(0, 4);
  const rows = shown.map(([id, r]) => {
    const me = id === M.main;
    const d = mine != null && !me ? round((r[k] - mine) * 100, 1) : null;
    const st = M.sts[id];
    const sub = M.place ? titleCase(String(st.addr || '').split(',')[0]) : st.mun;
    return `<div class="row">
      <div class="main"><div class="name"><span>${esc(niceName(st.name))}</span>${me ? '<span class="tag accent">Tu gasolinera</span>' : ''}</div><div class="sub">${esc(sub || '')}</div></div>
      <div class="end"><div class="price">${fmt(r[k])}</div>${d != null ? `<div class="xs ${d < 0 ? 'good' : 'faint'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${fmt(Math.abs(d), 1)} cts</div>` : ''}</div></div>`;
  }).join('');
  return `<section class="card" style="margin-top:20px">
    <div class="card-head"><h2>Hoy en ${esc(M.place || 'tus gasolineras')}</h2>${list.length > 4 ? `<button type="button" class="act" data-act="more">${expanded ? 'Ver menos' : `Ver las ${list.length}`}</button>` : ''}</div>
    <div class="rows">${rows}</div></section>`;
}

let resizeT = null;
addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { if (document.querySelector('.page.hoy .spark')) fitSpark(model()); }, 150);
});

function bind(root) {
  root.querySelector('main').addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'refill') openRefillSheet(null, () => renderHome(root));
    else if (a.dataset.act === 'more') { expanded = !expanded; renderHome(root); }
    else if (a.dataset.act === 'switch') switchSheet(root);
  });
}

/** Cambiar la gasolinera principal sin salir de Hoy. */
function switchSheet(root) {
  const M = model();
  const rows = [M.main, ...M.ids.filter(i => i !== M.main)].map(id => {
    const st = M.sts[id], p = M.latest[id]?.[M.k];
    return `<div class="row tap" data-id="${id}" role="button" tabindex="0">
      <div class="main"><div class="name"><span>${esc(niceName(st.name))}</span>${id === M.main ? icon('check', 18) : ''}</div><div class="sub">${esc(titleCase(String(st.addr || '').split(',')[0]))} · ${esc(st.mun || '')}</div></div>
      <div class="end price">${p != null ? fmt(p) : '—'}</div></div>`;
  }).join('');
  const s = openSheet(`<div class="sheet-head"><h2>Tu gasolinera</h2><button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x', 20)}</button></div>
    <p class="small muted" style="margin:-8px 0 8px">La que elijas decide el veredicto y los avisos.</p>
    <div class="rows">${rows}</div>
    <a class="btn secondary block" href="#/gasolineras" data-close style="margin-top:14px">Gestionar gasolineras</a>`, { label: 'Elegir gasolinera' });
  s.el.addEventListener('click', async e => {
    const r = e.target.closest('[data-id]');
    if (!r) return;
    const id = r.dataset.id;
    s.close();
    if (id === M.main) return;
    try {
      await saveProfile({ main: id });
      toast(`Ahora sigues ${niceName(M.sts[id].name)}`);
      renderHome(root);
    } catch (er) { toast(errMsg(er), 'err'); }
  });
}

export function resetHome() { expanded = false; }
export { A };
