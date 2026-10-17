// Gráficas SVG hechas a mano (sin librerías): eje X proporcional al tiempo
// real, puntos solo donde cambia el precio y una franja sensible por día con
// línea vertical de seguimiento.
import { addDays, fmt, fmtFecha, esc } from './util.js';
import { FK, FUEL_NAME } from './analytics.js';

export const COLOR = { g: '#38bdf8', d: '#fb923c' };
const PALETTE = ['#93a7c4', '#c08fa3', '#8fb89f', '#c4a878', '#a294c0', '#7fa7ad', '#b98f8f', '#8a93a8', '#a3b18a', '#c9a0dc', '#8ecae6', '#d4a373'];
let uidSeq = 0;
const f2 = v => (Math.round(v * 100) / 100).toString();
const dm = iso => fmtFecha(iso, true);

/** Colores: la principal en azul vivo; el resto, gama sobria y coherente. */
export function colorMap(ids, mainId) {
  const map = { [mainId]: '#38bdf8' };
  let i = 0;
  for (const id of [...ids].sort((a, b) => Number(a) - Number(b))) {
    if (id === mainId) continue;
    map[id] = PALETTE[i++ % PALETTE.length];
  }
  return map;
}

function emptySvg(msg, h = 120, w = 880) {
  return `<svg class="chart" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><text x="16" y="${h / 2}" font-family="-apple-system,Segoe UI,sans-serif" font-size="${w < 600 ? 13 : 15}" fill="#8b93a7">${esc(msg)}</text></svg>`;
}

function scaleY(values) {
  let minV = Math.min(...values), maxV = Math.max(...values);
  if (maxV === minV) maxV = minV + 0.1;
  const pad = (maxV - minV) * 0.12;
  return [Math.floor((minV - pad) * 100) / 100, Math.ceil((maxV + pad) * 100) / 100];
}

