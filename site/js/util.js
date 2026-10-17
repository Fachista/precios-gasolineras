// Utilidades comunes: fechas (siempre hora de España), formato y DOM.

const TZ = 'Europe/Madrid';
const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Fecha de hoy en España, 'aaaa-mm-dd'. */
export function todayISO() { return isoFmt.format(new Date()); }

/** Suma días a una fecha ISO (sin líos de horario de verano: se opera en UTC). */
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}
export function weekday(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }
export function monthStart(iso) { return iso.slice(0, 8) + '01'; }

/** 'aaaa-mm-dd' -> 'dd/mm/aaaa' (o 'dd/mm' si corta). */
export function fmtFecha(iso, corta = false) {
  if (!iso || iso.length < 10) return iso || '';
  const s = iso.slice(8, 10) + '/' + iso.slice(5, 7);
  return corta ? s : s + '/' + iso.slice(0, 4);
}

const nf = {};
function numFmt(dec) {
  return nf[dec] || (nf[dec] = new Intl.NumberFormat('es-ES', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: true }));
}
/** Número con formato español: 1.551 -> '1,551'. */
export function fmt(v, dec = 3) {
  if (v == null || Number.isNaN(v)) return '—';
  return numFmt(dec).format(v);
}
export function fmtInt(v) {
  if (v == null || Number.isNaN(v)) return '—';
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(v);
}
export const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Quita tildes y pasa a minúsculas (para buscar). */
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const BRANDS = {
  BONAREA: 'bonÀrea', BP: 'BP', 'E.LECLERC': 'E.Leclerc', GALP: 'Galp', 'Q8': 'Q8', AVIA: 'Avia',
  'PETROPRIX': 'Petroprix', 'PLENOIL': 'Plenoil', 'BALLENOIL': 'Ballenoil', 'ALCAMPO': 'Alcampo',
};
/** Rótulos del Ministerio en mayúsculas -> legibles ('REPSOL' -> 'Repsol'). */
export function niceName(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 'Gasolinera';
  if (BRANDS[s.toUpperCase()]) return BRANDS[s.toUpperCase()];
  return s === s.toUpperCase() ? titleCase(s) : s;
}
export function titleCase(s) {
  const small = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'a', 'en', 'al']);
  return String(s ?? '').toLowerCase().split(/(\s+)/).map((w, i) => {
    if (!w.trim()) return w;
    if (i > 0 && small.has(w)) return w;
    if (w === 's/n') return 'S/N';
    if (/^[a-z]{1,3}-\d/.test(w)) return w.toUpperCase();      // N-232, A-68, CV-35
    if (/^km\.?,?$/.test(w)) return w;
    return w.replace(/(^|[(/-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
  }).join('');
}

/** Nombre corto de una gasolinera seguida (desambigua marcas repetidas). */
export function stationLabel(st, all) {
  const name = niceName(st?.name);
  if (all) {
    const same = Object.values(all).filter(o => niceName(o.name) === name);
    if (same.length > 1) {
      let addr = titleCase(String(st.addr || '').split(',')[0]);
      if (addr.length > 24) addr = addr.slice(0, 24) + '…';
      return `${name} · ${addr}`;
    }
  }
  return name;
}

export function initials(name, email) {
  const src = (name || email || '?').trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

let toastTimer = null;
export function toast(msg, kind = 'good', ms = 5200) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast toast-' + kind;
  t.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  t.innerHTML = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, ms);
}

/** Diálogo de confirmación propio (el confirm() nativo rompe la estética). */
export function confirmDialog({ title, text, ok = 'Aceptar', cancel = 'Cancelar', danger = false }) {
  return new Promise(resolve => {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mdT">
      <h3 id="mdT">${esc(title)}</h3><p>${text}</p>
      <div class="acts"><button type="button" class="btn btn-soft" data-r="0">${esc(cancel)}</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-r="1">${esc(ok)}</button></div></div>`;
    const done = v => { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    bg.addEventListener('click', e => {
      if (e.target === bg) return done(false);
      const b = e.target.closest('[data-r]');
      if (b) done(b.dataset.r === '1');
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    bg.querySelector('[data-r="1"]').focus();
  });
}

/** Tema de la página (hoy siempre oscuro; preparado por si se añade el claro). */
export function pageTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

// Carga perezosa de librerías externas (solo cuando hacen falta), con
// comprobación de integridad: si el CDN sirviera otra cosa, no se ejecuta.
const loaded = {};
export function loadScript(src, integrity) {
  return loaded[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    if (integrity) s.integrity = integrity;
    s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error('No se pudo cargar ' + src)); };
    document.head.appendChild(s);
  });
}
export function loadCss(href, integrity) {
  return loaded[href] ||= new Promise((res, rej) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href; l.crossOrigin = 'anonymous';
    if (integrity) l.integrity = integrity;
    l.onload = res; l.onerror = () => { delete loaded[href]; rej(new Error('No se pudo cargar ' + href)); };
    document.head.appendChild(l);
  });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sigue */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

export const canShare = () => typeof navigator.share === 'function';

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Convierte '1,30' o '1.30' a número. */
export function parseNum(s) {
  if (s == null) return NaN;
  const t = String(s).trim().replace(/\s/g, '');
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
}
