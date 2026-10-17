// Panel principal: veredicto, precios, evolución, comparativa y repostajes.
import { S, panelModel, navHtml, errMsg, reloadRefills } from '../store.js';
import { esc, fmt, fmtFecha, fmtInt, todayISO, toast, confirmDialog, parseNum, titleCase, niceName, $, $$, round } from '../util.js';
import { icon } from '../icons.js';
import * as A from '../analytics.js';
import { historySvg, multiSvg, colorMap, initTooltips, hideTip } from '../charts.js';

const ls = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
};
let M = null;          // modelo actual
let editId = null;     // repostaje en edición

export function renderPanel(root) {
  M = panelModel();
  document.title = M.last && M.last[A.FK[M.myFuel]] != null
    ? `${fmt(M.last[A.FK[M.myFuel]])} € · ${M.myFuel === 'Diesel' ? 'diésel' : '95'} · ${niceName(M.mainSt?.name)}`
    : 'Precios Gasolineras';
  document.body.className = 'v-' + M.verdict.level;
  root.innerHTML = navHtml('panel') + hero() + strip() + `<main><div class="wrap">
    ${pricesSection()}${historySection()}${weekdaySection()}${refillsSection()}${footer()}
  </div></main>`;
  initTooltips();
  bind(root);
}

// ---------------------------------------------------------------------------
function hero() {
  const v = M.verdict, st = M.mainSt || {};
  const fecha = S.live?.fecha ? S.live.fecha.slice(0, 16) : (M.last ? fmtFecha(M.last.date) : '—');
  return `<section class="vhero amb" id="resumen">
    <span class="badge"><span class="badge-dot ${v.level}"></span>Datos oficiales del ${esc(fecha)} · MITECO</span>
    <h1 class="hero-title ${v.level}">${esc(v.title)}</h1>
    <p class="hero-sub">${esc(v.reason)}</p>
    <div class="hero-station">${icon('pin', 13)}${esc(niceName(st.name))} · ${esc(titleCase(st.addr || ''))} · ${esc(st.mun || '')}</div>
    <div class="hero-cta">
      <a class="btn-grad" href="#/" data-goto="repostajes">Anotar repostaje</a>
      <a class="btn-ghost" href="#/" data-goto="comparativa">Ver comparativa</a>
    </div>
  </section>`;
}

function strip() {
  const p95 = M.last?.g != null ? fmt(M.last.g) + ' €' : '—';
  const pDi = M.last?.d != null ? fmt(M.last.d) + ' €' : '—';
  const rk = M.myFuel === 'Diesel' ? M.rDi : M.r95;
  const pos = rk.pos > 0 && rk.n > 1 ? `${rk.pos}º de ${rk.n}` : '—';
  const ah = M.stats.ahorroTotal;
  const ahTxt = !S.refills.length ? '—' : (ah > 0 ? '+' : '') + fmt(ah, 2) + ' €';
  return `<div class="strip"><div class="strip-in">
    <div><div class="sv price-gas">${p95}</div><div class="sk">Gasolina 95 · hoy</div></div>
    <div><div class="sv price-diesel">${pDi}</div><div class="sk">Diésel · hoy</div></div>
    <div><div class="sv">${pos}</div><div class="sk">Posición en ${esc(M.placeShort)}</div></div>
    <div><div class="sv ${ah < 0 ? 'change-neg' : 'change-pos'}">${ahTxt}</div><div class="sk">Ahorro acumulado</div></div>
  </div></div>`;
}

// ---------------------------------------------------------------------------
function trendHtml(t) {
  if (!t) return '<span class="trend trend-flat">—</span>';
  const ref = t.gapDays > 1 ? `vs hace ${t.gapDays} días` : 'vs ayer';
  if (t.diff < 0) return `<span class="trend trend-down">&#9660; ${fmt(Math.abs(t.diff), 1)} cts ${ref}</span>`;
  if (t.diff > 0) return `<span class="trend trend-up">&#9650; ${fmt(t.diff, 1)} cts ${ref}</span>`;
  return `<span class="trend trend-flat">= sin cambios ${ref}</span>`;
}

