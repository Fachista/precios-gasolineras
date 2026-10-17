// Gráficas SVG hechas a mano (sin librerías). Los colores salen de las
// variables CSS, así que se adaptan solas al tema claro u oscuro.
import { addDays, fmt, fmtFecha, esc } from './util.js';

const PALETTE = ['#8b7cf6', '#14b8a6', '#e0a326', '#e0609a', '#7c8aa5', '#7cb342', '#26a9d6', '#c07de0', '#d9825b', '#5fa38a', '#b59b6d'];
let uidSeq = 0;
const f1 = v => (Math.round(v * 10) / 10).toString();
const dm = iso => fmtFecha(iso, true);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dmes = iso => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;

/** Colores: la principal con el acento; el resto, gama sobria y distinguible. */
export function colorMap(ids, mainId) {
  const map = { [mainId]: 'var(--accent)' };
  let i = 0;
  for (const id of [...ids].sort((a, b) => Number(a) - Number(b))) if (id !== mainId) map[id] = PALETTE[i++ % PALETTE.length];
  return map;
}

function empty(W, H, msg) {
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(msg)}"><text class="ch-empty" x="${W / 2}" y="${H / 2}" text-anchor="middle">${esc(msg)}</text></svg>`;
}

function scale(values, padRatio = 0.12, minSpan = 0.02) {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (hi - lo < minSpan) { const m = (hi + lo) / 2; lo = m - minSpan / 2; hi = m + minSpan / 2; }
  const pad = (hi - lo) * padRatio;
  return [Math.floor((lo - pad) * 100) / 100, Math.ceil((hi + pad) * 100) / 100];
}

/** Mini gráfica de los últimos días para la pantalla Hoy. */
export function sparkSvg(rows, k, today, W, days = 30) {
  const H = 76, cut = addDays(today, -days);
  const pts = rows.filter(r => r.date >= cut && r[k] != null);
  if (pts.length < 2) return '';
  const vals = pts.map(p => p[k]);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const [lo, hi] = scale(vals, 0.15);
  const t0 = Date.parse(cut), span = Date.parse(today) - t0 || 1;
  const X = d => 4 + ((Date.parse(d) - t0) / span) * (W - 10);
  const Y = v => 6 + (1 - (v - lo) / (hi - lo)) * (H - 12);
  // Escalones: el precio se mantiene hasta que cambia
  let d = '';
  pts.forEach((p, i) => { d += i === 0 ? `M${f1(X(p.date))} ${f1(Y(p[k]))}` : `H${f1(X(p.date))}V${f1(Y(p[k]))}`; });
  const last = pts[pts.length - 1];
  d += `H${f1(W - 6)}`;
  const area = `${d}V${H}H${f1(X(pts[0].date))}Z`;
  return `<svg class="k-${k}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Precio de los últimos ${days} días">
    <path class="ch-area" d="${area}"/>
    <line class="ch-avg" x1="0" x2="${W}" y1="${f1(Y(avg))}" y2="${f1(Y(avg))}"/>
    <path class="ch-line" d="${d}"/>
    <circle class="ch-dot" cx="${f1(W - 6)}" cy="${f1(Y(last[k]))}" r="4.5"/></svg>`;
}

