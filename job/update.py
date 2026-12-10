"""
Precios Gasolineras - proceso automático (GitHub Actions, varias veces al día).

Qué hace en cada ejecución:
  1. Descarga del Ministerio los precios actuales de TODAS las gasolineras de
     España y genera el catálogo del buscador (site/data/stations.json).
  2. Lee de Firebase qué gasolineras sigue cada usuario.
  3. Rellena el histórico de las gasolineras recién añadidas (hasta 365 días,
     con el histórico oficial del Ministerio).
  4. Cierra los días pasados con el dato oficial y guarda el precio de hoy.
  5. Envía el email de "echa ahora" a quien lo tenga activado.
  6. Ejecuta las bajas de usuarios que haya pedido el administrador.

Uso local:
  python job/update.py --catalog-only            (solo el catálogo, sin Firebase)
  python job/update.py --sa ruta.json --db URL   (ejecución completa)
  Opciones: --no-email, --dry-run (no escribe en Firebase ni envía nada)
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import gzip
import json
import os
import smtplib
import ssl
import statistics
import sys
import time
import urllib.error
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from html import escape
from pathlib import Path
from zoneinfo import ZoneInfo

API = "https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes"
TZ = ZoneInfo("Europe/Madrid")
ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / "site" / "data" / "stations.json"
SITE_URL = os.environ.get("SITE_URL", "https://precios-gasolineras.web.app/")

# Regla de "está barato" (la misma que usaba la app local)
WINDOW_DAYS = 30
MIN_POINTS = 5
TOLERANCE = 0.01
COOLDOWN_DAYS = 3
BACKFILL_DAYS = 365
FUEL_KEY = {"Gas95": "g", "Diesel": "d"}
FUEL_NAME = {"Gas95": "Gasolina 95", "Diesel": "Diésel"}

STARTED = time.time()


def log(msg: str, level: str = "INFO") -> None:
    print(f"[{time.time() - STARTED:6.1f}s] [{level}] {msg}", flush=True)


# ---------------------------------------------------------------------------
# API del Ministerio
# ---------------------------------------------------------------------------
def _ssl_context() -> ssl.SSLContext:
    # El servidor del Ministerio usa una configuración TLS antigua que OpenSSL 3
    # rechaza por defecto (en GitHub Actions los precios salían vacíos).
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
    try:
        ctx.set_ciphers("DEFAULT@SECLEVEL=1")
    except ssl.SSLError:
        pass
    return ctx


_CTX = _ssl_context()


def http_json(url: str, retries: int = 4, timeout: int = 90):
    delay = 4
    last = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": "PreciosGasolineras/1.0 (+github.com/Fachista/precios-gasolineras)",
                "Accept": "application/json",
                "Accept-Encoding": "gzip",
            })
            with urllib.request.urlopen(req, timeout=timeout, context=_CTX) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding", "").lower() == "gzip":
                    raw = gzip.decompress(raw)
            return json.loads(raw.decode("utf-8-sig"))
        except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError, OSError) as e:
            last = e
            if attempt < retries:
                time.sleep(delay)
                delay *= 2
    raise RuntimeError(f"API no disponible tras {retries} intentos ({url}): {last}")


def price(raw) -> float | None:
    """'1,551' -> 1.551. Vacío o 0 -> None (nunca guardar 0)."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        v = round(float(s), 3)
    except ValueError:
        return None
    return v if v > 0 else None


def coord(raw) -> float | None:
    try:
        return round(float(str(raw).replace(",", ".")), 5)
    except (TypeError, ValueError):
        return None


def fetch_current() -> tuple[str, list[dict]]:
    data = http_json(f"{API}/EstacionesTerrestres/")
    lst = data.get("ListaEESSPrecio") or []
    if len(lst) < 1000:
        raise RuntimeError(f"Respuesta sospechosa: solo {len(lst)} estaciones")
    return str(data.get("Fecha", "")), lst


