// Acceso a datos con Firebase (Authentication + Realtime Database).
// Cada usuario solo puede leer y escribir lo suyo: lo garantizan las reglas
// de la base de datos (database.rules.json), no este código.
import { FIREBASE } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/12.4.0/';

export async function createFirebaseBackend() {
  const [A, U, D] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-auth.js'),
    import(SDK + 'firebase-database.js'),
  ]);
  const app = A.initializeApp(FIREBASE);
  const auth = U.getAuth(app);
  auth.languageCode = 'es';
  const db = D.getDatabase(app);
  const R = p => D.ref(db, p);
  const val = async p => (await D.get(R(p))).val();

  return {
    kind: 'firebase',

    // ---- Sesión ----
    onAuth(cb) {
      return U.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null));
    },
    async signIn(email, pass) { await U.signInWithEmailAndPassword(auth, email, pass); },
    async signOut() { await U.signOut(auth); },
    async sendReset(email) { await U.sendPasswordResetEmail(auth, email); },
    async changePassword(current, next) {
      const u = auth.currentUser;
      if (!u) throw Object.assign(new Error('Sin sesión'), { code: 'auth/no-current-user' });
      if (current) await U.reauthenticateWithCredential(u, U.EmailAuthProvider.credential(u.email, current));
      await U.updatePassword(u, next);
    },

    // ---- Acceso ----
    async getAccess(uid) {
      const [member, admin] = await Promise.all([val('members/' + uid), val('admins/' + uid)]);
      return { member, isAdmin: admin === true };
    },
    async clearMustChange(uid) { await D.update(R('members/' + uid), { mustChangePassword: false }); },

    // ---- Datos del usuario ----
    async getProfile(uid) { return (await val(`users/${uid}/profile`)) || {}; },
    async saveProfile(uid, patch) { await D.update(R(`users/${uid}/profile`), patch); },
    async getRefills(uid) {
      const o = (await val(`users/${uid}/refills`)) || {};
      return Object.entries(o).map(([id, r]) => ({ id, ...r }));
    },
    async addRefill(uid, r) { const p = D.push(R(`users/${uid}/refills`), r); await p; return p.key; },
    async updateRefill(uid, id, r) { await D.set(R(`users/${uid}/refills/${id}`), r); },
    async deleteRefill(uid, id) { await D.remove(R(`users/${uid}/refills/${id}`)); },

    // ---- Precios (comunes, solo lectura) ----
    async getPrices(ids) {
      const out = {};
      await Promise.all(ids.map(async id => { out[id] = (await val('prices/' + id)) || {}; }));
      return out;
    },
    async getStationsMeta(ids) {
      const out = {};
      await Promise.all(ids.map(async id => { out[id] = (await val('stationsMeta/' + id)) || null; }));
      return out;
    },
    async getMeta() { return (await val('meta')) || {}; },

    // ---- Administración ----
    async listMembers() {
      const o = (await val('members')) || {};
      return Object.entries(o).map(([uid, m]) => ({ uid, ...m }));
    },
    async setMemberActive(uid, active) { await D.update(R('members/' + uid), { active }); },
    async requestDelete(uid) {
      await D.update(R('/'), { [`ops/deleteUsers/${uid}`]: true, [`members/${uid}/active`]: false, [`members/${uid}/deleting`]: true });
    },

    // ---- Invitaciones (enlace de un solo uso) ----
    async createInvite({ label, days = 7 }) {
      const code = inviteCode();
      const now = Date.now();
      const inv = { created: now, expires: now + days * 864e5, by: auth.currentUser.uid };
      if (label) inv.label = label;
      await D.set(R('invites/' + code), inv);
      return { code, ...inv };
    },
    async listInvites() {
      const o = (await val('invites')) || {};
      return Object.entries(o).map(([code, i]) => ({ code, ...i }));
    },
    async deleteInvite(code) { await D.remove(R('invites/' + code)); },
    /** Estado de una invitación (se puede consultar sin haber entrado). */
    async checkInvite(code) {
      if (!/^[A-Za-z0-9]{20,40}$/.test(code)) return { exists: false };
      const [expires, usedBy] = await Promise.all([val(`invites/${code}/expires`), val(`invites/${code}/usedBy`)]);
      return { exists: expires != null, expires, used: !!usedBy };
    },
    /** Crea la cuenta y gasta la invitación en una sola escritura (las reglas
     *  solo la aceptan si la invitación existe, no ha caducado y no se ha usado). */
    async registerWithInvite({ code, name, email, password }) {
      let cred, created = false;
      try {
        cred = await U.createUserWithEmailAndPassword(auth, email, password);
        created = true;
      } catch (e) {
        if (e.code !== 'auth/email-already-in-use') throw e;
        // Un intento anterior pudo quedarse a medias: si la contraseña es la suya, se continúa
        cred = await U.signInWithEmailAndPassword(auth, email, password);
      }
      const u = cred.user;
      if (await val('members/' + u.uid)) return { uid: u.uid, already: true };
      try {
        await D.update(R('/'), {
          [`members/${u.uid}`]: { name, email: u.email, active: true, created: Date.now(), invite: code },
          [`invites/${code}/usedBy`]: u.uid,
        });
      } catch (e) {
        if (created) await U.deleteUser(u).catch(() => {});
        else await U.signOut(auth).catch(() => {});
        throw Object.assign(new Error('La invitación ya no es válida'), { code: 'invite/invalid' });
      }
      return { uid: u.uid, already: false };
    },
  };
}

/** Código imposible de adivinar: 24 caracteres aleatorios (~142 bits). */
function inviteCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const a = new Uint32Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, x => abc[x % abc.length]).join('');
}