function thermo(range, cur, color) {
  let mx = range.max; const mn = range.min;
  if (mx <= mn) mx = mn + 0.05;
  const pct = Math.min(100, Math.max(0, ((cur - mn) / (mx - mn)) * 100));
  const glow = pct <= 33 ? '52,211,153' : pct <= 66 ? '251,191,36' : '248,113,113';
  return `<div class="thermo"><div class="thermo-bar"><div class="thermo-marker" style="left:${pct.toFixed(2)}%;background:${color};box-shadow:0 0 0 2px rgba(255,255,255,.4),0 0 14px 4px rgba(${glow},.65)"></div></div></div>`;
}

function priceCard(fuel) {
  const k = A.FK[fuel], mine = fuel === M.myFuel;
  const price = M.last?.[k];
  const ev = k === 'g' ? M.ev95 : M.evDi;
  const tr = k === 'g' ? M.tr95 : M.trDi;
  const st = A.priceState(ev);
  const color = k === 'g' ? '#38bdf8' : '#fb923c';
  const range = A.priceRange(M.rows, k);
  let th = '<div class="thermo-msg muted">Con más días de datos se mostrará el rango de precios.</div>';
  if (range && price != null && range.count >= 2) {
    th = thermo(range, price, color) + `<div class="thermo-legend"><span>Mín ${fmt(range.min)} € · ${fmtFecha(range.minDate)}</span><span>Máx ${fmt(range.max)} € · ${fmtFecha(range.maxDate)}</span></div>
      <div class="thermo-msg">A <b>${fmt(round((price - range.min) * 100, 1), 1)} cts</b> del mínimo · a <b>${fmt(round((range.max - price) * 100, 1), 1)} cts</b> del máximo del histórico</div>`;
  }
  const lt = A.linearTrend(M.rows, k, M.today, 14);
  const ltHtml = lt ? `<div class="trendline ${lt.dir}">${lt.dir === 'down' ? '↘' : lt.dir === 'up' ? '↗' : '→'} Últimas 2 sem: ${
    lt.dir === 'down' ? `bajando ${fmt(Math.abs(lt.cpw), 1)} cts/semana` : lt.dir === 'up' ? `subiendo ${fmt(lt.cpw, 1)} cts/semana` : 'sin tendencia clara'}</div>` : '';
  return `<div class="card stat hero ${k === 'g' ? 'gas' : 'diesel'} ${mine ? 'mine' : 'other'} ${st ? 'glow ' + st.cls : ''}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
      <div><div class="label">${A.FUEL_NAME[fuel]}${mine ? ' · tu coche' : ''}</div>
        <div class="value ${k === 'g' ? 'price-gas' : 'price-diesel'}">${price != null ? fmt(price) : 'n/d'}<span class="unit"> €/L</span></div>
        ${st ? `<div class="state-note ${st.cls}">${st.txt}</div>` : ''}</div>
      <div style="text-align:right">${trendHtml(tr)}</div>
    </div>
    ${th}${ltHtml}
    <div class="searchbar"><form data-search="${k}">
      <div style="flex:1"><label for="sb-${k}">¿Cuándo estuvo a este precio?</label><input id="sb-${k}" inputmode="decimal" placeholder="ej: 1,30" autocomplete="off"></div>
      <button type="submit">Buscar</button></form></div>
  </div>`;
}

function pricesSection() {
  const order = M.myFuel === 'Diesel' ? ['Diesel', 'Gas95'] : ['Gas95', 'Diesel'];
  const st = M.mainSt || {};
  return `<div class="sec-head" id="precios"><div class="kicker">${icon('surtidor', 14)}Precios de hoy</div>
    <h2>Gasolina 95 y Diésel al detalle</h2>
    <div class="lead">${esc(niceName(st.name))} · ${esc(titleCase(st.addr || ''))} (${esc(st.mun || '')})</div></div>
    <div class="grid grid-precios">${order.map(priceCard).join('')}</div>`;
}

// ---------------------------------------------------------------------------
const RANGES = [['30', '30 días'], ['90', '90 días'], ['all', 'Todo']];
function tabs(dim, opts, cur, label) {
  return `<div class="range-tabs" data-dim="${dim}" role="tablist" aria-label="${label}">${opts.map(([v, t]) =>
    `<button type="button" class="rt${v === cur ? ' active' : ''}" role="tab" aria-selected="${v === cur}" data-val="${v}">${t}</button>`).join('')}</div>`;
}
const days = v => (v === 'all' ? 0 : Number(v));