# ---------------------------------------------------------------------------
# Fuente de reserva: el Geoportal de Gasolineras (también del Ministerio).
# En diciembre de 2026 el servicio REST de siempre estuvo días dando error 503
# mientras el Geoportal seguía al día. Da el mismo identificador de gasolinera
# y el precio actual, pero no el histórico ni el código de municipio.
# ---------------------------------------------------------------------------
GEO_SEARCH = "https://geoportalgasolineras.es/geoportal/rest/busquedaEstaciones"
GEO_PRODUCTS = {"g": 1, "d": 4}          # 1 = Gasolina 95 E5, 4 = Gasóleo A
PROVINCES = [f"{i:02d}" for i in range(1, 53)]


def geo_search(prov: str, prod: int, retries: int = 3) -> list[dict]:
    body = {"tipoEstacion": "EESS", "idProvincia": prov, "idMunicipio": None, "idProducto": prod, "rotulo": "",
            "eessEconomicas": False, "conPlanesDescuento": False, "horarioInicial": None, "horarioFinal": None,
            "calle": "", "numero": "", "codPostal": "", "tipoVenta": None, "tipoServicio": None, "idOperador": None,
            "nombrePlan": "", "idTipoDestinatario": None}
    delay, last = 3, None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(GEO_SEARCH, data=json.dumps(body).encode(), method="POST", headers={
                "Content-Type": "application/json", "Accept": "application/json",
                "User-Agent": "PreciosGasolineras/1.0 (+github.com/Fachista/precios-gasolineras)"})
            with urllib.request.urlopen(req, timeout=60, context=_CTX) as r:
                return json.loads(r.read().decode("utf-8")).get("estaciones") or []
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(delay)
                delay *= 2
    raise RuntimeError(f"Geoportal sin respuesta (provincia {prov}, producto {prod}): {last}")


def previous_catalog() -> dict[str, dict]:
    """Último catálogo bueno (local o el publicado), por identificador."""
    raw = None
    try:
        raw = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        try:
            with urllib.request.urlopen(SITE_URL.rstrip("/") + "/data/stations.json", timeout=60) as r:
                raw = json.loads(r.read())
        except Exception as e:  # noqa: BLE001
            log(f"No hay catálogo anterior: {e}", "WARN")
            return {}
    ix = {c: i for i, c in enumerate(raw["cols"])}
    return {str(r[ix["id"]]): {c: r[i] for c, i in ix.items()} for r in raw["rows"]}


def fetch_current_geoportal() -> tuple[str, list[dict]]:
    """Precios actuales de toda España desde el Geoportal, con el mismo formato
    que el servicio REST del Ministerio (así el resto del proceso no cambia)."""
    prev = previous_catalog()
    found: dict[str, dict] = {}
    failed = 0

    def one(job):
        prov, (k, prod) = job
        return k, geo_search(prov, prod)

    jobs = [(p, kp) for p in PROVINCES for kp in GEO_PRODUCTS.items()]
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        for f in cf.as_completed([ex.submit(one, j) for j in jobs]):
            try:
                k, items = f.result()
            except Exception as e:  # noqa: BLE001
                failed += 1
                log(str(e), "WARN")
                continue
            for it in items:
                st, p = it.get("estacion") or {}, it.get("precio")
                sid = str(st.get("id") or "")
                if not sid:
                    continue
                row = found.setdefault(sid, {
                    "IDEESS": sid, "Rótulo": st.get("rotulo") or "", "Dirección": st.get("direccion") or "",
                    "Municipio": (st.get("municipio") or "").strip(), "Localidad": (st.get("localidad") or "").strip(),
                    "Provincia": (st.get("provincia") or "").strip(), "C.P.": st.get("codPostal") or "",
                    "Latitud": st.get("coordenadaY_dec"), "Longitud (WGS84)": st.get("coordenadaX_dec"),
                    "Horario": st.get("horario") or "", "IDMunicipio": (prev.get(sid) or {}).get("idm", ""),
                })
                if p is not None:
                    row["Precio Gasolina 95 E5" if k == "g" else "Precio Gasoleo A"] = p
    if len(found) < 5000 or failed > len(jobs) // 4:
        raise RuntimeError(f"Geoportal incompleto: {len(found)} gasolineras, {failed} consultas fallidas")
    # Provincias que no respondieron: se conservan las del catálogo anterior
    if failed:
        for sid, r in prev.items():
            if sid not in found:
                found[sid] = {"IDEESS": sid, "Rótulo": r["rot"], "Dirección": r["dir"], "Municipio": r["mun"], "Localidad": r["loc"],
                              "Provincia": r["prov"], "C.P.": r["cp"], "Latitud": r["lat"], "Longitud (WGS84)": r["lon"],
                              "Precio Gasolina 95 E5": r["g"], "Precio Gasoleo A": r["d"], "Horario": r["hor"], "IDMunicipio": r["idm"]}
    fecha = dt.datetime.now(TZ).strftime("%d/%m/%Y %H:%M:%S")
    return fecha, list(found.values())


