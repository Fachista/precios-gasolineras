// Datos en vivo del Ministerio (su API permite llamadas desde el navegador).
// Se usan para el precio "de ahora mismo" y, mientras el proceso automático
// prepara el histórico de una gasolinera recién añadida, para sus últimos días.
import { addDays } from './util.js';

const API = 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes';

export function parsePrice(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Math.round(Number(s) * 1000) / 1000;
  return v > 0 ? v : null;
}

async function getJson(url, timeoutMs = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

/** Precios actuales de las gasolineras indicadas, agrupando por municipio.
 *  Devuelve { fecha: 'dd/mm/aaaa hh:mm:ss', prices: {id: {g,d}} }. */
export async function livePrices(stations) {
  const byMun = {};
  for (const [id, st] of Object.entries(stations)) if (st?.idm) (byMun[st.idm] ||= []).push(id);
  const prices = {};
  let fecha = '';
  await Promise.all(Object.entries(byMun).map(async ([idm, ids]) => {
    const data = await getJson(`${API}/EstacionesTerrestres/FiltroMunicipio/${idm}`);
    fecha = data.Fecha || fecha;
    const want = new Set(ids);
    for (const e of data.ListaEESSPrecio || []) {
      if (want.has(String(e.IDEESS))) prices[String(e.IDEESS)] = { g: parsePrice(e['Precio Gasolina 95 E5']), d: parsePrice(e['Precio Gasoleo A']) };
    }
  }));
  return { fecha, prices };
}

const CACHE = 'pg-hist-';
function cacheGet(id) { try { return JSON.parse(localStorage.getItem(CACHE + id)) || {}; } catch { return {}; } }
function cacheSet(id, o) { try { localStorage.setItem(CACHE + id, JSON.stringify(o)); } catch { /* lleno: no pasa nada */ } }

/** Últimos `days` días oficiales de unas gasolineras de un mismo municipio
 *  (con caché local: los días pasados no cambian). Devuelve {id: {fecha:{g,d}}}. */
export async function recentHistory(idm, ids, today, days = 31, onProgress) {
  // Caché por gasolinera: { p: {fecha: {g,d}}, ok: {fecha: 1} } (ok = día ya consultado)
  const c = Object.fromEntries(ids.map(id => { const o = cacheGet(id); return [id, { p: o.p || {}, ok: o.ok || {} }]; }));
  const want = [];
  for (let i = days; i >= 1; i--) { const d = addDays(today, -i); if (ids.some(id => !c[id].ok[d])) want.push(d); }
  let n = 0;
  const queue = [...want];
  const worker = async () => {
    while (queue.length) {
      const d = queue.shift();
      try {
        const [y, m, dd] = d.split('-');
        const data = await getJson(`${API}/EstacionesTerrestresHist/FiltroMunicipio/${dd}-${m}-${y}/${idm}`, 20000);
        for (const e of data.ListaEESSPrecio || []) {
          const id = String(e.IDEESS);
          if (!c[id]) continue;
          const g = parsePrice(e['Precio Gasolina 95 E5']), dsl = parsePrice(e['Precio Gasoleo A']);
          if (g != null || dsl != null) c[id].p[d] = { ...(g != null && { g }), ...(dsl != null && { d: dsl }) };
        }
        ids.forEach(id => { c[id].ok[d] = 1; });
      } catch { /* ese día se reintentará la próxima vez */ }
      onProgress?.(++n, want.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, want.length) }, worker));
  ids.forEach(id => cacheSet(id, c[id]));
  return Object.fromEntries(ids.map(id => [id, c[id].p]));
}

/** Borra la caché local de una gasolinera (cuando ya tiene histórico propio). */
export function dropHistoryCache(id) { try { localStorage.removeItem(CACHE + id); } catch { /* nada */ } }
