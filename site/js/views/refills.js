// Repostajes: resumen, lista por meses y formulario rápido (hoja inferior).
import { S, model, shell, errMsg, reloadRefills } from '../store.js';
import { esc, fmt, fmtFecha, fmtInt, toast, confirmDialog, openSheet, parseNum, round, niceName, $ } from '../util.js';
import { icon } from '../icons.js';
import * as A from '../analytics.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const signed = (v, dec = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), dec)}`;

export function renderRefills(root) {
  const M = model();
  document.title = 'Repostajes · Precios Gasolineras';
  root.innerHTML = shell('repostajes', `<main class="page">${body(M)}</main>`);
  root.querySelector('main').addEventListener('click', e => {
    if (e.target.closest('[data-act="new"]')) return openRefillSheet(null, () => renderRefills(root));
    const row = e.target.closest('[data-edit]');
    if (row) openRefillSheet(row.dataset.edit, () => renderRefills(root));
  });
}

function body(M) {
  const head = `<div class="page-head"><h1>Repostajes</h1>${S.refills.length ? `<button type="button" class="btn primary sm" data-act="new">${icon('mas', 18)}Anotar</button>` : ''}</div>`;
  if (!S.refills.length) {
    return head + `<div class="card empty"><h2>Anota tu primer repostaje</h2><p>Te diremos cuánto gastas al mes y si aciertas al elegir el momento.</p>
      <button type="button" class="btn primary" data-act="new">${icon('mas', 18)}Anotar repostaje</button></div>`;
  }
  const st = M.stats, sp = M.spend, vs = M.vsOthers;
  const metrics = `<div class="metrics">
    <div class="metric"><div class="k">Este mes</div><div class="v">${fmt(st.gastoMes, 0)} €</div><div class="s">${fmt(st.litrosMes, 0)} L</div></div>
    <div class="metric"><div class="k">Al mes</div><div class="v">${sp ? fmt(sp.porMes, 0) + ' €' : '—'}</div><div class="s">${sp ? '~' + fmtInt(sp.porAno) + ' € al año' : 'pocos datos'}</div></div>
    <div class="metric"><div class="k">Acierto</div><div class="v ${st.ahorroTotal >= 0 ? 'good' : 'bad'}">${signed(st.ahorroTotal)} €</div><div class="s">vs. precio medio</div></div>
  </div>`;
  const vsCard = vs && Math.abs(vs.ctsPorLitro) >= 0.5 ? `<div class="card" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:12px">
      <div><div class="small muted">Repostando en ${esc(niceName(M.mainSt?.name))}</div>
      <div style="font-weight:600">${vs.ctsPorLitro >= 0 ? `${fmt(vs.ctsPorLitro, 1)} cts/L más barato` : `${fmt(-vs.ctsPorLitro, 1)} cts/L más caro`} que tus otras gasolineras</div></div>
      <div class="${vs.total >= 0 ? 'good' : 'bad'}" style="font-weight:650;font-size:18px;white-space:nowrap">${signed(vs.total, 0)} €</div></div>` : '';

  const groups = new Map();
  for (const r of [...S.refills].reverse()) {
    const key = r.date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const multi = M.ids.length > 1;
  const list = [...groups.entries()].map(([ym, items]) => {
    const total = items.reduce((a, r) => a + r.eur, 0);
    const rows = items.map(r => {
      const it = st.items[r.id];
      const where = multi && r.station && M.names[r.station] ? M.names[r.station] : '';
      const sub = [where, r.notes].filter(Boolean).join(' · ');
      return `<div class="row tap" data-edit="${r.id}" role="button" tabindex="0" aria-label="Editar repostaje del ${fmtFecha(r.date)}">
        <div class="rf-date"><b>${Number(r.date.slice(8, 10))}</b><span>${MES3[Number(r.date.slice(5, 7)) - 1]}</span></div>
        <div class="main"><div class="name"><span>${fmt(r.liters, 1)} L a ${fmt(r.ppl)}</span>${r.type === 'Diesel' && M.myFuel !== 'Diesel' ? '<span class="tag">Diésel</span>' : r.type === 'Gas95' && M.myFuel === 'Diesel' ? '<span class="tag">95</span>' : ''}</div>
          ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
        <div class="end"><div class="price">${fmt(r.eur, 2)} €</div>${it && it.ahorro != null ? `<div class="xs ${it.ahorro >= 0 ? 'good' : 'bad'}">${signed(it.ahorro)} €</div>` : ''}</div>
      </div>`;
    }).join('');
    return `<div class="month"><span>${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}</span><span>${fmt(total, 2)} €</span></div>
      <div class="card" style="padding-top:0;padding-bottom:0"><div class="rows">${rows}</div></div>`;
  }).join('');
  return head + metrics + vsCard + list;
}

// ---------------------------------------------------------------------------
// Formulario rápido
// ---------------------------------------------------------------------------
export function openRefillSheet(editId, onDone) {
  const M = model();
  const ed = editId ? S.refills.find(r => r.id === editId) : null;
  const station = ed?.station && M.sts[ed.station] ? ed.station : M.main;
  const type = ed?.type || M.myFuel;
  const date = ed?.date || M.today;
  const rowsOf = id => M.rowsById[id] || M.rows;
  const autoPpl = (st, t, d) => A.priceOn(rowsOf(st), A.FK[t], d);
  let pplTxt = '';
  if (ed) { const a = autoPpl(station, ed.type, ed.date); if (a == null || Math.abs(a - ed.ppl) > 0.0005) pplTxt = fmt(ed.ppl); }
  const kmTxt = ed && !ed.kmEst && ed.km != null ? String(ed.km) : '';
  const stations = [M.main, ...M.ids.filter(i => i !== M.main)];
  const open = !!(pplTxt || kmTxt || ed?.notes);

  const s = openSheet(`<div class="sheet-head"><h2>${ed ? 'Editar repostaje' : 'Anotar repostaje'}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${icon('x', 20)}</button></div>
    <form id="rfForm" class="form" novalidate autocomplete="off">
      <div>
        <label class="amount"><input name="eur" inputmode="decimal" placeholder="0" value="${ed ? fmt(ed.eur, 2) : ''}" aria-label="Importe en euros"><span>€</span></label>
        <div class="chips" role="group" aria-label="Importes rápidos">${[10, 20, 30, 40, 50].map(q => `<button type="button" class="chip" data-eur="${q}">${q} €</button>`).join('')}</div>
      </div>
      <div class="grid2">
        <label class="field">Fecha<input class="input" type="date" name="date" value="${date}" max="${M.today}" required></label>
        <label class="field">Carburante<select class="input" name="type"><option value="Gas95"${type === 'Gas95' ? ' selected' : ''}>Gasolina 95</option><option value="Diesel"${type === 'Diesel' ? ' selected' : ''}>Diésel</option></select></label>
      </div>
      ${stations.length > 1 ? `<label class="field">Gasolinera<select class="input" name="station">${stations.map(id => `<option value="${id}"${id === station ? ' selected' : ''}>${esc(M.names[id])}</option>`).join('')}</select></label>` : `<input type="hidden" name="station" value="${M.main}">`}
      <details class="more"${open ? ' open' : ''}><summary>${icon('chevron', 18)}Más detalles</summary>
        <div class="form">
          <div class="grid2">
            <label class="field">Precio €/L<input class="input" name="ppl" inputmode="decimal" value="${pplTxt}"></label>
            <label class="field">Kilómetros<input class="input" name="km" inputmode="numeric" value="${kmTxt}" placeholder="automático"></label>
          </div>
          <label class="field">Nota<input class="input" name="notes" maxlength="120" value="${esc(ed?.notes || '')}"></label>
        </div>
      </details>
      <p class="calc" id="rfCalc" aria-live="polite"></p>
      <div class="acts" style="margin-top:0">
        ${ed ? `<button type="button" class="btn danger" data-act="delete" aria-label="Eliminar">${icon('basura', 18)}</button>` : ''}
        <button type="submit" class="btn primary">Guardar</button>
      </div>
    </form>`, { label: ed ? 'Editar repostaje' : 'Anotar repostaje' });

  const f = s.el.querySelector('#rfForm');
  const vals = () => ({
    date: f.date.value, type: f.type.value, station: f.station.value,
    eur: parseNum(f.eur.value), ppl: parseNum(f.ppl.value), km: parseNum(f.km.value), notes: f.notes.value.trim().slice(0, 120),
  });
  const update = () => {
    const v = vals();
    const auto = /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? autoPpl(v.station, v.type, v.date) : null;
    f.ppl.placeholder = auto != null ? fmt(auto) : 'precio';
    const ppl = v.ppl > 0 ? v.ppl : (ed && !f.ppl.value && ed.date === v.date && ed.type === v.type && (ed.station || M.main) === v.station ? ed.ppl : auto);
    const calc = s.el.querySelector('#rfCalc');
    if (ppl == null) { calc.innerHTML = '<span class="warn">No tenemos el precio de ese día: escríbelo en «Más detalles».</span>'; return; }
    calc.textContent = v.eur > 0 ? `${fmt(round(v.eur / ppl, 2), 2)} litros a ${fmt(ppl)} €/L` : `Precio ese día: ${fmt(ppl)} €/L`;
    s.el.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', Number(c.dataset.eur) === v.eur));
  };
  // El importe se centra con su euro: el campo crece con lo que escribes
  const fit = () => { f.eur.style.width = `${Math.max(1, (f.eur.value || '0').length) * 0.62 + 0.15}em`; };
  f.eur.addEventListener('input', fit);
  fit();
  f.addEventListener('input', update);
  f.addEventListener('change', update);
  s.el.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { f.eur.value = c.dataset.eur; fit(); update(); }));
  update();
  if (!ed) setTimeout(() => f.eur.focus(), 60);

  s.el.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '¿Eliminar este repostaje?', text: `${fmtFecha(ed.date)} · ${fmt(ed.eur, 2)} €`, ok: 'Eliminar', danger: true });
    if (!ok) return;
    try {
      await S.backend.deleteRefill(S.user.uid, ed.id);
      await reloadRefills();
      s.close(); toast('Repostaje eliminado'); onDone?.();
    } catch (er) { toast(errMsg(er), 'err'); }
  });

  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = vals();
    if (!(v.eur > 0 && v.eur < 1000)) { f.eur.focus(); return toast('Escribe el importe', 'err'); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || v.date > M.today) return toast('Revisa la fecha', 'err');
    let ppl = v.ppl;
    if (!(ppl > 0)) {
      const same = ed && ed.date === v.date && ed.type === v.type && (ed.station || M.main) === v.station;
      ppl = same ? ed.ppl : autoPpl(v.station, v.type, v.date);
    }
    if (!(ppl > 0.3 && ppl < 5)) { f.querySelector('details').open = true; f.ppl.focus(); return toast('Escribe el precio por litro', 'err'); }
    ppl = round(ppl, 3);
    const liters = round(v.eur / ppl, 2);
    const rec = { date: v.date, type: v.type, eur: round(v.eur, 2), ppl, station: v.station, created: ed?.created || Date.now() };
    if (v.notes) rec.notes = v.notes;
    if (v.km >= 0 && Number.isFinite(v.km)) { rec.km = Math.round(v.km); rec.kmEst = false; }
    else if (ed && ed.km != null) { rec.km = ed.km; rec.kmEst = !!ed.kmEst; }
    else { rec.km = A.estimateKm(S.refills.filter(r => r.id !== editId), M.car, v.date, liters); rec.kmEst = true; }
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      if (ed) await S.backend.updateRefill(S.user.uid, ed.id, rec);
      else await S.backend.addRefill(S.user.uid, rec);
      await reloadRefills();
      s.close();
      toast(ed ? 'Repostaje actualizado' : `Anotado: ${fmt(liters, 1)} L`);
      onDone?.();
    } catch (er) { toast(errMsg(er), 'err'); btn.disabled = false; }
  });
}

/** Tarjeta de combustible restante (la usa la pantalla Hoy). */
export function tankCard(est) {
  if (!est) return '';
  const pc = est.pct, cls = pc <= 20 ? 'low' : pc <= 45 ? 'mid' : '';
  const dias = est.dias <= 0 ? 'en reserva' : est.dias < 1 ? 'menos de 1 día' : est.dias < 2 ? '~1 día' : `~${Math.round(est.dias)} días`;
  return `<section class="card" style="margin-top:12px" aria-label="Combustible estimado">
    <div class="tank-top"><div><div class="xs faint">Te queda aproximadamente</div><div class="tank-big">${fmt(est.litros, 1)} L <span class="faint" style="font-size:15px;font-weight:500">· ${fmtInt(est.km)} km</span></div></div>
    <div class="small muted" style="text-align:right">${dias}</div></div>
    <div class="bar"><i class="${cls}" style="width:${Math.max(3, pc)}%"></i></div>
  </section>`;
}