def fetch_hist(day: dt.date, mun_id: str) -> list[dict]:
    data = http_json(f"{API}/EstacionesTerrestresHist/FiltroMunicipio/{day:%d-%m-%Y}/{mun_id}", retries=3, timeout=45)
    return data.get("ListaEESSPrecio") or []


def entry(st: dict) -> dict | None:
    g = price(st.get("Precio Gasolina 95 E5"))
    d = price(st.get("Precio Gasoleo A"))
    if g is None and d is None:
        return None
    out = {}
    if g is not None:
        out["g"] = g
    if d is not None:
        out["d"] = d
    return out


# ---------------------------------------------------------------------------
# Catálogo para el buscador
# ---------------------------------------------------------------------------
CATALOG_COLS = ["id", "rot", "dir", "mun", "loc", "prov", "cp", "lat", "lon", "g", "d", "hor", "idm"]


def build_catalog(fecha: str, lst: list[dict]) -> dict:
    rows = []
    for st in lst:
        e = entry(st)
        if not e:
            continue
        mun = (st.get("Municipio") or "").strip()
        loc = (st.get("Localidad") or "").strip()
        rows.append([
            str(st.get("IDEESS", "")),
            (st.get("Rótulo") or "").strip(),
            (st.get("Dirección") or "").strip(),
            mun,
            "" if loc.lower() == mun.lower() else loc.title(),
            (st.get("Provincia") or "").strip(),
            (st.get("C.P.") or "").strip(),
            coord(st.get("Latitud")),
            coord(st.get("Longitud (WGS84)")),
            e.get("g"),
            e.get("d"),
            (st.get("Horario") or "").strip(),
            str(st.get("IDMunicipio", "")),
        ])
    gen = dt.datetime.now(TZ).isoformat(timespec="seconds")
    return {"v": 1, "fecha": fecha, "gen": gen, "cols": CATALOG_COLS, "rows": rows}


