"""Avisos Bolsa: qué va a pasar, a qué hora y cómo puede afectar al S&P 500.

python avisos.py          genera docs/datos.json y docs/estado.json (parte del estado local)
python avisos.py --nube   lo mismo partiendo del estado publicado, y programa los avisos al móvil
python avisos.py --prueba manda un aviso de ejemplo al móvil
python avisos.py --canal  enseña el nombre del canal (es secreto: quien lo sepa ve los avisos)

Se usa el Python de Precios Gasolineras (firebase-admin y tzdata).
"""
import hashlib
import hmac
import json
import os
import re
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from catalogo import BLS, EVENTOS, clasificar
from publicar import cuenta, direccion

DOCS = Path(__file__).resolve().parent / "docs"
UTC = timezone.utc
MADRID = ZoneInfo("Europe/Madrid")
FUENTES = {
    "semana": "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
    "fed": "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
    "bea": "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics",
    "sp": "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?range=1y&interval=1d",
}
MESES = ["january", "february", "march", "april", "may", "june", "july", "august",
         "september", "october", "november", "december"]


# ---------- utilidades ----------
def escribir(ruta, texto):
    tmp = ruta.with_name(ruta.name + ".tmp")
    tmp.write_text(texto, encoding="utf-8")
    os.replace(tmp, ruta)


def nueva_york(dia, hora, minuto):
    """Hora de Nueva York a UTC (cambio: 2.º domingo de marzo, 1.º de noviembre)."""
    marzo, nov = date(dia.year, 3, 8), date(dia.year, 11, 1)
    verano = marzo + timedelta((6 - marzo.weekday()) % 7) <= dia < nov + timedelta((6 - nov.weekday()) % 7)
    return datetime(dia.year, dia.month, dia.day, hora, minuto, tzinfo=UTC) + timedelta(hours=4 if verano else 5)


def dia_ny(cuando):
    return (cuando - timedelta(hours=5)).date()


def numero(txt):
    """0.2% -> 0,2 %   190K -> 190.000   7.12M -> 7,12 millones"""
    m = re.fullmatch(r"\s*<?(-?\d+(?:\.\d+)?)([%KMB]?)\s*", txt or "")
    if not m:
        return ""
    n, u = m.groups()
    if u == "K":
        return f"{round(float(n) * 1000):,}".replace(",", ".")
    return n.replace(".", ",") + {"%": " %", "M": " millones", "B": " mil millones", "": ""}[u]


# ---------- lectura de cada fuente ----------
def leer_fed(html):
    """Último día de cada reunión de la Fed, a las 14:00 de Nueva York."""
    t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
    trozos = re.split(r"(20\d\d) FOMC Meetings", t)
    salida = []
    for anio, trozo in zip(trozos[1::2], trozos[2::2]):
        for mes, d1, d2 in re.findall(r"\b([A-Z][a-z]+(?:/[A-Z][a-z]+)?) (\d{1,2})-(\d{1,2})\b(?!, 20)", trozo):
            nombre = mes.split("/")[-1].lower()
            num = next((i for i, m in enumerate(MESES, 1) if m.startswith(nombre)), 0)
            if num and (int(d2) - int(d1) == 1 or "/" in mes):
                salida.append(nueva_york(date(int(anio), num, int(d2)), 14, 0))
    return sorted(set(salida))


def leer_bea(ics):
    salida = []
    for bloque in re.sub(r"\r?\n[ \t]", "", ics).split("BEGIN:VEVENT")[1:]:
        t = re.search(r"SUMMARY[^:]*:(.*)", bloque)
        f = re.search(r"DTSTART[^:]*:(\d{8}T\d{6})Z", bloque)
        if not (t and f):
            continue
        clave = "pib" if t[1].startswith("GDP (") else "pce" if t[1].startswith("Personal Income and Outlays") else None
        if clave:
            salida.append((clave, datetime.strptime(f[1], "%Y%m%dT%H%M%S").replace(tzinfo=UTC)))
    return salida