/** Ancho lógico de las gráficas: en pantallas pequeñas se dibujan a su tamaño
 *  real (si no, un SVG de 880 px encogido deja el texto ilegible). */
export function chartWidth() {
  const w = innerWidth;
  return w >= 700 ? 880 : Math.max(300, Math.min(880, w - (w < 620 ? 66 : 100)));
}

function historyChart() {
  const r = ls.get('pg-rango', '30');
  const mainRefills = S.refills.filter(x => !x.station || x.station === M.main);
  return historySvg(M.rows, mainRefills, days(r), M.today, M.myFuel, chartWidth());
}

function historySection() {
  const r = ls.get('pg-rango', '30');
  const n = M.rows.length;
  return `<div class="sec-head" id="historico"><div class="kicker">${icon('grafico', 14)}Tendencias</div>
    <h2>Evolución de precios</h2>
    <div class="lead">Histórico de tu gasolinera y comparativa con las demás que sigues. Pulsa en los puntos para ver el detalle.</div></div>
    <div class="card"><h3>Histórico de ${esc(niceName(M.mainSt?.name))}</h3>
      ${tabs('hist', RANGES.map(([v, t]) => [v, v === 'all' ? `Todo (${n} d)` : t]), r, 'Rango del histórico')}
      <div class="chart-box" id="histChart">${historyChart()}</div>
      <div class="chart-hint">Pasa el cursor o toca cualquier día para ver los dos precios. La línea punteada marca el precio de hoy.</div></div>
    ${comparisonCard()}`;
}

function comparisonChart() {
  const [f, r] = ls.get('pg-comp', (M.myFuel === 'Diesel' ? 'd' : 'g') + '|30').split('|');
  return multiSvg(M.rowsById, f === 'd' ? 'd' : 'g', M.main, colorMap(M.ids, M.main), M.names, days(r || '30'), M.today, chartWidth());
}

// Al girar el móvil o cambiar el tamaño de la ventana, se redibujan a su medida
let lastW = chartWidth();
addEventListener('resize', () => {
  const w = chartWidth();
  if (w === lastW || !M || !document.getElementById('histChart')) return;
  lastW = w;
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    const h = document.getElementById('histChart'), c = document.getElementById('compChart');
    if (h) h.innerHTML = historyChart();
    if (c) c.innerHTML = comparisonChart();
  }, 150);
});
let resizeT = null;

function comparisonCard() {
  if (M.ids.length < 2) {
    return `<div class="card empty" style="margin-top:16px"><h3>${icon('ranking', 14)}Comparativa</h3>
      <p>Añade otras gasolineras de tu zona y verás aquí cómo evoluciona cada una frente a la tuya.</p>
      <a class="btn btn-primary" href="#/gasolineras">Añadir gasolineras</a></div>`;
  }
  const [f, r] = ls.get('pg-comp', (M.myFuel === 'Diesel' ? 'd' : 'g') + '|30').split('|');
  const colors = colorMap(M.ids, M.main);
  const legend = [M.main, ...M.ids.filter(i => i !== M.main).sort((a, b) => Number(a) - Number(b))].map(id =>
    `<span class="${id === M.main ? 'me' : ''}"><i style="background:${colors[id]}"></i>${esc(M.names[id])}</span>`).join('');
  return `<div class="card" style="margin-top:16px"><h3>Comparativa con tus otras gasolineras</h3>
    <div class="chart-toolbar">${tabs('cfuel', [['g', 'Gasolina 95'], ['d', 'Diésel']], f, 'Carburante')}${tabs('crange', RANGES, r || '30', 'Rango de fechas')}</div>
    <div class="chart-box" id="compChart">${comparisonChart()}</div>
    <div class="legend">${legend}</div>
    <div class="chart-hint">Toca un día para ver todas las gasolineras ordenadas por precio, o una línea para identificarla.${M.histPending ? ' Algunas gasolineras recién añadidas aún están completando su histórico de un año.' : ''}</div></div>`;
}