def write_catalog(cat: dict) -> None:
    CATALOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = CATALOG_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(cat, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(CATALOG_PATH)
    log(f"Catálogo: {len(cat['rows'])} gasolineras, {CATALOG_PATH.stat().st_size / 1e6:.1f} MB")


def reuse_live_catalog() -> bool:
    """Si el Ministerio no responde, se reutiliza el catálogo publicado para no
    dejar el buscador vacío al desplegar."""
    try:
        with urllib.request.urlopen(SITE_URL.rstrip("/") + "/data/stations.json", timeout=60) as r:
            data = r.read()
        json.loads(data)
        CATALOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        CATALOG_PATH.write_bytes(data)
        log("Catálogo reutilizado del sitio publicado", "WARN")
        return True
    except Exception as e:  # noqa: BLE001
        log(f"No se pudo reutilizar el catálogo publicado: {e}", "WARN")
        return False


# ---------------------------------------------------------------------------
# Firebase
# ---------------------------------------------------------------------------
def db_url_from_config() -> str:
    """La URL de la base de datos es pública y vive en la configuración de la web."""
    import re
    try:
        txt = (ROOT / "site" / "js" / "config.js").read_text(encoding="utf-8")
    except OSError:
        return ""
    m = re.search(r"databaseURL:\s*'([^']*)'", txt)
    return m.group(1) if m else ""


def init_firebase(sa_path: str | None, db_url: str | None):
    import firebase_admin
    from firebase_admin import credentials

    sa_json = os.environ.get("FIREBASE_SERVICE_ACCOUNT")
    if sa_json:
        cred = credentials.Certificate(json.loads(sa_json))
    elif sa_path:
        cred = credentials.Certificate(sa_path)
    else:
        raise RuntimeError("Falta la cuenta de servicio (FIREBASE_SERVICE_ACCOUNT o --sa)")
    url = db_url or os.environ.get("FIREBASE_DB_URL") or db_url_from_config()
    if not url:
        raise RuntimeError("Falta la URL de la base de datos (site/js/config.js, FIREBASE_DB_URL o --db)")
    return firebase_admin.initialize_app(cred, {"databaseURL": url})


def db_get(path: str):
    from firebase_admin import db
    return db.reference(path).get()


def db_update(updates: dict, dry: bool) -> None:
    """Escritura multiruta en bloques (más rápido y atómico por bloque)."""
    from firebase_admin import db
    if not updates:
        return
    if dry:
        log(f"(simulación) {len(updates)} rutas sin escribir")
        return
    items = list(updates.items())
    for i in range(0, len(items), 2000):
        db.reference("/").update(dict(items[i:i + 2000]))


def load_users() -> list[dict]:
    members = db_get("members") or {}
    out = []
    for uid, m in members.items():
        if not isinstance(m, dict) or not m.get("active"):
            continue
        prof = db_get(f"users/{uid}/profile") or {}
        out.append({"uid": uid, "member": m, "profile": prof})
    return out


def watched_stations(users: list[dict]) -> set[str]:
    ids: set[str] = set()
    for u in users:
        p = u["profile"]
        if p.get("main"):
            ids.add(str(p["main"]))
        for sid in (p.get("stations") or {}):
            ids.add(str(sid))
    return ids


# ---------------------------------------------------------------------------
# Histórico
# ---------------------------------------------------------------------------
def hist_for_municipality(mun_id: str, station_ids: set[str], days: list[dt.date], workers: int = 6):
    """Descarga el histórico oficial de un municipio para varios días.
    Devuelve ({id: {fecha: entrada}}, días_fallidos)."""
    result: dict[str, dict[str, dict]] = {sid: {} for sid in station_ids}
    failed = 0

    def one(day: dt.date):
        return day, fetch_hist(day, mun_id)

    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(one, d) for d in days]
        for f in cf.as_completed(futs):
            try:
                day, lst = f.result()
            except Exception as e:  # noqa: BLE001
                failed += 1
                log(f"Histórico municipio {mun_id}: {e}", "WARN")
                continue
            key = day.isoformat()
            for st in lst:
                sid = str(st.get("IDEESS", ""))
                if sid in result:
                    e = entry(st)
                    if e:
                        result[sid][key] = e
    return result, failed


def backfill(new_ids: set[str], by_id: dict[str, dict], today: dt.date, dry: bool, days_back: int = BACKFILL_DAYS) -> None:
    if not new_ids:
        return
    groups: dict[str, set[str]] = {}
    for sid in new_ids:
        st = by_id.get(sid)
        if not st:
            log(f"Gasolinera {sid} no está en el listado actual; se intentará en la próxima ejecución", "WARN")
            continue
        groups.setdefault(str(st.get("IDMunicipio")), set()).add(sid)
    days = [today - dt.timedelta(days=i) for i in range(days_back, 0, -1)]
    for mun_id, sids in groups.items():
        log(f"Rellenando histórico de {len(sids)} gasolinera(s) del municipio {mun_id} ({len(days)} días)…")
        data, failed = hist_for_municipality(mun_id, sids, days)
        updates = {}
        for sid, series in data.items():
            for day, e in series.items():
                updates[f"prices/{sid}/{day}"] = e
        ok = failed <= len(days) * 0.2
        for sid in sids:
            st = by_id[sid]
            first = min(data[sid]) if data[sid] else None
            if ok:
                updates[f"stationsMeta/{sid}"] = {
                    "histFrom": first or today.isoformat(),
                    "mun": str(st.get("IDMunicipio", "")),
                    "name": (st.get("Rótulo") or "").strip(),
                }
        db_update(updates, dry)
        log(f"  {sum(len(v) for v in data.values())} precios guardados, {failed} días sin respuesta"
            + ("" if ok else " (se reintentará)"), "OK" if ok else "WARN")


