"""py pruebas.py — comprueba fechas, lectura de fuentes y avisos, sin internet."""
from datetime import date, datetime, timedelta, timezone
import avisos as a

UTC = timezone.utc
MAD = a.MADRID
n = 0


def ok(c, que):
    global n
    assert c, que
    n += 1


ok(a.nueva_york(date(2027, 1, 8), 8, 30) == datetime(2027, 1, 8, 13, 30, tzinfo=UTC), "invierno")
ok(a.nueva_york(date(2027, 3, 13), 8, 30).hour == 13, "víspera del cambio de marzo")
ok(a.nueva_york(date(2027, 3, 14), 8, 30).hour == 12, "cambio de marzo")
ok(a.nueva_york(date(2027, 11, 6), 8, 30).hour == 12, "víspera del cambio de noviembre")
ok(a.nueva_york(date(2027, 11, 7), 8, 30).hour == 13, "cambio de noviembre")
for x, y in [("0.2%", "0,2 %"), ("190K", "190.000"), ("1.3K", "1.300"), ("7.12M", "7,12 millones"), ("101.6", "101,6"), ("", ""), (None, ""), ("raro", "")]:
    ok(a.numero(x) == y, f"numero {x}")
fed = a.leer_fed("<b>2027 FOMC Meetings</b> January 26-27 March 16-17* April/May 30-1 June 8-9* Note: A meeting is scheduled for January 25-26, 2028.")
ok([f.date().isoformat() for f in fed] == ["2027-01-27", "2027-03-17", "2027-05-01", "2027-06-09"], f"fed {fed}")
ok(a.leer_fed("basura") == [], "fed rota")
bea = a.leer_bea("BEGIN:VEVENT\nSUMMARY:Personal Income and Outlays\\, December\nDTSTART:20270128T133000Z\nBEGIN:VEVENT\nSUMMARY:State GDP\nDTSTART:20270128T133000Z")
ok(len(bea) == 1 and bea[0][0] == "pce", "bea")
for malo in ("", "<html>", "{}", "[]"):
    for f in a.FUENTES:
        try:
            r = a.leer(f, malo)
        except Exception:
            r = None
        ok(not r, f"respuesta rota {f} {malo}")

ahora = datetime(2027, 1, 7, 17, 0, tzinfo=MAD)
D = "2027-01-08T08:30:00-05:00"
sem = [dict(title=t, country=p, date=D, impact="High", forecast=f, previous="1K") for t, p, f in
       [("Unemployment Rate", "USD", "4.4%"), ("Non-Farm Employment Change", "USD", "70K"), ("CPI m/m", "GBP", "1%")]]
ev = a.reunir(ahora, sem, [], [])
hoy = [e for e in ev if e["id"] == "empleo|2027-01-08"]
ok(len(hoy) == 1 and hoy[0]["prev"] == "70.000", "se juntan y manda el dato principal")
ok("70.000" in hoy[0]["sube"], "previsión en el texto")
ipc = [e for e in ev if e["id"].startswith("ipc")]
ok(len(ipc) == 12 and not any(e["prev"] for e in ipc), "la inflación británica no entra")
ok(a.reunir(ahora, [], [], [])[0]["prev"] == "", "sin previsión")
H = lambda **k: timedelta(**k)
ok(a.pendientes(ev, ahora - H(hours=6), []) == [], "falta demasiado")
v = a.pendientes(ev, ahora, [])
ok(len(v) == 1 and v[0][1].hour == 18 and v[0][2].startswith("Mañana a las 14:30"), "víspera programada")
ok(a.pendientes(ev, ahora + H(hours=2), [])[0][1] is None, "robot retrasado: víspera al momento")
ok(a.pendientes(ev, ahora + H(hours=5), []) == [], "víspera ya sin sentido")
ok(a.pendientes(ev, ahora, [v[0][0]]) == [], "no repite")
h = a.pendientes(ev, ahora + H(hours=16), [v[0][0]])
ok(len(h) == 1 and (h[0][1].hour, h[0][1].minute) == (13, 30) and h[0][2].startswith("A las 14:30"), "una hora antes")
ok(a.pendientes(ev, ahora + H(hours=21), [])[0][1] is None, "a menos de una hora, al momento")
ok(a.pendientes(ev, ahora + H(hours=22), []) == [], "ya pasado")

F = ["2027-01-27T19:00:00+00:00"]
B = [["pce", "2027-01-28T13:30:00+00:00"]]
antes = {"fed": F, "bea": B, "semanas": sem[:1], "avisados": ["x"], "sp": {"precio": 1, "caida": 0, "serie": [1], "dias": {}}}
datos, est = a.actualizar(ahora, antes, {})
ok(est["fed"] == F and est["avisados"] == ["x"] and est["semanas"] == sem[:1] and est["sp"], "con todo caído se conserva lo anterior")
ok("dias" not in datos["sp"], "la web no recibe datos de más")
ok(a.juntar_semanas(sem[:1], sem[1:2], ahora) == sem[1:2], "la semana nueva sustituye")
try:
    a.actualizar(ahora, {}, {})
    ok(False, "sin fechas debe parar")
except SystemExit:
    n += 1
for k, c in a.EVENTOS.items():
    ok(c["nivel"] in (1, 2, 3) and len(c["sin"]) == 2 and (not c["con"] or all("{p}" in t for t in c["con"])), k)
print(f"{n} comprobaciones correctas")