// ---------------------------------------------------------------------------
function rankingCard(fuel) {
  const k = A.FK[fuel], rk = k === 'g' ? M.r95 : M.rDi;
  const head = `<div class="label" style="font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;font-weight:600">${A.FUEL_NAME[fuel]} en ${esc(M.placeShort)}</div>`;
  if (!rk.pos) return `<div class="card ranking-card">${head}<div class="sub-line">Sin datos de hoy</div></div>`;
  const mine = rk.valid[rk.pos - 1][1][k];
  const nm = niceName(M.mainSt?.name);
  const glow = rk.pos === 1 ? 'glow g-good' : rk.pos === 2 ? 'glow g-warn' : 'glow g-bad';
  if (rk.pos === 1) {
    const sig = rk.n > 1 ? fmt(rk.valid[1][1][k]) + ' €/L' : '—';
    return `<div class="card ranking-card ${glow}">${head}<div class="big" style="color:var(--success)">Sí, es la más barata</div>
      <div class="sub-line">${esc(nm)}: <b>${fmt(mine)} €/L</b> · siguiente: ${sig}</div></div>`;
  }
  const [cid, ce] = rk.valid[0];
  return `<div class="card ranking-card ${glow}">${head}<div class="big ${k === 'g' ? 'price-gas' : 'price-diesel'}">Puesto ${rk.pos} de ${rk.n}</div>
    <div class="sub-line">${esc(nm)}: <b>${fmt(mine)} €/L</b></div>
    <div class="sub-line">Más barata: <b>${esc(M.names[cid])}</b> · ${fmt(ce[k])} €/L</div>
    <div class="sub-line change-neg" style="margin-top:4px">+${fmt(round((mine - ce[k]) * 100, 1), 1)} cts/L más cara</div></div>`;
}

function weekdaySection() {
  let rank = '';
  if (M.ids.length >= 2) {
    rank = `<div class="sec-head" id="comparativa"><div class="kicker">${icon('ranking', 14)}Comparativa local</div>
      <h2>¿Es ${esc(niceName(M.mainSt?.name))} la más barata ${esc(M.placeTxt)}?</h2>
      <div class="lead">Comparamos el precio de hoy con todas las gasolineras que sigues.</div></div>
      <div class="grid grid-2">${['Gas95', 'Diesel'].map(rankingCard).join('')}</div>`;
  } else {
    rank = '<div id="comparativa"></div>';
  }
  const w95 = A.weekdayStats(M.rows, 'g'), wDi = A.weekdayStats(M.rows, 'd');
  let wk = '';
  if (w95 || wDi) {
    wk = `<div class="section-title">Día más barato de la semana</div><div class="grid grid-2">${
      [[w95, 'Gasolina 95', 'var(--gas)'], [wDi, 'Diésel', 'var(--diesel)']].filter(x => x[0]).map(([s, t, c]) =>
        `<div class="card"><h3 style="color:${c}">${t}</h3>${s.map((d, i) =>
          `<div class="weekday-row ${i === 0 ? 'best' : i === s.length - 1 ? 'worst' : ''}"><span class="num">${i + 1}º</span><span class="name">${d.day}</span><span class="price">${fmt(d.avg)} €/L</span></div>`).join('')}</div>`).join('')}</div>`;
  }
  return rank + wk;
}