/** Histórico de la gasolinera principal (95 + diésel + repostajes). */
export function historySvg(rows, refills, days, today, myFuel = 'Gas95', W = 880) {
  const small = W < 600;
  const H = small ? 300 : 380, ml = small ? 46 : 60, mr = small ? 10 : 20, mt = 30, mb = small ? 36 : 50, pw = W - ml - mr, ph = H - mt - mb;
  let pts = rows.filter(r => r.g != null || r.d != null);
  if (days > 0) {
    const cut = addDays(today, -days);
    const sel = pts.filter(r => r.date >= cut);
    if (sel.length >= 2) pts = sel;
  }
  if (pts.length < 2) return emptySvg('Aún no hay suficientes datos en este rango.', 120, W);
  const vals = [];
  for (const p of pts) { if (p.g != null) vals.push(p.g); if (p.d != null) vals.push(p.d); }
  const [minV, maxV] = scaleY(vals);
  const n = pts.length;
  const span = Math.max(1, (Date.parse(pts[n - 1].date) - Date.parse(pts[0].date)) / 864e5);
  const xs = pts.map(p => ml + ((Date.parse(p.date) - Date.parse(pts[0].date)) / 864e5 / span) * pw);
  const Y = v => mt + (ph - ((v - minV) / (maxV - minV)) * ph);
  const uid = 'h' + (++uidSeq);
  const s = [];
  s.push(`<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,Segoe UI,Roboto,sans-serif" role="img" aria-label="Evolución de precios">`);
  s.push(`<defs><linearGradient id="fg${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity=".30"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/></linearGradient>`
       + `<linearGradient id="fd${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fb923c" stop-opacity=".26"/><stop offset="100%" stop-color="#fb923c" stop-opacity="0"/></linearGradient></defs>`);
  const ySteps = small ? 4 : 5;
  for (let i = 0; i <= ySteps; i++) {
    const v = minV + ((maxV - minV) * i) / ySteps, yy = f2(Y(v));
    s.push(`<line x1="${ml}" y1="${yy}" x2="${ml + pw}" y2="${yy}" stroke="rgba(255,255,255,0.07)"/>`);
    s.push(`<text x="${ml - 8}" y="${Number(yy) + 4}" font-size="11" fill="#8b93a7" text-anchor="end">${fmt(v)}</text>`);
  }
  const step = Math.max(1, Math.ceil(n / (small ? 4 : 8)));
  for (let i = 0; i < n; i += step) {
    const xx = f2(xs[i]);
    s.push(`<line x1="${xx}" y1="${mt}" x2="${xx}" y2="${mt + ph}" stroke="rgba(255,255,255,0.04)"/>`);
    s.push(`<text x="${xx}" y="${mt + ph + 18}" font-size="11" fill="#8b93a7" text-anchor="middle">${dm(pts[i].date)}</text>`);
  }
  // Primero la serie que NO es la tuya, para que la tuya quede encima
  const order = myFuel === 'Diesel' ? ['g', 'd'] : ['d', 'g'];
  for (const k of order) {
    const coords = [];
    for (let i = 0; i < n; i++) if (pts[i][k] != null) coords.push([xs[i], Y(pts[i][k]), pts[i][k], i]);
    if (!coords.length) continue;
    const pl = coords.map(c => f2(c[0]) + ',' + f2(c[1])).join(' ');
    s.push(`<polygon points="${f2(coords[0][0])},${mt + ph} ${pl} ${f2(coords[coords.length - 1][0])},${mt + ph}" fill="url(#f${k}${uid})"/>`);
    s.push(`<polyline points="${pl}" fill="none" stroke="${COLOR[k]}" stroke-width="2.5" stroke-linejoin="round"/>`);
    let prev = null;
    for (let i = 0; i < n; i++) {
      const v = pts[i][k];
      if (v == null) { prev = null; continue; }
      if (prev == null || Math.abs(v - prev) > 0.0001 || i === n - 1) {
        s.push(`<circle cx="${f2(xs[i])}" cy="${f2(Y(v))}" r="3.2" fill="${COLOR[k]}"/>`);
      }
      prev = v;
    }
  }
  // Línea del precio actual de tu carburante
  const mk = FK[myFuel];
  const lastMine = [...pts].reverse().find(p => p[mk] != null);
  if (lastMine) {
    const yN = f2(Y(lastMine[mk]));
    s.push(`<line x1="${ml}" y1="${yN}" x2="${ml + pw}" y2="${yN}" stroke="${COLOR[mk]}" stroke-width="1" stroke-dasharray="4 4" opacity=".45"/>`);
    s.push(`<text x="${ml + pw}" y="${Number(yN) - 6}" font-size="10.5" fill="${COLOR[mk]}" text-anchor="end" opacity=".85">hoy ${fmt(lastMine[mk])}</text>`);
  }
  // Repostajes
  const idx = new Map(pts.map((p, i) => [p.date, i]));
  const shown = refills.filter(r => idx.has(r.date));
  for (const r of shown) {
    const i = idx.get(r.date), k = FK[r.type], v = pts[i][k];
    if (v == null) continue;
    const px = xs[i], py = Y(v);
    const info = `Repostaje · ${fmtFecha(r.date)} · ${fmt(r.eur, 2)} € (${fmt(r.liters, 1)} L)`;
    s.push(`<polygon points="${f2(px)},${f2(py - 7)} ${f2(px - 6)},${f2(py + 5)} ${f2(px + 6)},${f2(py + 5)}" fill="${COLOR[k]}" stroke="#0a0e1a" stroke-width="1.5" style="cursor:pointer" data-info="${esc(info)}"/>`);
  }
  s.push(`<line class="xhair" x1="0" y1="${mt}" x2="0" y2="${mt + ph}" stroke="#e8edf8" stroke-width="1" stroke-dasharray="3 3" opacity="0" pointer-events="none"/>`);
  for (let i = 0; i < n; i++) {
    const hp = i > 0 ? (xs[i] - xs[i - 1]) / 2 : 5, hn = i < n - 1 ? (xs[i + 1] - xs[i]) / 2 : 5;
    const rx = Math.max(ml, xs[i] - hp), rw = Math.max(2.5, hp + hn);
    const g = pts[i].g != null ? fmt(pts[i].g) + ' €' : 'n/d', d = pts[i].d != null ? fmt(pts[i].d) + ' €' : 'n/d';
    s.push(`<rect x="${f2(rx)}" y="${mt}" width="${f2(rw)}" height="${ph}" fill="transparent" style="cursor:crosshair" data-info="${dm(pts[i].date)} · 95: ${g} · Diésel: ${d}" data-x="${f2(xs[i])}"/>`);
  }
  let lx = small ? ml : ml + 10;
  for (const k of ['g', 'd']) {
    s.push(`<rect x="${lx}" y="8" width="14" height="14" rx="3" fill="${COLOR[k]}"/><text x="${lx + 20}" y="19" font-size="12" fill="#c3cad9">${k === 'g' ? (small ? '95' : 'Gasolina 95') : 'Diésel'}</text>`);
    lx += small ? (k === 'g' ? 56 : 80) : 130;
  }
  if (shown.length) s.push(`<polygon points="${lx},11 ${lx - 6},22 ${lx + 6},22" fill="#c3cad9"/><text x="${lx + 12}" y="19" font-size="12" fill="#c3cad9">Repostajes</text>`);
  s.push('</svg>');
  return s.join('');
}