def hist_available(today: dt.date) -> bool:
    """Comprobación rápida del histórico oficial antes de lanzar cientos de
    consultas (si está caído, cada una tardaría ~12 s en rendirse)."""
    try:
        http_json(f"{API}/EstacionesTerrestresHist/FiltroMunicipio/{today - dt.timedelta(days=1):%d-%m-%Y}/8082", retries=2, timeout=30)
        return True
    except Exception as e:  # noqa: BLE001
        log(f"Histórico oficial no disponible: {e}", "WARN")
        return False


def finalize_days(watched: set[str], by_id: dict[str, dict], today: dt.date, dry: bool) -> None:
    """Cierra los días pasados con el dato oficial del Ministerio (también
    recupera los días en que no se ejecutó la tarea)."""
    yesterday = today - dt.timedelta(days=1)
    last = db_get("meta/finalized")
    try:
        start = dt.date.fromisoformat(last) + dt.timedelta(days=1) if last else yesterday
    except ValueError:
        start = yesterday
    # Hasta 45 días atrás: si el Ministerio pasa días caído, al volver se
    # recuperan los días que faltan
    start = max(start, today - dt.timedelta(days=45))
    if start > yesterday:
        return
    groups: dict[str, set[str]] = {}
    for sid in watched:
        st = by_id.get(sid)
        if st:
            groups.setdefault(str(st.get("IDMunicipio")), set()).add(sid)
    day = start
    while day <= yesterday:
        updates = {}
        ok = True
        for mun_id, sids in groups.items():
            data, failed = hist_for_municipality(mun_id, sids, [day], workers=1)
            if failed:
                ok = False
                break
            for sid, series in data.items():
                for k, e in series.items():
                    updates[f"prices/{sid}/{k}"] = e
        if not ok:
            log(f"No se pudo cerrar el día {day}; se reintentará", "WARN")
            break
        updates["meta/finalized"] = day.isoformat()
        db_update(updates, dry)
        log(f"Día {day} cerrado con el dato oficial", "OK")
        day += dt.timedelta(days=1)


# ---------------------------------------------------------------------------
# Avisos por email
# ---------------------------------------------------------------------------
def test_cheap(series: dict[str, dict], fuel: str, today: dt.date) -> dict:
    k = FUEL_KEY[fuel]
    cut = (today - dt.timedelta(days=WINDOW_DAYS)).isoformat()
    rows = sorted(series.items())
    vals = [e[k] for d, e in rows if d >= cut and isinstance(e, dict) and e.get(k) is not None]
    if len(vals) < MIN_POINTS or not rows:
        return {"cheap": False, "reason": f"histórico insuficiente ({len(vals)}/{MIN_POINTS})"}
    last_date, last = rows[-1]
    p = last.get(k) if isinstance(last, dict) else None
    if p is None:
        return {"cheap": False, "reason": "sin precio hoy"}
    mn = min(vals)
    avg = round(statistics.fmean(vals), 3)
    cheap = p <= mn + TOLERANCE and p < avg
    return {"cheap": cheap, "price": p, "min": mn, "avg": avg, "date": last_date,
            "reason": f"hoy={p:.3f} min={mn:.3f} media={avg:.3f}"}


def fmt_eur(v: float, dec: int = 3) -> str:
    return f"{v:.{dec}f}".replace(".", ",")


def nice_name(raw: str) -> str:
    special = {"BONAREA": "bonÀrea", "BP": "BP", "E.LECLERC": "E.Leclerc"}
    s = (raw or "").strip()
    if s.upper() in special:
        return special[s.upper()]
    return s.title() if s.isupper() else s