/** Histórico de un carburante en la gasolinera principal, con repostajes. */
export function historySvg(rows, refills, days, today, k, W) {
  const small = W < 600;
  const H = small ? 230 : 300, ml = small ? 40 : 48, mr = 8, mt = 12, mb = 26;
  const pw = W - ml - mr, ph = H - mt - mb;
  const cut = days > 0 ? addDays(today, -days) : '0000';
  const pts = rows.filter(r => r.date >= cut && r[k] != null);
  if (pts.length < 2) return empty(W, 120, 'Aún no hay datos suficientes');
  const [lo, hi] = scale(pts.map(p => p[k]));
  const t0 = Date.parse(pts[0].date), span = Math.max(864e5, Date.parse(pts[pts.length - 1].date) - t0);
  const X = d => ml + ((Date.parse(d) - t0) / span) * pw;
  const Y = v => mt + (1 - (v - lo) / (hi - lo)) * ph;
  const s = [`<svg class="k-${k}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Evolución del precio">`];
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const v = lo + ((hi - lo) * i) / steps, y = f1(Y(v));
    s.push(`<line class="ch-grid" x1="${ml}" x2="${W - mr}" y1="${y}" y2="${y}"/><text class="ch-axis" x="${ml - 8}" y="${Number(y) + 4}" text-anchor="end">${fmt(v, 2)}</text>`);
  }
  const nLab = small ? 3 : 6;
  for (let i = 0; i <= nLab; i++) {
    const t = t0 + (span * i) / nLab, iso = new Date(t).toISOString().slice(0, 10);
    s.push(`<text class="ch-axis" x="${f1(ml + (pw * i) / nLab)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nLab ? 'end' : 'middle'}">${dmes(iso)}</text>`);
  }
  let d = '';
  pts.forEach((p, i) => { d += i === 0 ? `M${f1(X(p.date))} ${f1(Y(p[k]))}` : `H${f1(X(p.date))}V${f1(Y(p[k]))}`; });
  s.push(`<path class="ch-area" d="${d}V${mt + ph}H${f1(X(pts[0].date))}Z"/><path class="ch-line" d="${d}"/>`);
  const idx = new Map(pts.map(p => [p.date, p]));
  for (const r of refills) {
    const p = idx.get(r.date);
    if (!p || r.type !== (k === 'g' ? 'Gas95' : 'Diesel')) continue;
    s.push(`<circle class="ch-refill" cx="${f1(X(r.date))}" cy="${f1(Y(p[k]))}" r="4.5" data-info="${esc(`Repostaje · ${fmtFecha(r.date)}\n${fmt(r.eur, 2)} € · ${fmt(r.liters, 1)} L a ${fmt(r.ppl)}`)}" style="cursor:pointer"/>`);
  }
  const lastP = pts[pts.length - 1];
  s.push(`<circle class="ch-dot" cx="${f1(X(lastP.date))}" cy="${f1(Y(lastP[k]))}" r="4.5"/>`);
  s.push(`<line class="ch-xhair" x1="0" x2="0" y1="${mt}" y2="${mt + ph}" opacity="0" pointer-events="none"/>`);
  for (let i = 0; i < pts.length; i++) {
    const x = X(pts[i].date), xp = i ? X(pts[i - 1].date) : x - 6, xn = i < pts.length - 1 ? X(pts[i + 1].date) : x + 6;
    const a = Math.max(ml, (x + xp) / 2), b = Math.min(W - mr, (x + xn) / 2);
    s.push(`<rect class="ch-hit" x="${f1(a)}" y="${mt}" width="${f1(Math.max(1, b - a))}" height="${ph}" data-x="${f1(x)}" data-info="${dmes(pts[i].date)}: ${fmt(pts[i][k])} €"/>`);
  }
  s.push('</svg>');
  return s.join('');
}