/** Comparativa: una línea por gasolinera; la principal más gruesa y encima. */
export function multiSvg(rowsById, k, mainId, colors, names, days, today, W = 880) {
  const small = W < 600;
  const H = small ? 250 : 280, ml = small ? 46 : 60, mr = small ? 10 : 20, mt = 20, mb = small ? 34 : 40, pw = W - ml - mr, ph = H - mt - mb;
  const cut = days > 0 ? addDays(today, -days) : null;
  const byStation = {};
  const dateSet = new Set();
  // El recorte por rango se aplica igual a todas (si deja algo que dibujar)
  const applyCut = !!cut && Object.values(rowsById).some(rows => rows.filter(r => r[k] != null && r.date >= cut).length >= 2);
  for (const [id, rows] of Object.entries(rowsById)) {
    const use = rows.filter(r => r[k] != null && (!applyCut || r.date >= cut));
    if (!use.length) continue;
    byStation[id] = new Map(use.map(r => [r.date, r[k]]));
    use.forEach(r => dateSet.add(r.date));
  }
  const dates = [...dateSet].sort();
  if (!Object.keys(byStation).length || dates.length < 2) return emptySvg(`Aún no hay suficientes datos de ${FUEL_NAME[k === 'g' ? 'Gas95' : 'Diesel'].toLowerCase()}.`, 110, W);
  const vals = [];
  Object.values(byStation).forEach(m => m.forEach(v => vals.push(v)));
  let [minV, maxV] = scaleY(vals);
  if (maxV - minV < 0.05) maxV = minV + 0.05;
  const n = dates.length;
  const span = Math.max(1, (Date.parse(dates[n - 1]) - Date.parse(dates[0])) / 864e5);
  const X = d => ml + ((Date.parse(d) - Date.parse(dates[0])) / 864e5 / span) * pw;
  const Y = v => mt + (ph - ((v - minV) / (maxV - minV)) * ph);
  const fuelLabel = k === 'g' ? 'Gasolina 95' : 'Diésel';
  const s = [];
  s.push(`<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,Segoe UI,Roboto,sans-serif" role="img" aria-label="Comparativa de gasolineras">`);
  for (let i = 0; i <= 4; i++) {
    const v = minV + ((maxV - minV) * i) / 4, yy = f2(Y(v));
    s.push(`<line x1="${ml}" y1="${yy}" x2="${ml + pw}" y2="${yy}" stroke="rgba(255,255,255,0.07)"/>`);
    s.push(`<text x="${ml - 8}" y="${Number(yy) + 4}" font-size="11" fill="#8b93a7" text-anchor="end">${fmt(v)}</text>`);
  }
  const step = Math.max(1, Math.ceil(n / (small ? 4 : 6)));
  for (let i = 0; i < n; i += step) s.push(`<text x="${f2(X(dates[i]))}" y="${mt + ph + 18}" font-size="11" fill="#8b93a7" text-anchor="middle">${dm(dates[i])}</text>`);
  // Franja por día con TODAS las gasolineras de ese día, ordenadas por precio
  s.push(`<line class="xhair" x1="0" y1="${mt}" x2="0" y2="${mt + ph}" stroke="#e8edf8" stroke-width="1" stroke-dasharray="3 3" opacity="0" pointer-events="none"/>`);
  const xsAll = dates.map(X);
  for (let i = 0; i < n; i++) {
    const hp = i > 0 ? (xsAll[i] - xsAll[i - 1]) / 2 : 5, hn = i < n - 1 ? (xsAll[i + 1] - xsAll[i]) / 2 : 5;
    const list = Object.entries(byStation).filter(([, m]) => m.has(dates[i])).map(([id, m]) => [names[id] || id, m.get(dates[i]), id === mainId])
      .sort((a, b) => a[1] - b[1]).map(([nm, v, me]) => `${me ? '▸ ' : ''}${nm}: ${fmt(v)} €`);
    s.push(`<rect x="${f2(Math.max(ml, xsAll[i] - hp))}" y="${mt}" width="${f2(Math.max(2.5, hp + hn))}" height="${ph}" fill="transparent" style="cursor:crosshair" data-info="${esc(dm(dates[i]) + ' · ' + fuelLabel)}&#10;${esc(list.join('\n')).replace(/\n/g, '&#10;')}" data-x="${f2(xsAll[i])}"/>`);
  }
  const order = Object.keys(byStation).sort((a, b) => (a === mainId) - (b === mainId));
  for (const id of order) {
    const me = id === mainId, col = colors[id] || '#8b93a7', nm = esc(names[id] || id);
    const coords = dates.filter(d => byStation[id].has(d)).map(d => [X(d), Y(byStation[id].get(d)), d, byStation[id].get(d)]);
    const pl = coords.map(c => f2(c[0]) + ',' + f2(c[1])).join(' ');
    s.push(`<polyline points="${pl}" fill="none" stroke="${col}" stroke-width="${me ? 3.4 : 1.9}" stroke-opacity=".95" stroke-linejoin="round" pointer-events="none"/>`);
    s.push(`<polyline points="${pl}" fill="none" stroke="transparent" stroke-width="14" style="cursor:pointer" data-info="${nm}"/>`);
    let prev = null;
    coords.forEach((c, ci) => {
      if (prev == null || Math.abs(c[3] - prev) > 0.0001 || ci === coords.length - 1) {
        s.push(`<circle cx="${f2(c[0])}" cy="${f2(c[1])}" r="${me ? 3.6 : 2.6}" fill="${col}" stroke="#0a0e1a" stroke-width="1.3" style="cursor:pointer" data-info="${nm} · ${fuelLabel} · ${dm(c[2])}: ${fmt(c[3])} €/L"/>`);
      }
      prev = c[3];
    });
  }
  s.push('</svg>');
  return s.join('');
}