def build_email(user: dict, fuel: str, ev: dict, st_name: str, others: list[tuple[str, float]]) -> tuple[str, str]:
    name = (user["profile"].get("name") or user["member"].get("name") or "").split(" ")[0]
    fuel_name = FUEL_NAME[fuel]
    subject = f"{fuel_name} barata en {st_name}: {fmt_eur(ev['price'])} €"
    below = round((ev["avg"] - ev["price"]) * 100, 1)
    rows = ""
    for nm, p in others[:4]:
        diff = round((p - ev["price"]) * 100, 1)
        diff_txt = f"+{fmt_eur(diff, 1)} cts" if diff > 0 else (f"{fmt_eur(diff, 1)} cts" if diff < 0 else "igual")
        rows += (f"<tr><td style='padding:7px 0;color:#334155'>{escape(nm)}</td>"
                 f"<td style='padding:7px 0;text-align:right;color:#0f172a;font-weight:600'>{fmt_eur(p)} €</td>"
                 f"<td style='padding:7px 0 7px 12px;text-align:right;color:#64748b;font-size:13px'>{diff_txt}</td></tr>")
    others_html = ""
    if rows:
        others_html = ("<div style='margin-top:22px;padding-top:18px;border-top:1px solid #e2e8f0'>"
                       "<div style='font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;font-weight:700;margin-bottom:6px'>Tus otras gasolineras hoy</div>"
                       f"<table style='width:100%;border-collapse:collapse;font-size:14px'>{rows}</table></div>")
    hello = f"Hola {escape(name)}," if name else "Hola,"
    html = f"""<div style="background:#f1f5f9;padding:28px 12px;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
  <div style="background:linear-gradient(135deg,#059669,#0ea5e9);padding:26px 28px;color:#ffffff">
    <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;opacity:.9">Precios Gasolineras</div>
    <div style="font-size:28px;font-weight:800;margin-top:6px;letter-spacing:-.02em">ECHA AHORA</div>
  </div>
  <div style="padding:26px 28px">
    <p style="margin:0 0 14px;color:#334155;font-size:15px">{hello} la {fuel_name.lower()} en <b>{escape(st_name)}</b> está en su mínimo de los últimos 30 días.</p>
    <div style="font-size:44px;font-weight:800;color:#0f172a;letter-spacing:-.03em;line-height:1.1">{fmt_eur(ev['price'])} <span style="font-size:18px;color:#64748b;font-weight:600">€/L</span></div>
    <div style="margin-top:8px;color:#059669;font-weight:700;font-size:14px">{fmt_eur(below, 1)} cts por debajo de su media de 30 días ({fmt_eur(ev['avg'])} €)</div>
    {others_html}
    <div style="margin-top:26px"><a href="{escape(SITE_URL)}" style="display:inline-block;background:#0ea5e9;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:999px;font-size:15px">Abrir Precios Gasolineras</a></div>
  </div>
  <div style="padding:16px 28px;background:#f8fafc;color:#94a3b8;font-size:12px;line-height:1.6">
    Datos oficiales del Ministerio para la Transición Ecológica. Puedes desactivar estos avisos en Ajustes.
  </div>
</div></div>"""
    return subject, html


def send_email(to: str, subject: str, html: str) -> None:
    user = os.environ.get("GMAIL_USER", "").strip()
    pwd = os.environ.get("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    if not user or not pwd:
        raise RuntimeError("Gmail sin configurar (GMAIL_USER / GMAIL_APP_PASSWORD)")
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = formataddr(("Precios Gasolineras", user))
    msg["To"] = to
    msg.attach(MIMEText(html, "html", "utf-8"))
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=30) as s:
        s.starttls(context=ssl.create_default_context())
        s.login(user, pwd)
        s.sendmail(user, [to], msg.as_string())


