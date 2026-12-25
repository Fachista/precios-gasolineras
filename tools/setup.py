"""Herramientas de puesta en marcha (se ejecutan en el PC, con la cuenta de servicio).

  python tools/setup.py rules                         sube las reglas de seguridad
  python tools/setup.py admin  --email X --name Y     da de alta al administrador (cuenta ya creada en Firebase)
  python tools/setup.py migrate --email X             trae los datos de la app antigua a ese usuario
  python tools/setup.py test-rules                    comprueba las reglas con usuarios simulados
  python tools/setup.py status                        resumen de lo que hay en la base de datos

La cuenta de servicio se lee de ..\\..\\privado\\service-account.json (fuera del repositorio).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "job"))
sys.path.insert(0, str(HERE))
import update as job  # noqa: E402
import legacy  # noqa: E402

SA = ROOT.parent / "privado" / "service-account.json"


def init():
    import firebase_admin
    from firebase_admin import credentials
    url = job.db_url_from_config()
    if not url:
        sys.exit("Falta databaseURL en site/js/config.js")
    if not SA.exists():
        sys.exit(f"No encuentro la cuenta de servicio en {SA}")
    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(str(SA)), {"databaseURL": url})
    return url


def ref(path, app=None):
    from firebase_admin import db
    return db.reference(path, app=app) if app else db.reference(path)


# ---------------------------------------------------------------------------
def cmd_rules(_):
    url = init()
    from firebase_admin import credentials
    tok = credentials.Certificate(str(SA)).get_access_token().access_token
    body = (ROOT / "database.rules.json").read_bytes()
    req = urllib.request.Request(url.rstrip("/") + "/.settings/rules.json", data=body, method="PUT",
                                 headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        print("Reglas subidas:", r.status)


def cmd_admin(a):
    init()
    from firebase_admin import auth
    u = auth.get_user_by_email(a.email)
    ref(f"admins/{u.uid}").set(True)
    m = ref(f"members/{u.uid}").get() or {}
    ref(f"members/{u.uid}").set({
        "name": a.name or m.get("name") or a.email.split("@")[0],
        "email": u.email, "active": True,
        "created": m.get("created") or int(time.time() * 1000),
        "mustChangePassword": False,
    })
    print(f"Administrador listo: {u.email} ({u.uid})")


def cmd_migrate(a):
    """Copia a Firebase lo de la app antigua SIN modificarla: repostajes, coche,
    gasolineras y estado de avisos. El histórico de precios se reconstruye con
    el dato oficial del Ministerio (365 días) y los días que falten se rellenan
    con los precios que guardó la app."""
    init()
    from firebase_admin import auth
    u = auth.get_user_by_email(a.email)
    uid = u.uid
    member = ref(f"members/{uid}").get()
    if not member:
        sys.exit("Ese usuario aún no está dado de alta (ejecuta antes: setup.py admin)")
    today = dt.datetime.now(job.TZ).date()

    print("Descargando el listado actual del Ministerio…")
    fecha, lst = job.fetch_current()
    by_id = {str(s.get("IDEESS")): s for s in lst}
    ids = [s for s in legacy.stations() if s in by_id]
    main = legacy.main_station_id()
    print(f"Gasolineras de la app antigua: {len(ids)} (principal {main})")

    # 1) Histórico oficial (365 días) de todas ellas
    meta = ref("stationsMeta").get() or {}
    need = {s for s in ids if not (meta.get(s) or {}).get("histFrom")}
    job.backfill(need, by_id, today, dry=False)

    # 2) Comparar con lo que guardó la app antigua y rellenar huecos. La app
    #    antigua leía el precio a las 8:30 y el Ministerio guarda el del final
    #    del día: coinciden salvo los días en que el precio cambió después de
    #    las 8:30 (comprobado: 86 % idénticos el 17/10/2026).
    old = legacy.price_history()
    same = diff = filled = 0
    updates = {}
    for sid in ids:
        cur = ref(f"prices/{sid}").get() or {}
        for d, e in (old.get(sid) or {}).items():
            off = cur.get(d)
            if off:
                for k in ("g", "d"):
                    if k in e and k in off:
                        if abs(e[k] - off[k]) < 0.0005:
                            same += 1
                        else:
                            diff += 1
            else:
                updates[f"prices/{sid}/{d}"] = e
                filled += 1
    job.db_update(updates, dry=False)
    total = same + diff
    print(f"Coincidencia con el dato oficial del mismo día: {same}/{total} precios ({(same / total * 100 if total else 0):.1f} %); "
          f"{filled} días recuperados de la app antigua")

    # 3) Precio de hoy
    updates = {f"prices/{sid}/{today.isoformat()}": job.entry(by_id[sid]) for sid in ids if job.entry(by_id[sid])}
    updates["meta/finalized"] = (today - dt.timedelta(days=1)).isoformat()
    job.db_update(updates, dry=False)

    # 4) Perfil, repostajes y estado de avisos
    def st(sid):
        s = by_id[sid]
        return {"name": (s.get("Rótulo") or "").strip()[:80], "addr": (s.get("Dirección") or "").strip()[:160],
                "mun": (s.get("Municipio") or "").strip()[:80], "prov": (s.get("Provincia") or "").strip()[:60],
                "idm": str(s.get("IDMunicipio", "")), "lat": job.coord(s.get("Latitud")) or 0,
                "lon": job.coord(s.get("Longitud (WGS84)")) or 0}
    prof = ref(f"users/{uid}/profile").get() or {}
    prof.update({
        "name": prof.get("name") or member.get("name"),
        "fuel": "Gas95", "main": main, "car": legacy.car(),
        "stations": {sid: st(sid) for sid in ids},
        "alerts": prof.get("alerts") or {"enabled": True, "email": legacy.gmail_user() or u.email},
        "created": prof.get("created") or int(time.time() * 1000),
    })
    ref(f"users/{uid}/profile").set(prof)
    now = int(time.time() * 1000)
    refills = {f"legacy{i:03d}": {**r, "created": now} for i, r in enumerate(legacy.refills())}
    ref(f"users/{uid}/refills").update(refills)
    st_alert = legacy.alert_state()
    if st_alert:
        ref(f"users/{uid}/alertState").set(st_alert)
    print(f"Perfil, {len(refills)} repostajes y estado de avisos copiados a {u.email}")


def cmd_status(_):
    init()
    members = ref("members").get() or {}
    print("Usuarios:", {m.get("email"): ("activo" if m.get("active") else "inactivo") for m in members.values()})
    print("Admins:", list((ref("admins").get() or {}).keys()))
    meta = ref("meta").get() or {}
    print("Última ejecución:", meta.get("lastRun"), "| cerrado hasta:", meta.get("finalized"))
    sm = ref("stationsMeta").get() or {}
    for sid, m in sm.items():
        n = len(ref(f"prices/{sid}").get(shallow=True) or {})
        print(f"  {sid} {m.get('name')}: {n} días desde {m.get('histFrom')}")


# ---------------------------------------------------------------------------
# Prueba de reglas: se simulan usuarios con databaseAuthVariableOverride (sin
# iniciar sesión con nadie) y se borran todos los datos de prueba al acabar.
# ---------------------------------------------------------------------------
def cmd_test_rules(_):
    url = init()
    import firebase_admin
    from firebase_admin import credentials, exceptions
    cred = credentials.Certificate(str(SA))
    apps = {}

    def as_user(uid, email=None):
        key = uid or "anon"
        if key not in apps:
            ov = {"uid": uid, "token": {"email": email or f"{uid}@x.es"}} if uid else None
            apps[key] = firebase_admin.initialize_app(cred, {"databaseURL": url, "databaseAuthVariableOverride": ov}, name="t-" + key)
        return apps[key]

    T = "zz-test-"
    A, B, C, ADM = T + "a", T + "b", T + "c", T + "adm"
    now = int(time.time() * 1000)
    base = {
        f"members/{A}": {"name": "A", "email": "a@x.es", "active": True, "created": now, "mustChangePassword": True},
        f"members/{B}": {"name": "B", "email": "b@x.es", "active": True, "created": now},
        f"members/{C}": {"name": "C", "email": "c@x.es", "active": False, "created": now},
        f"members/{ADM}": {"name": "Adm", "email": "adm@x.es", "active": True, "created": now},
        f"admins/{ADM}": True,
        f"users/{B}/profile": {"name": "B", "fuel": "Diesel"},
        f"users/{B}/refills/r1": {"date": "2026-10-01", "type": "Diesel", "eur": 30, "ppl": 1.5},
        f"users/{C}/profile": {"name": "C"},
    }
    ok_n = fail_n = 0

    def check(desc, expect_ok, fn):
        nonlocal ok_n, fail_n
        try:
            fn()
            got = True
        except exceptions.FirebaseError as e:
            got = False
            if "permission" not in str(e).lower() and "denied" not in str(e).lower():
                print(f"   (error inesperado en '{desc}': {e})")
        good = got == expect_ok
        ok_n += good
        fail_n += not good
        print(f" {'OK ' if good else 'MAL'} {desc} -> {'permitido' if got else 'denegado'}")

    ref("/").update(base)
    try:
        a, b, c, adm, anon = as_user(A), as_user(B), as_user(C), as_user(ADM), as_user(None)
        valid = {"date": "2026-10-17", "type": "Gas95", "eur": 40.0, "ppl": 1.551, "km": 224906, "kmEst": True, "station": "12983", "notes": "x", "created": now}
        prof = {"name": "A", "fuel": "Gas95", "main": "12983", "car": {"consumo": 6.0, "tank": 41, "initialKm": 220000},
                "alerts": {"enabled": True, "email": "a@x.es"},
                "stations": {"12983": {"name": "BONAREA", "addr": "C/ X", "mun": "Utebo", "prov": "ZARAGOZA", "idm": "8082", "lat": 41.7, "lon": -1.0}},
                "created": now}
        check("A escribe su perfil completo", True, lambda: ref(f"users/{A}/profile", a).set(prof))
        check("A actualiza una gasolinera de su perfil", True, lambda: ref(f"users/{A}/profile", a).update({"stations/1474": {"name": "REPSOL", "idm": "8082", "lat": 1.0, "lon": 1.0}}))
        check("A quita una gasolinera (null)", True, lambda: ref(f"users/{A}/profile", a).update({"stations/1474": None}))
        check("A lee su perfil", True, lambda: ref(f"users/{A}/profile", a).get())
        check("A anota un repostaje válido", True, lambda: ref(f"users/{A}/refills/x1", a).set(valid))
        check("A borra su repostaje", True, lambda: ref(f"users/{A}/refills/x1", a).delete())
        check("A repostaje con importe negativo", False, lambda: ref(f"users/{A}/refills/x2", a).set({**valid, "eur": -5}))
        check("A repostaje con campo extra", False, lambda: ref(f"users/{A}/refills/x3", a).set({**valid, "hack": 1}))
        check("A repostaje con fecha rara", False, lambda: ref(f"users/{A}/refills/x4", a).set({**valid, "date": "17/10/2026"}))
        check("A perfil con campo extra", False, lambda: ref(f"users/{A}/profile", a).update({"isAdmin": True}))
        check("A escribe su alertState", False, lambda: ref(f"users/{A}/alertState", a).set({"lastDate": "x"}))
        check("A lee datos de B", False, lambda: ref(f"users/{B}", a).get())
        check("A escribe repostaje en B", False, lambda: ref(f"users/{B}/refills/zz", a).set(valid))
        check("A lee precios", True, lambda: ref("prices/12983", a).get(shallow=True))
        check("A lee meta", True, lambda: ref("meta", a).get())
        check("A escribe precios", False, lambda: ref("prices/12983/2099-01-01", a).set({"g": 1}))
        check("A lee la lista de usuarios", False, lambda: ref("members", a).get())
        check("A lee su ficha de usuario", True, lambda: ref(f"members/{A}", a).get())
        check("A se activa/cambia el nombre", False, lambda: ref(f"members/{A}", a).update({"name": "Otro"}))
        check("A quita su aviso de contraseña provisional", True, lambda: ref(f"members/{A}", a).update({"mustChangePassword": False}))
        check("A vuelve a poner contraseña provisional", False, lambda: ref(f"members/{A}", a).update({"mustChangePassword": True}))
        check("A se hace administrador", False, lambda: ref(f"admins/{A}", a).set(True))
        check("A lee si es admin", True, lambda: ref(f"admins/{A}", a).get())
        check("A pide borrar a B", False, lambda: ref(f"ops/deleteUsers/{B}", a).set(True))
        check("C (desactivado) lee su perfil", False, lambda: ref(f"users/{C}/profile", c).get())
        check("C (desactivado) escribe su perfil", False, lambda: ref(f"users/{C}/profile", c).update({"name": "C2"}))
        check("C (desactivado) lee precios", False, lambda: ref("prices/12983", c).get(shallow=True))
        check("Sin sesión lee precios", False, lambda: ref("prices/12983", anon).get(shallow=True))
        check("Sin sesión lee usuarios", False, lambda: ref("members", anon).get())
        check("Admin lee la lista de usuarios", True, lambda: ref("members", adm).get(shallow=True))
        check("Admin da de alta a alguien", True, lambda: ref(f"members/{T}new", adm).set({"name": "N", "email": "n@x.es", "active": True, "created": now, "mustChangePassword": True}))
        check("Admin alta incompleta", False, lambda: ref(f"members/{T}new2", adm).set({"name": "N"}))
        check("Admin desactiva a B", True, lambda: ref(f"members/{B}", adm).update({"active": False}))
        check("Admin pide borrar a B", True, lambda: ref("/", adm).update({f"ops/deleteUsers/{B}": True, f"members/{B}/deleting": True}))
        check("Admin lee los repostajes de B (privacidad)", False, lambda: ref(f"users/{B}", adm).get())
        check("Admin se pone como admin a otro", False, lambda: ref(f"admins/{A}", adm).set(True))

        # ---- Avisos Bolsa (solo el administrador) ----
        check("Sin sesión lee Avisos Bolsa", False, lambda: ref("bolsa/datos", anon).get())
        check("Usuario normal lee Avisos Bolsa", False, lambda: ref("bolsa/datos", a).get())
        check("Admin lee Avisos Bolsa", True, lambda: ref("bolsa/datos", adm).get())
        check("Admin escribe en Avisos Bolsa", False, lambda: ref("bolsa/datos", adm).set("x"))
        check("Admin lee el estado del robot", False, lambda: ref("bolsa/estado", adm).get())
        check("Usuario normal lee todo bolsa", False, lambda: ref("bolsa", a).get())

        # ---- Invitaciones ----
        I1, I2, I3 = "zzTestInvite000000001", "zzTestInvite000000002", "zzTestInvite000000003"
        N, Mx = T + "n", T + "m"
        n_app, m_app = as_user(N, "n@x.es"), as_user(Mx, "m@x.es")
        future, past = now + 7 * 864e5, now - 864e5
        check("Admin crea una invitación", True, lambda: ref(f"invites/{I1}", adm).set({"created": now, "expires": future, "by": ADM, "label": "Madre de Pablo"}))
        check("Admin crea otra (caducada)", True, lambda: ref(f"invites/{I2}", adm).set({"created": past, "expires": past}))
        check("Admin crea una tercera", True, lambda: ref(f"invites/{I3}", adm).set({"created": now, "expires": future}))
        check("Usuario normal crea invitaciones", False, lambda: ref(f"invites/{T}xxxxxxxxxxxxxxxxxxxx", a).set({"created": now, "expires": future}))
        check("Sin sesión consulta si una invitación es válida", True, lambda: (ref(f"invites/{I1}/expires", anon).get(), ref(f"invites/{I1}/usedBy", anon).get()))
        check("Sin sesión lee la nota de la invitación", False, lambda: ref(f"invites/{I1}/label", anon).get())
        check("Sin sesión lista las invitaciones", False, lambda: ref("invites", anon).get(shallow=True))
        claim = lambda who, code, email: {f"members/{who}": {"name": "Nuevo", "email": email, "active": True, "created": now, "invite": code}, f"invites/{code}/usedBy": who}
        check("Nuevo usuario se registra con invitación válida", True, lambda: ref("/", n_app).update(claim(N, I1, "n@x.es")))
        check("Otro intenta reutilizar la misma invitación", False, lambda: ref("/", m_app).update(claim(Mx, I1, "m@x.es")))
        check("Registro con invitación caducada", False, lambda: ref("/", m_app).update(claim(Mx, I2, "m@x.es")))
        check("Registro con un email que no es el suyo", False, lambda: ref("/", m_app).update(claim(Mx, I3, "otro@x.es")))
        check("Registro sin invitación", False, lambda: ref(f"members/{Mx}", m_app).set({"name": "M", "email": "m@x.es", "active": True, "created": now}))
        check("Gastar la invitación sin registrarse", False, lambda: ref(f"invites/{I3}/usedBy", m_app).set(Mx))
        check("Registrarse sin marcar la invitación como usada", False, lambda: ref(f"members/{Mx}", m_app).set(claim(Mx, I3, "m@x.es")[f"members/{Mx}"]))
        check("Registro inventándose una invitación", False, lambda: ref("/", m_app).update(claim(Mx, "zzNoExiste0000000000000", "m@x.es")))
        check("Segundo usuario con su propia invitación", True, lambda: ref("/", m_app).update(claim(Mx, I3, "m@x.es")))
        check("Usuario nuevo intenta reescribir su ficha", False, lambda: ref(f"members/{N}", n_app).set({"name": "N", "email": "n@x.es", "active": True, "created": now, "invite": I1}))
        check("Usuario nuevo ya puede guardar su perfil", True, lambda: ref(f"users/{N}/profile", n_app).update({"name": "Nuevo", "fuel": "Diesel"}))
        check("Admin anula una invitación", True, lambda: ref(f"invites/{I2}", adm).delete())
    finally:
        cleanup_test_data()
        for ap in apps.values():
            firebase_admin.delete_app(ap)
    print(f"\n{ok_n} comprobaciones correctas, {fail_n} fallidas")
    if fail_n:
        sys.exit(1)


def cleanup_test_data():
    """Borra todo lo que empiece por zz-test / zzTestInvite (sin rutas solapadas,
    que Firebase rechaza en una misma escritura)."""
    upd = {}
    for node in ("members", "admins", "users", "ops/deleteUsers"):
        for k in (ref(node).get(shallow=True) or {}):
            if k.startswith("zz-test-"):
                upd[f"{node}/{k}"] = None
    for k in (ref("invites").get(shallow=True) or {}):
        if k.startswith("zzTestInvite") or k.startswith("zzNoExiste"):
            upd[f"invites/{k}"] = None
    if upd:
        ref("/").update(upd)
    print(f"Datos de prueba borrados ({len(upd)} nodos)")


def main():
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("rules")
    p = sp.add_parser("admin"); p.add_argument("--email", required=True); p.add_argument("--name")
    p = sp.add_parser("migrate"); p.add_argument("--email", required=True)
    sp.add_parser("test-rules")
    sp.add_parser("status")
    a = ap.parse_args()
    {"rules": cmd_rules, "admin": cmd_admin, "migrate": cmd_migrate, "test-rules": cmd_test_rules, "status": cmd_status}[a.cmd](a)


if __name__ == "__main__":
    main()