// ---------------------------------------------------------------------------
// Tooltip + línea de seguimiento (delegado: vale para cualquier gráfica)
// ---------------------------------------------------------------------------
let tipReady = false;
export function initTooltips() {
  if (tipReady) return;
  tipReady = true;
  let tip = document.getElementById('tip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; document.body.appendChild(tip); }
  tip.style.whiteSpace = 'pre-line';
  const show = (x, y, t) => {
    tip.textContent = t; tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let px = x + 16; if (px + w > innerWidth - 8) px = x - w - 16;
    let py = y + 16; if (py + h > innerHeight - 8) py = y - h - 16;
    tip.style.left = Math.max(8, px) + 'px'; tip.style.top = Math.max(8, py) + 'px';
  };
  const hide = () => { tip.style.display = 'none'; };
  const xhair = el => {
    const dx = el.getAttribute('data-x');
    if (dx === null) return;
    const l = el.ownerSVGElement?.querySelector('.xhair');
    if (l) { l.setAttribute('x1', dx); l.setAttribute('x2', dx); l.setAttribute('opacity', '.45'); }
  };
  document.addEventListener('click', e => {
    const info = e.target?.getAttribute?.('data-info');
    if (info) { show(e.clientX, e.clientY, info); xhair(e.target); } else hide();
  });
  document.addEventListener('mousemove', e => {
    const el = e.target, info = el?.getAttribute?.('data-info');
    if (info) { show(e.clientX, e.clientY, info); xhair(el); }
    else if (el?.closest && !el.closest('#tip')) {
      hide();
      document.querySelectorAll('svg .xhair').forEach(l => l.setAttribute('opacity', '0'));
    }
  });
  addEventListener('scroll', hide, true);
  addEventListener('resize', hide);
}
export function hideTip() { const t = document.getElementById('tip'); if (t) t.style.display = 'none'; }