// ---------------------------------------------------------------------------
function refillsSection() {
  const st = M.stats, est = M.estimate, vs = M.vsOthers, sp = M.spend;
  let top = '';
  let vsCard = '';
  if (vs) {
    const cls = vs.total >= 0 ? 'change-pos' : 'change-neg';
    const cpl = vs.ctsPorLitro >= 0 ? `${fmt(vs.ctsPorLitro, 1)} cts/L más barato` : `${fmt(Math.abs(vs.ctsPorLitro), 1)} cts/L más caro`;
    vsCard = `<div class="card stat glow ${vs.total >= 0 ? 'g-good' : 'g-bad'}"><div class="label">${icon('balanza', 13)}Por repostar donde repostas</div>
      <div class="value ${cls}">${vs.total >= 0 ? '+' : ''}${fmt(vs.total, 2)} €</div>
      <div class="sub">frente a la media de tus otras gasolineras · ${cpl} · ${vs.repostajes} repostajes comparados</div></div>`;
  }
  if (est) {
    const pc = est.pct, bar = pc <= 20 ? 'low' : pc <= 45 ? 'mid' : 'ok';
    const glow = bar === 'ok' ? 'g-good' : bar === 'mid' ? 'g-warn' : 'g-bad';
    const dTxt = est.dias <= 0 ? 'Podrías estar en reserva' : est.dias < 1 ? 'Menos de 1 día' : est.dias < 2 ? '~1 día' : `~${Math.round(est.dias)} días`;
    top = `<div class="grid grid-2"><div class="card stat glow ${glow}"><div class="label">${icon('gota', 13)}Combustible estimado</div>
      <div class="value ${M.myFuel === 'Diesel' ? 'price-diesel' : 'price-gas'}" style="font-size:38px">${fmt(est.litros, 1)}<span class="unit"> L</span> <span style="color:var(--muted);font-size:17px;font-weight:600">· ${fmtInt(est.km)} km</span></div>
      <div class="tankbar"><div class="tankfill ${bar}" style="width:${pc}%"></div></div>
      <div class="sub">Te queda para <b style="color:var(--text)">${dTxt}</b> (hasta el ${fmtFecha(est.fechaAgota, true)}) · ritmo ${est.kmDia} km/día</div>
      <div class="sub" style="margin-top:6px;font-size:11.5px;opacity:.75">Estimado con los litros que compraste y tu ritmo habitual; no lee el depósito real.</div></div>${vsCard}</div>`;
  } else if (vsCard) top = `<div class="grid grid-2">${vsCard}</div>`;

  const ah = st.ahorroTotal;
  const chips = [
    `<div class="chip"><span class="k">Gasto este mes</span><span class="v">${fmt(st.gastoMes, 2)} €</span><span class="s">${fmt(st.litrosMes, 2)} L</span></div>`,
    `<div class="chip"><span class="k">Últimos 30 días</span><span class="v">${fmt(st.gasto30, 2)} €</span></div>`,
    `<div class="chip"><span class="k">Acierto vs media</span><span class="v ${ah >= 0 ? 'change-pos' : 'change-neg'}">${ah >= 0 ? '+' + fmt(ah, 2) + ' € ahorrados' : fmt(ah, 2) + ' € de más'}</span></div>`,
  ];
  if (sp) {
    chips.push(`<div class="chip"><span class="k">Gasto total</span><span class="v">${fmt(sp.total, 2)} €</span><span class="s">${sp.repostajes} repostajes desde el ${fmtFecha(sp.desde)}</span></div>`);
    chips.push(`<div class="chip"><span class="k">Ritmo de gasto</span><span class="v">${fmt(sp.porMes, 0)} €/mes</span><span class="s">~${fmt(sp.porAno, 0)} € al año</span></div>`);
  }
  if (est) chips.push(`<div class="chip"><span class="k">Último repostaje</span><span class="v">${fmt(est.ultimosLitros, 1)} L</span><span class="s">el ${fmtFecha(est.ultimaFecha)}</span></div>`);

  return `<div class="sec-head" id="repostajes"><div class="kicker">${icon('calendario', 14)}Tu cuaderno de a bordo</div>
    <h2>Tus repostajes</h2><div class="lead">Anota cada repostaje y te diremos cuánto ahorras y cuánto combustible te queda.</div></div>
    ${top}<div class="chips">${chips.join('')}</div>
    <div class="card" id="refillFormCard" style="margin-bottom:16px">${refillForm()}</div>
    ${refillTable()}`;
}