def leer_precio(texto):
    r = json.loads(texto)["chart"]["result"][0]
    cierres = [(datetime.fromtimestamp(t, UTC), c)
               for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c]
    precio, maximo = r["meta"]["regularMarketPrice"], r["meta"]["fiftyTwoWeekHigh"]
    dias = {dia_ny(b[0]).isoformat(): round((b[1] / a[1] - 1) * 100, 2) for a, b in zip(cierres, cierres[1:])}
    return {"precio": precio, "caida": round((precio / maximo - 1) * 100, 1),
            "serie": [round(c, 1) for _, c in cierres[-66:]], "dias": dias}


# ---------- unir todo ----------
def reunir(ahora, semana, fed, bea):
    """Un evento por tipo y día; el calendario semanal añade la previsión."""
    ev = {}

    def poner(clave, cuando):
        k = f"{clave}|{dia_ny(cuando)}"
        return ev.setdefault(k, {"id": k, "clave": clave, "cuando": cuando, "prev": "", "antes": "", "_p": 999})

    for cuando in fed:
        poner("fed", cuando)
    for clave, cuando in bea:
        poner(clave, cuando)
    for clave, dias in BLS.items():
        for d in dias:
            poner(clave, nueva_york(date.fromisoformat(d), 8, 30))
    for x in semana:
        c = clasificar(x["title"], x["impact"]) if x.get("country") == "USD" else None
        if not c:
            continue
        cuando = datetime.fromisoformat(x["date"]).astimezone(UTC)
        e = poner(c[0], cuando)
        if c[1] < e["_p"]:
            e.update(_p=c[1], cuando=cuando, prev=numero(x.get("forecast")), antes=numero(x.get("previous")))
            if c[0] == "otro":
                e["titulo"] = x["title"]
    salida = []
    for e in ev.values():
        if not ahora - timedelta(days=30) <= e["cuando"] <= ahora + timedelta(days=400):
            continue
        cat = EVENTOS[e["clave"]]
        par = cat["con"] if e["prev"] and cat["con"] else cat["sin"]
        salida.append({"id": e["id"], "cuando": e["cuando"].isoformat(), "nombre": e.get("titulo") or cat["nombre"],
                       "que": cat["que"], "nivel": cat["nivel"], "claro": cat["claro"], "icono": cat["icono"],
                       "prev": e["prev"], "antes": e["antes"],
                       "sube": par[0].format(p=e["prev"]), "baja": par[1].format(p=e["prev"])})
    return sorted(salida, key=lambda e: (e["cuando"], -e["nivel"]))