def process_alerts(users: list[dict], by_id: dict[str, dict], today: dt.date, dry: bool, no_email: bool) -> None:
    hour = dt.datetime.now(TZ).hour
    if not (7 <= hour <= 22):
        log("Fuera de horario de avisos (7-22 h)")
        return
    for u in users:
        p = u["profile"]
        alerts = p.get("alerts") or {}
        main = str(p.get("main") or "")
        email = (alerts.get("email") or u["member"].get("email") or "").strip()
        if not alerts.get("enabled") or not main or "@" not in email:
            continue
        fuel = p.get("fuel") if p.get("fuel") in FUEL_KEY else "Gas95"
        cut = (today - dt.timedelta(days=WINDOW_DAYS + 2)).isoformat()
        from firebase_admin import db
        series = db.reference(f"prices/{main}").order_by_key().start_at(cut).get() or {}
        ev = test_cheap(series, fuel, today)
        who = u["member"].get("name") or u["uid"]
        if not ev.get("cheap"):
            log(f"{who}: sin aviso ({ev['reason']})")
            continue
        if ev["date"] != today.isoformat():
            log(f"{who}: dato no actualizado ({ev['date']}); sin aviso")
            continue
        state = db_get(f"users/{u['uid']}/alertState") or {}
        last_date = state.get("lastDate")
        last_price = float(state.get(f"last{fuel}") or 0)
        days_since = (today - dt.date.fromisoformat(last_date)).days if last_date else 9999
        cheaper = last_price == 0 or ev["price"] < last_price - 0.0001
        if days_since < COOLDOWN_DAYS and not cheaper:
            log(f"{who}: barato, pero ya avisado hace {days_since} día(s)")
            continue
        k = FUEL_KEY[fuel]
        st = by_id.get(main) or {}
        st_name = f"{nice_name(st.get('Rótulo', ''))} {st.get('Municipio', '')}".strip() or "tu gasolinera"
        others = []
        for sid in (p.get("stations") or {}):
            if str(sid) == main:
                continue
            o = by_id.get(str(sid))
            e = entry(o) if o else None
            if e and e.get(k) is not None:
                others.append((f"{nice_name(o.get('Rótulo', ''))} · {o.get('Municipio', '')}", e[k]))
        others.sort(key=lambda t: t[1])
        subject, html = build_email(u, fuel, ev, st_name, others)
        if dry or no_email:
            log(f"{who}: (simulación) email '{subject}' a {email}")
            continue
        try:
            send_email(email, subject, html)
            log(f"{who}: email enviado a {email}", "OK")
            db_update({f"users/{u['uid']}/alertState": {
                "lastDate": today.isoformat(),
                "lastGas95": ev["price"] if fuel == "Gas95" else state.get("lastGas95", 0),
                "lastDiesel": ev["price"] if fuel == "Diesel" else state.get("lastDiesel", 0),
            }}, dry)
        except Exception as e:  # noqa: BLE001
            log(f"{who}: fallo al enviar el email: {e}", "ERROR")


# ---------------------------------------------------------------------------
# Bajas de usuarios pedidas por el administrador
# ---------------------------------------------------------------------------
def process_deletions(dry: bool) -> None:
    from firebase_admin import auth
    ops = db_get("ops/deleteUsers") or {}
    admins = db_get("admins") or {}
    for uid in ops:
        if admins.get(uid):
            log(f"Baja ignorada: {uid} es administrador", "WARN")
            db_update({f"ops/deleteUsers/{uid}": None}, dry)
            continue
        if dry:
            log(f"(simulación) baja de {uid}")
            continue
        try:
            auth.delete_user(uid)
        except auth.UserNotFoundError:
            pass
        db_update({f"users/{uid}": None, f"members/{uid}": None, f"ops/deleteUsers/{uid}": None}, dry)
        log(f"Usuario {uid} eliminado", "OK")