/** Comparativa: una línea por gasolinera; la principal más gruesa y encima. */
export function multiSvg(rowsById, k, mainId, colors, names, days, today, W) {
  const small = W < 600;
  const H = small ? 220 : 270, ml = small ? 40 : 48, mr = 8, mt = 12, mb = 26;
  const pw = W - ml - mr, ph = H - mt - mb;
  const cut = days > 0 ? addDays(today, -days) : '0000';
  const series = {};
  const dates = new Set();
  for (const [id, rows] of Object.entries(rowsById)) {
    const use = rows.filter(r => r.date >= cut && r[k] != null);
    if (!use.length) continue;
    series[id] = new Map(use.map(r => [r.date, r[k]]));
    use.forEach(r => dates.add(r.date));
  }
  const ds = [...dates].sort();
  if (ds.length < 2) return empty(W, 120, 'Aún no hay datos suficientes');
  const all = [];
  Object.values(series).forEach(m => m.forEach(v => all.push(v)));
  const [lo, hi] = scale(all);
  const t0 = Date.parse(ds[0]), span = Math.max(864e5, Date.parse(ds[ds.length - 1]) - t0);
  const X = d => ml + ((Date.parse(d) - t0) / span) * pw;
  const Y = v => mt + (1 - (v - lo) / (hi - lo)) * ph;
  const s = [`<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Comparativa de gasolineras">`];
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4, y = f1(Y(v));
    s.push(`<line class="ch-grid" x1="${ml}" x2="${W - mr}" y1="${y}" y2="${y}"/><text class="ch-axis" x="${ml - 8}" y="${Number(y) + 4}" text-anchor="end">${fmt(v, 2)}</text>`);
  }
  const nLab = small ? 3 : 6;
  for (let i = 0; i <= nLab; i++) {
    const iso = new Date(t0 + (span * i) / nLab).toISOString().slice(0, 10);
    s.push(`<text class="ch-axis" x="${f1(ml + (pw * i) / nLab)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nLab ? 'end' : 'middle'}">${dmes(iso)}</text>`);
  }
  const order = Object.keys(series).sort((a, b) => (a === mainId) - (b === mainId));
  for (const id of order) {
    const me = id === mainId;
    let d = '', first = true;
    for (const dt of ds) {
      if (!series[id].has(dt)) continue;
      d += first ? `M${f1(X(dt))} ${f1(Y(series[id].get(dt)))}` : `H${f1(X(dt))}V${f1(Y(series[id].get(dt)))}`;
      first = false;
    }
    s.push(`<path d="${d}" fill="none" style="stroke:${colors[id] || 'var(--text-3)'}" stroke-width="${me ? 2.6 : 1.6}" stroke-linejoin="round" opacity="${me ? 1 : 0.85}"/>`);
  }
  s.push(`<line class="ch-xhair" x1="0" x2="0" y1="${mt}" y2="${mt + ph}" opacity="0" pointer-events="none"/>`);
  for (let i = 0; i < ds.length; i++) {
    const x = X(ds[i]), xp = i ? X(ds[i - 1]) : x - 6, xn = i < ds.length - 1 ? X(ds[i + 1]) : x + 6;
    const a = Math.max(ml, (x + xp) / 2), b = Math.min(W - mr, (x + xn) / 2);
    const list = Object.entries(series).filter(([, m]) => m.has(ds[i])).map(([id, m]) => [names[id] || id, m.get(ds[i]), id === mainId])
      .sort((p, q) => p[1] - q[1]).map(([nm, v, me]) => `${me ? '● ' : ''}${nm}  ${fmt(v)}`);
    s.push(`<rect class="ch-hit" x="${f1(a)}" y="${mt}" width="${f1(Math.max(1, b - a))}" height="${ph}" data-x="${f1(x)}" data-info="${esc(dmes(ds[i]) + '\n' + list.join('\n'))}"/>`);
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
  const show = (x, y, t) => {
    tip.textContent = t; tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let px = x + 14; if (px + w > innerWidth - 8) px = x - w - 14;
    let py = y - h - 14; if (py < 8) py = y + 18;
    tip.style.left = Math.max(8, px) + 'px'; tip.style.top = py + 'px';
  };
  const xhair = el => {
    const dx = el.getAttribute('data-x');
    if (dx === null) return;
    const l = el.ownerSVGElement?.querySelector('.ch-xhair');
    if (l) { l.setAttribute('x1', dx); l.setAttribute('x2', dx); l.setAttribute('opacity', '1'); }
  };
  const off = () => { tip.style.display = 'none'; document.querySelectorAll('.ch-xhair').forEach(l => l.setAttribute('opacity', '0')); };
  const on = e => {
    const el = e.target, info = el?.getAttribute?.('data-info');
    if (info) { show(e.clientX, e.clientY, info); xhair(el); } else off();
  };
  document.addEventListener('click', on);
  document.addEventListener('mousemove', e => { if (e.target?.getAttribute?.('data-info')) on(e); else if (tip.style.display === 'block') off(); });
  addEventListener('scroll', off, { passive: true, capture: true });
  addEventListener('resize', off);
}
export function hideTip() { const t = document.getElementById('tip'); if (t) t.style.display = 'none'; document.querySelectorAll('.ch-xhair').forEach(l => l.setAttribute('opacity', '0')); }
