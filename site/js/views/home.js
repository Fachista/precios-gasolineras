// Hoy: ¿echo o espero? Tarjeta de color con el veredicto y una barra por
// gasolinera (cuanto más larga, más cara).
import { S, model, shell, saveProfile, errMsg } from '../store.js';
import { esc, fmt, niceName, titleCase, toast, openSheet, round } from '../util.js';
import { icon } from '../icons.js';
import { openRefillSheet, tankCard } from './refills.js';

let expanded = false;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dlong = iso => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}`;

export function renderHome(root) {
  const M = model();
  const price = M.last?.[M.k];
  document.title = price != null ? `${fmt(price)} € · ${niceName(M.mainSt?.name)}` : 'Precios Gasolineras';
  root.innerHTML = shell('hoy', `<main class="page hoy">${body(M)}</main>`);
  bind(root);
}

function body(M) {
  return `<div class="hoy-grid">
    <div class="hoy-a">${verdictCard(M)}</div>
    <div class="hoy-b">${barsCard(M)}${tankCard(M.estimate)}</div>
  </div>`;
}

/** Tarjeta de color: veredicto, precio y por qué (en una frase). */
function verdictCard(M) {
  const v = M.verdict, st = M.mainSt || {};
  const price = M.last?.[M.k];
  // Precio viejo (el Ministerio no ha publicado en 2 días o más): se dice
  // claramente y no se da veredicto sobre un precio que ya no vale
  const stale = M.age != null && M.age >= 2;
  const level = stale ? 'neutral' : v.level;
  const title = stale ? 'Precio sin actualizar' : v.title;
  const why = stale ? `Es del ${dlong(M.last.date)}` : v.short;
  return `<section class="vcard ${level}" aria-live="polite">
    <div class="vcard-top">
      <span class="vcard-title">${esc(title)}</span>
      <button type="button" class="vcard-st" data-act="switch" aria-label="Cambiar de gasolinera">${esc(niceName(st.name))}${icon('chevron', 18)}</button>
    </div>
    <div class="vcard-price">${price != null ? fmt(price) : '—'}<small>€</small></div>
    <p class="vcard-why">${esc(why)}</p>
  </section>`;
}

/** Una barra por gasolinera: cuanto más larga, más cara. */
function barsCard(M) {
  const k = M.k;
  const list = M.rank.valid;   // [[id, fila]] ordenado por precio
  if (M.ids.length < 2) {
    return `<section class="card bars-card">
      <h2>Compara con otras</h2>
      <a class="btn secondary block" href="#/gasolineras" style="margin-top:12px">${icon('mas', 18)}Añadir gasolineras</a></section>`;
  }
  if (!list.length) return '';
  const lo = list[0][1][k], hi = list[list.length - 1][1][k], span = hi - lo;
  const shown = expanded ? list : list.slice(0, 4);
  const rows = shown.map(([id, r]) => {
    const t = span < 0.005 ? 0 : (r[k] - lo) / span;
    const color = t <= 1 / 3 ? 'good' : t <= 2 / 3 ? 'warn' : 'bad';
    const me = id === M.main;
    const st = M.sts[id];
    const name = M.place ? M.names[id] : `${niceName(st.name)} · ${st.mun}`;
    return `<div class="bar-row${me ? ' me' : ''}">
      <div class="bar-label"><span>${esc(name)}</span><span class="num">${fmt(r[k])}</span></div>
      <div class="bar-track"><i class="${color}" style="width:${Math.round(30 + t * 70)}%"></i></div>
    </div>`;
  }).join('');
  return `<section class="card bars-card">
    <div class="card-head"><h2>Hoy en ${esc(M.place || 'tus gasolineras')}</h2>${list.length > 4 ? `<button type="button" class="act" data-act="more">${expanded ? 'Menos' : 'Todas'}</button>` : ''}</div>
    ${rows}</section>`;
}

function bind(root) {
  root.querySelector('main').addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'more') { expanded = !expanded; renderHome(root); }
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
export { openRefillSheet, round, S };