def process_cleanup(dry: bool) -> None:
    """Seguridad: cualquier cuenta creada sin invitación (no está en 'members')
    no puede ver nada por las reglas, y además se borra pasadas 24 h. También
    se borran las invitaciones caducadas hace más de 30 días."""
    from firebase_admin import auth
    members = db_get("members") or {}
    admins = db_get("admins") or {}
    now_ms = time.time() * 1000
    removed = 0
    for u in auth.list_users().iterate_all():
        if u.uid in members or admins.get(u.uid):
            continue
        created = (u.user_metadata.creation_timestamp or now_ms)
        if now_ms - created < 24 * 3600 * 1000:
            continue
        if dry:
            log(f"(simulación) se borraría la cuenta sin invitación {u.email}")
            continue
        try:
            auth.delete_user(u.uid)
            removed += 1
            log(f"Cuenta sin invitación borrada: {u.email}", "WARN")
        except Exception as e:  # noqa: BLE001
            log(f"No se pudo borrar {u.uid}: {e}", "ERROR")
    invites = db_get("invites") or {}
    old = {f"invites/{c}": None for c, i in invites.items()
           if isinstance(i, dict) and not i.get("usedBy") and (i.get("expires") or 0) < now_ms - 30 * 864e5}
    db_update(old, dry)
    if removed or old:
        log(f"Limpieza: {removed} cuenta(s) sin invitación y {len(old)} invitación(es) caducadas")


# ---------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog-only", action="store_true")
    ap.add_argument("--sa")
    ap.add_argument("--db")
    ap.add_argument("--no-email", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    today = dt.datetime.now(TZ).date()
    errors = 0
    by_id: dict[str, dict] = {}
    fecha, source = "", ""
    for name, fetch in (("ministerio", fetch_current), ("geoportal", fetch_current_geoportal)):
        try:
            fecha, lst = fetch()
            by_id = {str(s.get("IDEESS")): s for s in lst}
            source = name
            log(f"Precios actuales: {len(lst)} gasolineras ({name}: {fecha})", "OK")
            write_catalog(build_catalog(fecha, lst))
            break
        except Exception as e:  # noqa: BLE001
            log(f"Sin precios del {name}: {e}", "WARN")
    if not by_id:
        log("No se pudieron descargar los precios actuales de ninguna fuente", "ERROR")
        if not CATALOG_PATH.exists():
            reuse_live_catalog()

    # El proceso solo "falla" (y GitHub avisa por email) si no hay precios de hoy
    if a.catalog_only:
        return 0 if by_id else 1

    init_firebase(a.sa, a.db)
    users = load_users()
    watched = watched_stations(users)
    log(f"{len(users)} usuario(s) activo(s), {len(watched)} gasolinera(s) seguidas")

    if by_id:
        if hist_available(today):
            meta = db_get("stationsMeta") or {}
            new_ids = {sid for sid in watched if not (meta.get(sid) or {}).get("histFrom")}
            try:
                backfill(new_ids, by_id, today, a.dry_run)
            except Exception as e:  # noqa: BLE001
                errors += 1
                log(f"Error rellenando histórico: {e}", "ERROR")
            try:
                finalize_days(watched, by_id, today, a.dry_run)
            except Exception as e:  # noqa: BLE001
                errors += 1
                log(f"Error cerrando días: {e}", "ERROR")
        else:
            errors += 1
        updates = {}
        for sid in watched:
            e = entry(by_id[sid]) if sid in by_id else None
            if e:
                updates[f"prices/{sid}/{today.isoformat()}"] = e
        db_update(updates, a.dry_run)
        log(f"Precio de hoy guardado para {len(updates)} gasolinera(s)", "OK")
        try:
            process_alerts(users, by_id, today, a.dry_run, a.no_email)
        except Exception as e:  # noqa: BLE001
            errors += 1
            log(f"Error en avisos: {e}", "ERROR")

    try:
        process_deletions(a.dry_run)
    except Exception as e:  # noqa: BLE001
        errors += 1
        log(f"Error en bajas: {e}", "ERROR")
    try:
        process_cleanup(a.dry_run)
    except Exception as e:  # noqa: BLE001
        errors += 1
        log(f"Error en la limpieza: {e}", "ERROR")

    db_update({"meta/lastRun": {
        "at": dt.datetime.now(TZ).isoformat(timespec="seconds"),
        "fecha": fecha, "source": source or "ninguna", "ok": errors == 0, "watched": len(watched),
    }}, a.dry_run)
    log("Fin" + (f" con {errors} aviso(s)" if errors else ""), "OK" if not errors else "WARN")
    return 0 if by_id else 1


if __name__ == "__main__":
    sys.exit(main())
