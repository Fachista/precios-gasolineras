// Lógica de negocio (portada de la app local FuelMonitor.ps1 y probada con
// sus mismos datos). Funciones puras: sin DOM ni red.
import { addDays, daysBetween, weekday, monthStart, fmt, round } from './util.js';

export const FK = { Gas95: 'g', Diesel: 'd' };
export const FUEL_NAME = { Gas95: 'Gasolina 95', Diesel: 'Diésel' };
export const RULE = { windowDays: 30, minPoints: 5, tolerance: 0.01 };

/** {fecha: {g,d}} -> [{date,g,d}] ordenado. */
export function rowsFromSeries(series) {
  return Object.entries(series || {})
    .filter(([, e]) => e && (e.g != null || e.d != null))
    .map(([date, e]) => ({ date, g: num(e.g), d: num(e.d) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
const num = v => (v == null || Number.isNaN(Number(v)) || Number(v) <= 0 ? null : Number(v));

/** Sustituye/añade el precio de hoy (dato en vivo del Ministerio). */
export function withToday(rows, today, live) {
  if (!live || (live.g == null && live.d == null)) return rows;
  const out = rows.filter(r => r.date !== today);
  out.push({ date: today, g: num(live.g), d: num(live.d) });
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function linearTrend(rows, k, today, days = 14) {
  const cut = addDays(today, -days);
  const pts = rows.filter(r => r.date >= cut && r[k] != null);
  if (pts.length < 3) return null;
  const xs = pts.map(p => daysBetween(pts[0].date, p.date));
  const ys = pts.map(p => p[k]);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let numr = 0, den = 0;
  for (let i = 0; i < n; i++) { numr += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  if (den === 0) return null;
  const cpw = round((numr / den) * 7 * 100, 2);
  return { cpw, dir: cpw < -0.5 ? 'down' : cpw > 0.5 ? 'up' : 'flat', points: n };
}

/** Mínimo y máximo de todo el histórico (la primera fecha en que se dio). */
export function priceRange(rows, k) {
  const v = rows.filter(r => r[k] != null);
  if (!v.length) return null;
  let mn = v[0], mx = v[0];
  for (const r of v) { if (r[k] < mn[k]) mn = r; if (r[k] > mx[k]) mx = r; }
  return { min: mn[k], minDate: mn.date, max: mx[k], maxDate: mx.date, count: v.length };
}

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export function weekdayStats(rows, k) {
  const g = {};
  for (const r of rows) {
    if (r[k] == null) continue;
    (g[weekday(r.date)] ||= []).push(r[k]);
  }
  const keys = Object.keys(g);
  if (keys.length < 5) return null;
  if (Math.min(...keys.map(x => g[x].length)) < 3) return null;
  return keys.map(x => ({ day: DAY_NAMES[x], avg: round(g[x].reduce((a, b) => a + b, 0) / g[x].length, 3), n: g[x].length }))
    .sort((a, b) => a.avg - b.avg);
}

export function findPrice(rows, k, target) {
  const v = rows.filter(r => r[k] != null);
  if (!v.length) return null;
  let best = v[0];
  for (const r of v) if (Math.abs(r[k] - target) < Math.abs(best[k] - target)) best = r;
  return { date: best.date, price: best[k], exact: Math.abs(best[k] - target) < 0.005, diffCents: round((best[k] - target) * 100, 1) };
}

/** Regla "está barato": precio <= mínimo de 30 días + 1 cto y por debajo de la media. */
export function testCheap(rows, k, today, rule = RULE) {
  const cut = addDays(today, -rule.windowDays);
  const vals = rows.filter(r => r.date >= cut && r[k] != null).map(r => r[k]);
  if (vals.length < rule.minPoints) return { cheap: false, reason: `histórico insuficiente (${vals.length}/${rule.minPoints})`, min: null, avg: null, price: null };
  const last = rows[rows.length - 1];
  if (!last || last[k] == null) return { cheap: false, reason: 'sin precio hoy', min: null, avg: null, price: null };
  const p = last[k];
  const min = Math.min(...vals);
  const avg = round(vals.reduce((a, b) => a + b, 0) / vals.length, 3);
  return { cheap: p <= min + rule.tolerance && p < avg, min, avg, price: p, date: last.date };
}

export function priceTrend(rows, k) {
  const v = rows.filter(r => r[k] != null);
  if (v.length < 2) return null;
  const curr = v[v.length - 1][k], prev = v[v.length - 2][k];
  const gap = Math.max(1, daysBetween(v[v.length - 2].date, v[v.length - 1].date));
  return { diff: Math.round((curr - prev) * 1000) / 10, curr, prev, gapDays: gap };
}

/** Estado frente a los últimos 30 días (misma regla que el veredicto). */
export function priceState(ev) {
  if (!ev || ev.avg == null || ev.price == null) return null;
  if (ev.cheap) return { cls: 'g-good', txt: 'En su mínimo de 30 días' };
  if (ev.price > ev.avg) return { cls: 'g-bad', txt: 'Por encima de su media de 30 días' };
  return { cls: 'g-warn', txt: 'Por debajo de su media de 30 días' };
}

/** Carburante del coche: el elegido en Ajustes; si no, el más repostado. */
export function getMyFuel(profile, refills) {
  if (profile?.fuel === 'Gas95' || profile?.fuel === 'Diesel') return profile.fuel;
  const c = { Gas95: 0, Diesel: 0 };
  for (const r of refills || []) if (c[r.type] != null) c[r.type]++;
  return c.Diesel > c.Gas95 ? 'Diesel' : 'Gas95';
}

/** Veredicto PERSONAL: solo con el carburante que usa el coche. */
export function getVerdict({ ev95, evDi, tr95, trDi, pos95, posDi, numStations, historyDays, myFuel = 'Gas95', placeTxt = '' }) {
  const isDi = myFuel === 'Diesel';
  const ev = isDi ? evDi : ev95, tr = isDi ? trDi : tr95, pos = isDi ? posDi : pos95;
  const name = isDi ? 'El diésel' : 'La gasolina 95';
  const isTop = numStations > 1 && pos > 0 && pos <= 2;
  const topPart = isTop ? ` Además, es de las más baratas ${placeTxt}.` : '';
  if (historyDays < 1) return { level: 'neutral', title: 'Sin datos', reason: 'Aún no tenemos precios de esta gasolinera.' };
  if (ev && ev.avg != null && ev.price != null) {
    const cts = fmt(round(Math.abs(ev.price - ev.avg) * 100, 1), 1).replace(/,0$/, '');
    if (ev.cheap) return { level: 'good', title: 'ECHA AHORA', reason: `${name} está a ${fmt(ev.price)} €, en su mínimo de los últimos 30 días.${topPart}` };
    if (ev.price > ev.avg) return { level: 'bad', title: 'MEJOR ESPERA', reason: `${name} está a ${fmt(ev.price)} €, ${cts} cts por encima de su media de 30 días (${fmt(ev.avg)} €). Suele bajar en los próximos días.` };
    return { level: 'warn', title: 'PUEDES ESPERAR', reason: `${name} está a ${fmt(ev.price)} €, ${cts} cts por debajo de su media de 30 días, pero no en su mínimo (${fmt(ev.min)} €). Si tienes prisa puedes echar; si no, quizá baje algo más.${topPart}` };
  }
  if (historyDays >= 2 && tr) {
    if (tr.diff > 0) return { level: 'bad', title: 'MEJOR ESPERA', reason: `${name} subió respecto al último dato. Si puedes, espera a que baje.` };
    if (tr.diff < 0) return { level: 'good', title: 'BUEN MOMENTO', reason: `${name} bajó respecto al último dato.${topPart}` };
    return { level: 'warn', title: 'PRECIO ESTABLE', reason: 'Sin cambios respecto al último dato. Faltan días de histórico para un veredicto fiable.' };
  }
  return { level: 'warn', title: 'PUEDES ESPERAR', reason: 'Solo tenemos un día de datos. Pronto podremos darte un veredicto más completo.' };
}

export function carConfig(profile) {
  const c = profile?.car || {};
  return {
    initialKm: Number(c.initialKm) >= 0 ? Number(c.initialKm) || 0 : 0,
    consumo: Number(c.consumo) > 0 ? Number(c.consumo) : 6,
    tank: Number(c.tank) > 0 ? Number(c.tank) : 45,
  };
}

/** Precio de un carburante en una fecha (o el último conocido anterior). */
export function priceOn(rows, k, date) {
  let best = null;
  for (const r of rows) { if (r.date <= date && r[k] != null) best = r; else if (r.date > date) break; }
  return best ? best[k] : null;
}

/** Km estimados: último km conocido (hasta esa fecha) + litros / consumo. */
export function estimateKm(refills, car, date, liters) {
  let lastKm = car.initialKm;
  for (const r of [...refills].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (r.date <= date && r.km != null) lastKm = r.km;
  }
  return Math.round(lastKm + (liters * 100) / car.consumo);
}

export function withLiters(r) {
  return { ...r, liters: r.ppl > 0 ? round(r.eur / r.ppl, 2) : 0 };
}

/** Gasto del mes, últimos 30 días y "acierto" de cada repostaje frente a la
 *  media de las fechas cercanas (ventana centrada de ±21 días: en un mercado a
 *  la baja, comparar solo con el pasado haría que todo pareciese un ahorro). */
export function refillStats(refills, rowsFor, today) {
  const ms = monthStart(today), l30 = addDays(today, -30);
  const sum = (arr, f) => arr.reduce((a, r) => a + r[f], 0);
  const month = refills.filter(r => r.date >= ms);
  const last30 = refills.filter(r => r.date >= l30);
  const items = {};
  let total = 0;
  for (const r of refills) {
    const rows = rowsFor(r);
    const k = FK[r.type];
    const lo = addDays(r.date, -21), hi = addDays(r.date, 21);
    const vals = rows.filter(x => x.date >= lo && x.date <= hi && x[k] != null).map(x => x[k]);
    let avg = null, ahorro = null;
    if (vals.length >= 3) {
      avg = round(vals.reduce((a, b) => a + b, 0) / vals.length, 3);
      ahorro = round((avg - r.ppl) * r.liters, 2);
      total += ahorro;
    }
    items[r.id] = { avg, ahorro };
  }
  return { gastoMes: round(sum(month, 'eur'), 2), litrosMes: round(sum(month, 'liters'), 2), gasto30: round(sum(last30, 'eur'), 2), ahorroTotal: round(total, 2), items };
}

/** Cuánto ahorras por repostar donde repostas frente a la media de tus otras
 *  gasolineras ESE MISMO DÍA. */
export function savingsVsOthers(refills, rowsById, mainId) {
  const ids = Object.keys(rowsById);
  if (ids.length < 2 || !refills.length) return null;
  const idx = {};
  for (const id of ids) for (const r of rowsById[id]) idx[id + '|' + r.date] = r;
  let total = 0, litros = 0, n = 0, best = null;
  for (const rf of refills) {
    const own = rf.station || mainId;
    const k = FK[rf.type];
    const others = ids.filter(id => id !== own).map(id => idx[id + '|' + rf.date]?.[k]).filter(v => v != null);
    if (!others.length) continue;
    const media = others.reduce((a, b) => a + b, 0) / others.length;
    const dif = (media - rf.ppl) * rf.liters;
    total += dif; litros += rf.liters; n++;
    if (!best || dif > best.ahorro) best = { fecha: rf.date, ahorro: dif, media, pagado: rf.ppl };
  }
  if (!n) return null;
  return { total: round(total, 2), repostajes: n, litros: round(litros, 1), ctsPorLitro: litros > 0 ? round((total / litros) * 100, 1) : 0, mejor: best };
}

export function spendSummary(refills, today) {
  const list = [...refills].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (list.length < 2) return null;
  const total = list.reduce((a, r) => a + r.eur, 0);
  const dias = daysBetween(list[0].date, today);
  if (dias < 1) return null;
  const porDia = total / dias;
  return { total: round(total, 2), desde: list[0].date, dias, porMes: round(porDia * 30.44, 2), porAno: round(porDia * 365, 2), repostajes: list.length };
}

/** Combustible que queda, partiendo de los litros que REALMENTE compraste la
 *  última vez y del ritmo de consumo deducido del propio historial. */
export function fuelEstimate(refills, car, fuel, today) {
  const list = refills.filter(r => r.type === fuel && r.liters > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (list.length < 2) return null;
  const first = list[0].date, last = list[list.length - 1].date;
  const span = daysBetween(first, last);
  if (span < 1) return null;
  let previos = 0;
  for (let i = 0; i < list.length - 1; i++) previos += list[i].liters;
  const lDia = previos / span;
  if (lDia <= 0.01) return null;
  const comprados = Math.min(list[list.length - 1].liters, car.tank);
  const desde = Math.max(0, daysBetween(last, today));
  const rest = Math.max(0, comprados - desde * lDia);
  const diasRest = rest / lDia;
  return {
    litros: round(rest, 1),
    km: Math.round((rest * 100) / car.consumo),
    dias: round(diasRest, 1),
    fechaAgota: addDays(today, Math.floor(diasRest)),
    kmDia: Math.round((lDia * 100) / car.consumo),
    ultimaFecha: last,
    ultimosLitros: round(list[list.length - 1].liters, 2),
    pct: Math.round(comprados > 0 ? Math.min(100, Math.max(0, (rest / comprados) * 100)) : 0),
  };
}

/** Posición de la gasolinera principal entre las que sigues (por precio actual). */
export function ranking(latestById, k, mainId) {
  const valid = Object.entries(latestById).filter(([, e]) => e && e[k] != null).sort((a, b) => a[1][k] - b[1][k]);
  const pos = valid.findIndex(([id]) => id === mainId) + 1;
  return { valid, pos, n: valid.length };
}