function refillForm() {
  const ed = editId ? S.refills.find(r => r.id === editId) : null;
  const ids = M.ids;
  const station = ed?.station && M.sts[ed.station] ? ed.station : M.main;
  const type = ed?.type || M.myFuel;
  // Precio €/L: solo se rellena si lo escribiste a mano (si es el automático,
  // se deja vacío para que se recalcule si cambias la fecha o la gasolinera)
  let pplTxt = '';
  if (ed) {
    const auto = A.priceOn(M.rowsById[station] || M.rows, A.FK[ed.type], ed.date);
    if (auto == null || Math.abs(auto - ed.ppl) > 0.0005) pplTxt = fmt(ed.ppl);
  }
  const stSel = ids.length > 1 ? `<label class="field">Gasolinera<select name="station">${[M.main, ...ids.filter(i => i !== M.main)].map(id =>
    `<option value="${id}"${id === station ? ' selected' : ''}>${esc(M.names[id])}</option>`).join('')}</select></label>` : `<input type="hidden" name="station" value="${M.main}">`;
  return `<h3>${ed ? 'Editar repostaje' : 'Anotar repostaje'}</h3>
  <form id="refillForm" class="row" novalidate>
    <label class="field">Fecha<input type="date" name="date" value="${ed?.date || M.today}" max="${M.today}" required></label>
    ${stSel}
    <label class="field">Carburante<select name="type"><option value="Gas95"${type === 'Gas95' ? ' selected' : ''}>Gasolina 95</option><option value="Diesel"${type === 'Diesel' ? ' selected' : ''}>Diésel</option></select></label>
    <label class="field">Importe (€)<input type="text" inputmode="decimal" name="eur" value="${ed ? fmt(ed.eur, 2) : ''}" required style="width:110px" autocomplete="off">
      <span class="quick" role="group" aria-label="Importes rápidos">${[10, 20, 30, 40, 50].map(q => `<button type="button" class="qbtn" data-eur="${q}">${q}€</button>`).join('')}</span></label>
    <label class="field">Precio €/L<input type="text" inputmode="decimal" name="ppl" value="${pplTxt}" placeholder="auto" style="width:100px" autocomplete="off"></label>
    <label class="field">Kilómetros<input type="text" inputmode="numeric" name="km" value="${ed && !ed.kmEst && ed.km != null ? ed.km : ''}" placeholder="auto" style="width:120px" autocomplete="off"></label>
    <label class="field grow">Nota (opcional)<input type="text" name="notes" value="${esc(ed?.notes || '')}" maxlength="120"></label>
    <button type="submit" class="btn btn-primary">${ed ? 'Guardar cambios' : 'Anotar'}</button>
    ${ed ? '<button type="button" class="btn btn-soft" data-act="cancel-edit">Cancelar</button>' : ''}
  </form>
  <div class="form-hint" id="refillHint" aria-live="polite"></div>`;
}

