// Catálogo de todas las gasolineras de España (lo genera el proceso automático
// varias veces al día) y búsqueda por texto o por cercanía.
import { norm, haversineKm } from './util.js';

let cache = null;

export async function loadCatalog() {
  if (cache) return cache;
  const r = await fetch('data/stations.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('No se pudo cargar el listado de gasolineras');
  const raw = await r.json();
  const ix = Object.fromEntries(raw.cols.map((c, i) => [c, i]));
  const list = raw.rows.map(row => {
    const st = {
      id: row[ix.id], rot: row[ix.rot], dir: row[ix.dir], mun: row[ix.mun], loc: row[ix.loc],
      prov: row[ix.prov], cp: row[ix.cp], lat: row[ix.lat], lon: row[ix.lon],
      g: row[ix.g], d: row[ix.d], hor: row[ix.hor], idm: row[ix.idm],
    };
    st._mun = norm(st.mun); st._loc = norm(st.loc); st._rot = norm(st.rot);
    st._all = norm([st.rot, st.dir, st.mun, st.loc, st.prov, st.cp].join(' '));
    return st;
  });
  cache = { fecha: raw.fecha, gen: raw.gen, list, byId: new Map(list.map(s => [s.id, s])) };
  return cache;
}

/** Busca por pueblo/ciudad, marca, calle o código postal. Puntúa: municipio
 *  exacto > empieza por > marca > resto; dentro, la más barata primero. */
export function search(cat, q, fuelKey = 'g', limit = 60) {
  const nq = norm(q);
  if (nq.length < 2) return { items: [], total: 0 };
  const toks = nq.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const st of cat.list) {
    if (!toks.every(t => st._all.includes(t))) continue;
    let s = 0;
    if (st._mun === nq || st._loc === nq) s += 100;
    else if (st._mun.startsWith(nq) || st._loc.startsWith(nq)) s += 60;
    else if (toks.some(t => st._mun.includes(t) || st._loc.includes(t))) s += 30;
    if (toks.some(t => st._rot.includes(t))) s += 20;
    if (/^\d{5}$/.test(nq) && st.cp === nq) s += 100;
    scored.push([s, st]);
  }
  const price = st => st[fuelKey] ?? 99;
  scored.sort((a, b) => b[0] - a[0] || price(a[1]) - price(b[1]));
  return { items: scored.slice(0, limit).map(x => x[1]), total: scored.length };
}

export function nearby(cat, lat, lon, radiusKm = 8, limit = 40) {
  const out = [];
  for (const st of cat.list) {
    if (st.lat == null || st.lon == null) continue;
    if (Math.abs(st.lat - lat) > radiusKm / 100 || Math.abs(st.lon - lon) > radiusKm / 70) continue;
    const km = haversineKm(lat, lon, st.lat, st.lon);
    if (km <= radiusKm) out.push({ ...st, km });
  }
  out.sort((a, b) => a.km - b.km);
  return out.slice(0, limit);
}

/** Lo que se guarda en el perfil al seguir una gasolinera. */
export function toProfileStation(st) {
  return {
    name: String(st.rot || '').slice(0, 80), addr: String(st.dir || '').slice(0, 160),
    mun: String(st.mun || '').slice(0, 80), prov: String(st.prov || '').slice(0, 60),
    idm: String(st.idm || ''), lat: st.lat ?? 0, lon: st.lon ?? 0,
  };
}