def bajar(nombre):
    """Lo leído de la fuente, o None si falla o viene roto (entonces vale lo anterior)."""
    try:
        pet = urllib.request.Request(FUENTES[nombre], headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(pet, timeout=20) as r:
            return leer(nombre, r.read().decode("utf-8", "replace"))
    except Exception as e:
        print(f"{nombre}: {e}")
        return None


def leer(nombre, texto):
    if nombre == "semana":
        lista = [x for x in json.loads(texto) if x.get("country") == "USD"]
        for x in lista:
            datetime.fromisoformat(x["date"]), x["title"], x["impact"]
        return lista or None
    if nombre == "fed":
        return [f.isoformat() for f in leer_fed(texto)] or None
    if nombre == "bea":
        return [[k, f.isoformat()] for k, f in leer_bea(texto)] or None
    return leer_precio(texto)


def estado_anterior(nube):
    if not nube:
        try:
            return json.loads((DOCS / "estado.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
    try:
        with urllib.request.urlopen(direccion() + "/estado.json", timeout=20) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {}
        raise  # sin estado se perderían fechas y se repetirían avisos: mejor no publicar


def juntar_semanas(antes, nuevos, ahora):
    """La semana actual sustituye a la guardada; las anteriores se conservan 35 días."""
    if nuevos:
        desde, hasta = min(x["date"] for x in nuevos)[:10], max(x["date"] for x in nuevos)[:10]
        antes = [x for x in antes if not desde <= x["date"][:10] <= hasta]
    limite = (ahora - timedelta(days=35)).isoformat()
    return [x for x in antes + (nuevos or []) if x["date"] > limite]


def actualizar(ahora, antes, leido):
    est = {k: leido.get(k) or antes.get(k) or [] for k in ("fed", "bea")}
    est["sp"] = leido.get("sp") or antes.get("sp")
    est["semanas"] = juntar_semanas(antes.get("semanas", []), leido.get("semana"), ahora)
    est["avisados"] = antes.get("avisados", [])
    if not est["fed"] or not est["bea"]:
        raise SystemExit("Faltan las fechas de la Fed o de la BEA: no se genera nada")
    eventos = reunir(ahora, est["semanas"], [datetime.fromisoformat(f) for f in est["fed"]],
                     [(k, datetime.fromisoformat(f)) for k, f in est["bea"]])
    sp = est["sp"]
    for e in eventos:
        cuando = datetime.fromisoformat(e["cuando"])
        if sp and cuando < ahora:
            e["dia"] = sp["dias"].get(dia_ny(cuando).isoformat())
    datos = {"generado": ahora.isoformat(), "eventos": eventos,
             "sp": {k: v for k, v in sp.items() if k != "dias"} if sp else None}
    return datos, est


# ---------- avisos al móvil (ntfy) ----------
def canal():
    """Nombre secreto sacado de la clave de Firebase: igual en el PC y en la nube, sin guardar otra."""
    n = hmac.new(cuenta()["private_key"].encode(), b"avisos-bolsa", hashlib.sha256).hexdigest()
    return "bolsa-" + n[:16]


def pendientes(eventos, ahora, hechos, margen=timedelta(hours=6)):
    """Avisos que tocan en las próximas horas: la víspera a las 18:00 (los fuertes) y una hora antes.

    Se programan con margen porque el robot de GitHub se retrasa; ntfy los entrega a su hora.
    """
    salida = []
    for e in eventos:
        cuando = datetime.fromisoformat(e["cuando"]).astimezone(MADRID)
        if e["nivel"] < 2 or cuando - ahora < timedelta(minutes=5):
            continue
        ayer = cuando.date() - timedelta(days=1)
        vispera = datetime(ayer.year, ayer.month, ayer.day, 18, tzinfo=MADRID)
        for tipo, toca in (("vispera", vispera), ("hora", cuando - timedelta(hours=1))):
            if tipo == "vispera" and (e["nivel"] < 3 or toca < ahora - timedelta(hours=3)):
                continue
            if toca > ahora + margen or f"{e['id']}|{tipo}" in hechos:
                continue
            dia = "Mañana a" if tipo == "vispera" else "A"
            salida.append((f"{e['id']}|{tipo}", toca if toca > ahora + timedelta(seconds=30) else None,
                           f"{dia} las {cuando:%H:%M}: {e['nombre']}",
                           f"Puede subir: {e['sube']}\nPuede bajar: {e['baja']}"))
    return salida


def mandar(titulo, texto, toca=None):
    cuerpo = {"topic": canal(), "title": titulo, "message": texto, "click": direccion(), "priority": 4}
    if toca:
        cuerpo["delay"] = str(int(toca.timestamp()))
    pet = urllib.request.Request("https://ntfy.sh/", data=json.dumps(cuerpo).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(pet, timeout=20) as r:
        return r.status == 200


def principal():
    if "--canal" in sys.argv:
        print(canal())
        return
    if "--prueba" in sys.argv:
        mandar("Avisos Bolsa funciona", "Así te llegarán los avisos")
        return
    nube = "--nube" in sys.argv
    ahora = datetime.now(MADRID)
    antes = estado_anterior(nube)
    with ThreadPoolExecutor(4) as p:
        leido = dict(zip(FUENTES, p.map(bajar, FUENTES)))
    datos, est = actualizar(ahora, antes, leido)
    if nube:
        for ident, toca, titulo, texto in pendientes(datos["eventos"], ahora, est["avisados"]):
            try:
                mandar(titulo, texto, toca)
                est["avisados"] = (est["avisados"] + [ident])[-200:]
            except OSError as e:  # no se apunta: lo reintenta la próxima vez
                print(f"aviso {ident}: {e}")
    escribir(DOCS / "datos.json", json.dumps(datos, ensure_ascii=False))
    escribir(DOCS / "estado.json", json.dumps(est, ensure_ascii=False))
    print(f"{len(datos['eventos'])} eventos; fuentes caídas: {[k for k, v in leido.items() if not v] or 'ninguna'}")


if __name__ == "__main__":
    principal()