function refillTable() {
  if (!S.refills.length) return '';
  const rows = [...S.refills].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map(r => {
    const it = M.stats.items[r.id];
    const ah = it && it.ahorro != null ? `<span class="${it.ahorro >= 0 ? 'change-pos' : 'change-neg'}">${it.ahorro >= 0 ? '+' : ''}${fmt(it.ahorro, 2)} €</span>` : '<span class="muted">—</span>';
    const km = r.km != null ? fmtInt(r.km) + (r.kmEst ? ' <span class="tag">est.</span>' : '') : '<span class="muted">—</span>';
    const where = M.ids.length > 1 && r.station && M.names[r.station] ? `<div class="small muted">${esc(M.names[r.station])}</div>` : '';
    return `<tr><td class="nowrap">${fmtFecha(r.date)}${where}</td><td>${r.type === 'Gas95' ? 'Gasolina 95' : 'Diésel'}</td>
      <td class="ta-r">${fmt(r.eur, 2)}</td><td class="ta-r">${fmt(r.liters, 2)}</td><td class="ta-r">${fmt(r.ppl)}</td>
      <td class="ta-r nowrap">${km}</td><td class="ta-r">${ah}</td><td>${r.notes ? esc(r.notes) : '<span class="muted">—</span>'}</td>
      <td class="nowrap"><button type="button" class="act" data-edit="${r.id}">Editar</button><button type="button" class="act del" data-del="${r.id}">Eliminar</button></td></tr>`;
  }).join('');
  return `<div class="card table-wrap"><table class="table"><thead><tr><th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col" class="ta-r">€</th>
    <th scope="col" class="ta-r">Litros</th><th scope="col" class="ta-r">€/L</th><th scope="col" class="ta-r">Km</th>
    <th scope="col" class="ta-r" title="Comparado con el precio medio de las fechas cercanas (±21 días)">Acierto</th><th scope="col">Nota</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function footer() {
  const lr = S.meta?.lastRun?.at ? new Date(S.meta.lastRun.at) : null;
  const when = lr ? lr.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  return `<div class="footer">Regla de aviso: precio ≤ mínimo de 30 días + 0,01 € y por debajo de la media.<br>
    Fuente: Ministerio para la Transición Ecológica (datos oficiales).${when ? ` Histórico actualizado el ${when}.` : ''}</div>`;
}

// ---------------------------------------------------------------------------
// Interacción
// ---------------------------------------------------------------------------
function formValues(form) {
  const fd = new FormData(form);
  return {
    date: String(fd.get('date') || ''), type: String(fd.get('type') || 'Gas95'), station: String(fd.get('station') || M.main),
    eur: parseNum(fd.get('eur')), ppl: parseNum(fd.get('ppl')), km: parseNum(fd.get('km')), notes: String(fd.get('notes') || '').trim().slice(0, 120),
  };
}

function autoPrice(v) {
  const rows = M.rowsById[v.station] || M.rows;
  return A.priceOn(rows, A.FK[v.type], v.date);
}

function updateHint(form) {
  const hint = $('#refillHint');
  if (!hint) return;
  const v = formValues(form);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) { hint.textContent = ''; return; }
  const auto = autoPrice(v);
  const ppl = v.ppl > 0 ? v.ppl : auto;
  const parts = [];
  if (!(v.ppl > 0)) parts.push(auto != null ? `Precio ese día en ${esc(M.names[v.station] || 'tu gasolinera')}: <b>${fmt(auto)} €/L</b>` : '<span style="color:var(--warning)">No tenemos el precio de ese día: escríbelo en «Precio €/L».</span>');
  if (ppl && v.eur > 0) {
    const l = round(v.eur / ppl, 2);
    parts.push(`<b>${fmt(l, 2)} L</b>`);
    if (!(v.km >= 0) && !editId) parts.push(`km estimados: <b>${fmtInt(A.estimateKm(S.refills, M.car, v.date, l))}</b>`);
  }
  hint.innerHTML = parts.join(' · ');
}

async function submitRefill(form) {
  const v = formValues(form);
  const err = m => toast(m, 'err');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return err('Pon una fecha válida.');
  if (v.date > M.today) return err('La fecha no puede ser futura.');
  if (!(v.eur > 0 && v.eur < 1000)) return err('Escribe el importe en euros (por ejemplo 40).');
  const ed = editId ? S.refills.find(r => r.id === editId) : null;
  let ppl = v.ppl;
  if (!(ppl > 0)) {
    const same = ed && ed.date === v.date && ed.type === v.type && (ed.station || M.main) === v.station;
    ppl = same ? ed.ppl : autoPrice(v);
  }
  if (!(ppl > 0.3 && ppl < 5)) return err('No tenemos el precio de ese día: escríbelo en «Precio €/L».');
  ppl = round(ppl, 3);
  const liters = round(v.eur / ppl, 2);
  const rec = { date: v.date, type: v.type, eur: round(v.eur, 2), ppl, station: v.station };
  if (v.notes) rec.notes = v.notes;
  if (v.km >= 0 && Number.isFinite(v.km)) { rec.km = Math.round(v.km); rec.kmEst = false; }
  else if (ed && ed.km != null) { rec.km = ed.km; rec.kmEst = !!ed.kmEst; }
  else { rec.km = A.estimateKm(S.refills.filter(r => r.id !== editId), M.car, v.date, liters); rec.kmEst = true; }
  rec.created = ed?.created || Date.now();
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    if (ed) await S.backend.updateRefill(S.user.uid, ed.id, rec);
    else await S.backend.addRefill(S.user.uid, rec);
    await reloadRefills();
    toast(ed ? 'Repostaje actualizado' : `Repostaje anotado: ${fmt(liters, 2)} L a ${fmt(ppl)} €/L`);
    editId = null;
    rerender('repostajes');
  } catch (e) { err(errMsg(e)); btn.disabled = false; }
}

function rerender(anchor) {
  const y = window.scrollY;
  renderPanel(document.getElementById('app'));
  if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, y);
}

export function refreshPanelLive() {
  // Llega el precio en vivo: se repinta sin perder la posición ni lo que se esté escribiendo
  const form = $('#refillForm');
  const typing = form && form.contains(document.activeElement);
  const sb = $('#syncBadge');
  if (typing) { if (sb) sb.className = 'sync' + (S.liveBusy ? ' on' : ''); return; }
  const y = scrollY;
  renderPanel(document.getElementById('app'));
  window.scrollTo(0, y);
}

function bind(root) {
  root.querySelectorAll('.range-tabs').forEach(grp => {
    grp.addEventListener('click', e => {
      const b = e.target.closest('.rt'); if (!b) return;
      grp.querySelectorAll('.rt').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
      const dim = grp.dataset.dim, val = b.dataset.val;
      if (dim === 'hist') { ls.set('pg-rango', val); $('#histChart').innerHTML = historyChart(); }
      else {
        const [f, r] = ls.get('pg-comp', (M.myFuel === 'Diesel' ? 'd' : 'g') + '|30').split('|');
        ls.set('pg-comp', dim === 'cfuel' ? `${val}|${r || '30'}` : `${f}|${val}`);
        $('#compChart').innerHTML = comparisonChart();
      }
      hideTip();
    });
    grp.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      const bs = $$('.rt', grp), i = bs.indexOf(document.activeElement);
      if (i < 0) return;
      const n = ev.key === 'ArrowRight' ? (i + 1) % bs.length : (i - 1 + bs.length) % bs.length;
      bs[n].focus(); bs[n].click(); ev.preventDefault();
    });
  });
  root.querySelectorAll('form[data-search]').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    const k = f.dataset.search, t = parseNum(f.querySelector('input').value);
    const fuelName = k === 'g' ? 'gasolina 95' : 'diésel';
    if (!(t > 0)) return toast('Escribe un precio, por ejemplo 1,30', 'err');
    const r = A.findPrice(M.rows, k, t);
    if (!r) return toast(`Aún no hay histórico de ${fuelName}.`, 'err');
    if (r.exact) return toast(`Sí: el ${fmtFecha(r.date)} la ${fuelName} estuvo a ${fmt(r.price)} €/L.`, 'good', 7000);
    const dir = r.diffCents > 0 ? `${fmt(r.diffCents, 1)} cts por encima` : `${fmt(Math.abs(r.diffCents), 1)} cts por debajo`;
    toast(`No ha estado a ${fmt(t)} € en el histórico. Lo más cercano: <b>${fmt(r.price)} €/L</b> el ${fmtFecha(r.date)} (${dir}).`, 'info', 8000);
  }));
  if ($('#refillForm')) bindFormOnly();
  // Delegado en <main> (se recrea en cada repintado: así no se acumulan oyentes)
  root.querySelector('main').addEventListener('click', async e => {
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      editId = ed.dataset.edit;
      $('#refillFormCard').innerHTML = refillForm();
      bindFormOnly();
      $('#refillFormCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (e.target.closest('[data-act="cancel-edit"]')) { editId = null; $('#refillFormCard').innerHTML = refillForm(); bindFormOnly(); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const r = S.refills.find(x => x.id === del.dataset.del);
      if (!r) return;
      const ok = await confirmDialog({ title: '¿Eliminar este repostaje?', text: `${fmtFecha(r.date)} · ${fmt(r.eur, 2)} € de ${r.type === 'Gas95' ? 'gasolina 95' : 'diésel'}. No se puede deshacer.`, ok: 'Eliminar', danger: true });
      if (!ok) return;
      try {
        await S.backend.deleteRefill(S.user.uid, r.id);
        await reloadRefills();
        if (editId === r.id) editId = null;
        toast('Repostaje eliminado');
        rerender('repostajes');
      } catch (er) { toast(errMsg(er), 'err'); }
    }
  });
}

function bindFormOnly() {
  const form = $('#refillForm');
  form.addEventListener('submit', e => { e.preventDefault(); submitRefill(form); });
  form.addEventListener('input', () => updateHint(form));
  form.addEventListener('change', () => updateHint(form));
  form.querySelectorAll('.qbtn').forEach(b => b.addEventListener('click', () => { form.eur.value = b.dataset.eur; form.eur.focus(); updateHint(form); }));
  updateHint(form);
}

export function resetPanelState() { editId = null; }
export { todayISO };
