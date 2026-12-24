// Evolución: histórico de tu gasolinera, comparativa y curiosidades.
import { S, model, shell } from '../store.js';
import { esc, fmt, fmtFecha, niceName, parseNum, addDays, round, $ } from '../util.js';
import { historySvg, multiSvg, colorMap, initTooltips, hideTip } from '../charts.js';
import * as A from '../analytics.js';

const ls = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* nada */ } },
};
const RANGES = [['30', '1 mes'], ['90', '3 meses'], ['365', '1 año']];
let M = null;

const chartW = () => Math.round(Math.min(888, innerWidth - 32) - 34);
const fuelSel = () => { const f = ls.get('pg-evo-f', ''); return f === 'g' || f === 'd' ? f : M.k; };
const rangeSel = () => { const r = ls.get('pg-evo-r', '90'); return RANGES.some(x => x[0] === r) ? r : '90'; };

export function renderTrends(root) {
  M = model();
  document.title = 'Evolución · Precios Gasolineras';
  root.innerHTML = shell('evolucion', `<main class="page wide">${body()}</main>`);
  initTooltips();
  bind(root);
}

function seg(dim, opts, cur, label) {
  return `<div class="seg" role="group" aria-label="${label}" data-dim="${dim}">${opts.map(([v, t]) =>
    `<button type="button" class="${v === cur ? 'on' : ''}" data-val="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
}

function body() {
  const f = fuelSel(), r = rangeSel();
  return `<div class="page-head"><h1>Evolución</h1></div>
    <div class="toolbar">${seg('f', [['g', 'Gasolina 95'], ['d', 'Diésel']], f, 'Carburante')}${seg('r', RANGES, r, 'Periodo')}</div>
    <div class="stack">
      <section class="card" id="mainCard">${mainCard()}</section>
      ${M.ids.length > 1 ? `<section class="card" id="compCard">${compCard()}</section>` : ''}
      <div id="wdBox">${weekdayCard()}</div>
      <section class="card"><h2>¿Cuándo estuvo a este precio?</h2>
        <form class="find" id="findF" style="margin-top:12px"><input class="input" inputmode="decimal" placeholder="1,45" aria-label="Precio a buscar"><button class="btn secondary" type="submit">Buscar</button></form>
        <p class="find-out" id="findOut" aria-live="polite"></p></section>
    </div>`;
}

function mainCard() {
  const f = fuelSel(), days = Number(rangeSel());
  const cut = addDays(M.today, -days);
  const pts = M.rows.filter(x => x.date >= cut && x[f] != null);
  const last = pts[pts.length - 1];
  const lt = A.linearTrend(M.rows, f, M.today, 14);
  const trend = lt ? (lt.dir === 'down' ? `<span class="tag good">↘ ${fmt(Math.abs(lt.cpw), 1)} cts/semana</span>`
    : lt.dir === 'up' ? `<span class="tag bad">↗ ${fmt(lt.cpw, 1)} cts/semana</span>` : '<span class="tag">Estable</span>') : '';
  let stats = '';
  if (pts.length) {
    let mn = pts[0], mx = pts[0], sum = 0;
    for (const p of pts) { if (p[f] < mn[f]) mn = p; if (p[f] > mx[f]) mx = p; sum += p[f]; }
    stats = `<div class="stats3">
      <div><div class="k">Mínimo</div><div class="v good">${fmt(mn[f])}</div><div class="d">${fmtFecha(mn.date, true)}</div></div>
      <div><div class="k">Media</div><div class="v">${fmt(round(sum / pts.length, 3))}</div></div>
      <div><div class="k">Máximo</div><div class="v bad">${fmt(mx[f])}</div><div class="d">${fmtFecha(mx.date, true)}</div></div></div>`;
  }
  const refills = S.refills.filter(x => !x.station || x.station === M.main);
  return `<div class="chart-head"><div><h2>${esc(niceName(M.mainSt?.name))}</h2>
      <div class="v">${last ? fmt(last[f]) + ' €' : '—'}</div></div>${trend}</div>
    <div class="chart">${historySvg(M.rows, refills, days, M.today, f, chartW())}</div>${stats}`;
}

function compCard() {
  const f = fuelSel(), days = Number(rangeSel());
  const colors = colorMap(M.ids, M.main);
  const order = [M.main, ...M.ids.filter(i => i !== M.main)];
  const legend = order.map(id => `<span class="${id === M.main ? 'me' : ''}"><i style="background:${colors[id]}"></i>${esc(M.names[id])}</span>`).join('');
  return `<h2>Tus gasolineras</h2><div class="chart">${multiSvg(M.rowsById, f, M.main, colors, M.names, days, M.today, chartW())}</div><div class="legend">${legend}</div>`;
}

function weekdayCard() {
  const f = fuelSel();
  const w = A.weekdayStats(M.rows.filter(x => x.date >= addDays(M.today, -180)), f);
  if (!w) return '';
  const lo = w[0].avg, hi = w[w.length - 1].avg, span = hi - lo || 0.001;
  const order = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const rows = order.map(d => w.find(x => x.day === d)).filter(Boolean).map(x => {
    const t = (x.avg - lo) / span;
    // Si entre días apenas hay diferencia, solo se resalta el más barato
    const c = t === 0 ? 'good' : span < 0.02 ? 'neutral' : t <= 1 / 3 ? 'good' : t <= 2 / 3 ? 'warn' : 'bad';
    return `<div class="bar-row"><div class="bar-label"><span>${x.day}</span><span class="num">${fmt(x.avg)}</span></div>
      <div class="bar-track"><i class="${c}" style="width:${Math.round(30 + t * 70)}%"></i></div></div>`;
  }).join('');
  return `<section class="card bars-card"><h2>Día más barato</h2>${rows}</section>`;
}

function bind(root) {
  const main = root.querySelector('main');
  main.addEventListener('click', e => {
    const b = e.target.closest('.seg button');
    if (!b) return;
    const dim = b.closest('.seg').dataset.dim;
    ls.set(dim === 'f' ? 'pg-evo-f' : 'pg-evo-r', b.dataset.val);
    b.closest('.seg').querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    hideTip();
    $('#mainCard').innerHTML = mainCard();
    const c = $('#compCard'); if (c) c.innerHTML = compCard();
    if (dim === 'f') $('#wdBox').innerHTML = weekdayCard();
  });
  $('#findF').addEventListener('submit', e => {
    e.preventDefault();
    const out = $('#findOut'), f = fuelSel();
    const t = parseNum(e.target.querySelector('input').value);
    if (!(t > 0.3 && t < 5)) { out.textContent = 'Escribe un precio, por ejemplo 1,45'; return; }
    const r = A.findPrice(M.rows, f, t);
    if (!r) { out.textContent = 'Aún no hay datos.'; return; }
    out.innerHTML = r.exact
      ? `Sí: el <b>${fmtFecha(r.date)}</b> estuvo a ${fmt(r.price)} €.`
      : `No ha estado a ${fmt(t)} €. Lo más cercano: <b>${fmt(r.price)} €</b> el ${fmtFecha(r.date)}.`;
  });
}

// Al girar el móvil o cambiar el tamaño de la ventana se redibujan a su medida
let lastW = 0, rt = null;
addEventListener('resize', () => {
  if (!M || !document.getElementById('mainCard')) return;
  const w = chartW();
  if (w === lastW) return;
  lastW = w;
  clearTimeout(rt);
  rt = setTimeout(() => {
    const a = $('#mainCard'), c = $('#compCard');
    if (a) a.innerHTML = mainCard();
    if (c) c.innerHTML = compCard();
  }, 150);
});
