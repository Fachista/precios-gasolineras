// Repostajes: resumen, lista por meses y formulario rápido (hoja inferior).
import { S, model, shell, errMsg, reloadRefills } from '../store.js';
import { esc, fmt, fmtFecha, fmtInt, toast, confirmDialog, openSheet, parseNum, round, niceName, $ } from '../util.js';
import { icon } from '../icons.js';
import * as A from '../analytics.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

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
  const head = '<div class="page-head"><h1>Repostajes</h1></div>';
  if (!S.refills.length) {
    return head + `<div class="card empty"><h2>Anota tu primer repostaje</h2>
      <button type="button" class="btn primary" data-act="new" style="margin-top:14px">${icon('mas', 18)}Anotar repostaje</button></div>`;
  }
  const st = M.stats, sp = M.spend, vs = M.vsOthers;

  // Tarjeta de color: lo gastado este mes
  const month = `<section class="vcard accent">
    <div class="vcard-top"><span class="vcard-title">Este mes</span></div>
    <div class="vcard-price">${fmt(st.gastoMes, 0)}<small>€</small></div>
    ${sp ? `<p class="vcard-why">Unos ${fmtInt(sp.porAno)} € al año</p>` : ''}
  </section>`;

  // Lo que ahorras por repostar donde repostas
  const save = vs && vs.total >= 1 ? `<section class="card save-card">
      <span>${esc(niceName(M.mainSt?.name))} te ha ahorrado</span><b class="good">${fmt(vs.total, 0)} €</b></section>` : '';

  // Gasto por mes: una barra por mes (los 6 últimos)
  const groups = new Map();
  for (const r of [...S.refills].reverse()) {
    const key = r.date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const totals = [...groups.entries()].map(([ym, items]) => [ym, items.reduce((a, r) => a + r.eur, 0)]);
  const top = Math.max(...totals.slice(0, 6).map(t => t[1]), 1);
  const bars = totals.length > 1 ? `<section class="card bars-card"><h2>Por mes</h2>${totals.slice(0, 6).map(([ym, tot]) =>
    `<div class="bar-row"><div class="bar-label"><span>${cap(MESES[Number(ym.slice(5, 7)) - 1])}</span><span class="num">${fmt(tot, 0)} €</span></div>
      <div class="bar-track"><i class="accent" style="width:${Math.max(6, Math.round((tot / top) * 100))}%"></i></div></div>`).join('')}</section>` : '';

  // Lista: una tarjeta por mes
  const list = [...groups.entries()].map(([ym, items]) => {
    const rows = items.map(r => {
      // La gasolinera solo se nombra si no es la tuya de siempre
      const where = r.station && r.station !== M.main && M.names[r.station] ? M.names[r.station] : '';
      const sub = [where, r.notes].filter(Boolean).join(' · ');
      const other = (r.type === 'Diesel') !== (M.myFuel === 'Diesel');
      return `<div class="row tap" data-edit="${r.id}" role="button" tabindex="0" aria-label="Editar repostaje del ${fmtFecha(r.date)}">
        <div class="rf-day">${Number(r.date.slice(8, 10))}</div>
        <div class="main"><div class="name"><span>${fmt(r.liters, 1)} L a ${fmt(r.ppl)}</span>${other ? `<span class="tag">${r.type === 'Diesel' ? 'Diésel' : '95'}</span>` : ''}</div>
          ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
        <div class="end price">${fmt(r.eur, 2)} €</div>
      </div>`;
    }).join('');
    return `<section class="card list-card"><h2>${cap(MESES[Number(ym.slice(5, 7)) - 1])} ${ym.slice(0, 4)}</h2><div class="rows">${rows}</div></section>`;
  }).join('');
  return head + `<div class="stack">${month}${save}${bars}${list}</div>`;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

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
  const dias = est.dias <= 0 ? 'En reserva' : est.dias < 1 ? 'Menos de 1 día' : est.dias < 2 ? '~1 día' : `~${Math.round(est.dias)} días`;
  return `<section class="card tank-card" aria-label="Combustible estimado">
    <div class="bar-label"><h2>Depósito</h2><span>${dias}</span></div>
    <div class="bar-track"><i class="${cls === 'low' ? 'bad' : cls === 'mid' ? 'warn' : 'good'}" style="width:${Math.max(4, pc)}%"></i></div>
  </section>`;
}
