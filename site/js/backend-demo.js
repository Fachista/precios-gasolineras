// Modo de pruebas LOCAL (solo en localhost): imita a Firebase guardando todo en
// el navegador, para poder revisar la web sin tocar datos reales.
const KEY = 'pg-demo-db', AUTH = 'pg-demo-auth';

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } }
function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
function getPath(o, path) { return path.split('/').filter(Boolean).reduce((a, k) => (a == null ? undefined : a[k]), o); }
function setPath(o, path, v) {
  const ks = path.split('/').filter(Boolean);
  let cur = o;
  for (let i = 0; i < ks.length - 1; i++) cur = cur[ks[i]] ??= {};
  if (v === null) delete cur[ks[ks.length - 1]]; else cur[ks[ks.length - 1]] = v;
}
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));

export async function createDemoBackend() {
  let db = load();
  if (!db) {
    const res = await fetch('demo/seed.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('No hay datos de prueba (demo/seed.json)');
    db = await res.json();
    save(db);
  }
  const listeners = new Set();
  const current = () => { const uid = localStorage.getItem(AUTH); return uid ? { uid, email: db.members?.[uid]?.email || '' } : null; };
  const emit = () => listeners.forEach(cb => cb(current()));
  const fail = (code, msg) => { throw Object.assign(new Error(msg || code), { code }); };

  return {
    kind: 'demo',
    onAuth(cb) { listeners.add(cb); setTimeout(() => cb(current()), 0); return () => listeners.delete(cb); },
    async signIn(email) {
      await wait(300);
      const uid = Object.keys(db.members || {}).find(u => db.members[u].email.toLowerCase() === String(email).toLowerCase());
      if (!uid) fail('auth/invalid-credential');
      localStorage.setItem(AUTH, uid); emit();
    },
    async signOut() { localStorage.removeItem(AUTH); emit(); },
    async sendReset() { await wait(); },
    async changePassword(current, next) { await wait(); if (!next || next.length < 6) fail('auth/weak-password'); },
    async getAccess(uid) { await wait(60); return { member: clone(db.members?.[uid]) || null, isAdmin: db.admins?.[uid] === true }; },
    async clearMustChange(uid) { setPath(db, `members/${uid}/mustChangePassword`, false); save(db); },
    async getProfile(uid) { await wait(60); return clone(getPath(db, `users/${uid}/profile`)) || {}; },
    async saveProfile(uid, patch) {
      await wait();
      for (const [k, v] of Object.entries(patch)) setPath(db, `users/${uid}/profile/${k}`, clone(v));
      save(db);
    },
    async getRefills(uid) { await wait(60); return Object.entries(getPath(db, `users/${uid}/refills`) || {}).map(([id, r]) => ({ id, ...clone(r) })); },
    async addRefill(uid, r) { await wait(); const id = 'r' + Date.now().toString(36); setPath(db, `users/${uid}/refills/${id}`, clone(r)); save(db); return id; },
    async updateRefill(uid, id, r) { await wait(); setPath(db, `users/${uid}/refills/${id}`, clone(r)); save(db); },
    async deleteRefill(uid, id) { await wait(); setPath(db, `users/${uid}/refills/${id}`, null); save(db); },
    async getPrices(ids) { await wait(150); const o = {}; ids.forEach(id => { o[id] = clone(db.prices?.[id]) || {}; }); return o; },
    async getStationsMeta(ids) { const o = {}; ids.forEach(id => { o[id] = clone(db.stationsMeta?.[id]) || null; }); return o; },
    async getMeta() { return clone(db.meta) || {}; },
    async listMembers() { await wait(); return Object.entries(db.members || {}).map(([uid, m]) => ({ uid, ...clone(m) })); },
    async createInvite({ label, days = 7 }) {
      await wait();
      const code = 'demo' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      const now = Date.now();
      const inv = { created: now, expires: now + days * 864e5, by: current()?.uid || '' };
      if (label) inv.label = label;
      setPath(db, `invites/${code}`, inv); save(db);
      return { code, ...inv };
    },
    async listInvites() { await wait(); return Object.entries(db.invites || {}).map(([code, i]) => ({ code, ...clone(i) })); },
    async deleteInvite(code) { await wait(); setPath(db, `invites/${code}`, null); save(db); },
    async checkInvite(code) {
      await wait();
      const i = db.invites?.[code];
      return i ? { exists: true, expires: i.expires, used: !!i.usedBy } : { exists: false };
    },
    async registerWithInvite({ code, name, email }) {
      await wait(400);
      const i = db.invites?.[code];
      if (!i || i.usedBy || i.expires < Date.now()) fail('invite/invalid');
      if (Object.values(db.members || {}).some(m => m.email.toLowerCase() === email.toLowerCase())) fail('auth/email-already-in-use');
      const uid = 'u' + Date.now().toString(36);
      setPath(db, `members/${uid}`, { name, email: email.toLowerCase(), active: true, created: Date.now(), invite: code });
      setPath(db, `invites/${code}/usedBy`, uid);
      save(db);
      localStorage.setItem(AUTH, uid);
      return { uid, already: false };
    },
    /** Tras registrarse se notifica la sesión (como hace Firebase). */
    notify() { emit(); },
    async setMemberActive(uid, active) { await wait(); setPath(db, `members/${uid}/active`, active); save(db); },
    async requestDelete(uid) { await wait(); setPath(db, `members/${uid}`, null); setPath(db, `users/${uid}`, null); save(db); },
  };
}

export function resetDemo() { localStorage.removeItem(KEY); localStorage.removeItem(AUTH); }
