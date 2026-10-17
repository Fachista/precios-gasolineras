"""Lectura de los datos de la app local antigua (C:\\claude\\GasolineraUtebo).

Solo lee: nunca modifica los ficheros originales.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

LEGACY = Path(r"C:\claude\GasolineraUtebo")


def _f(s: str):
    s = (s or "").strip()
    if not s:
        return None
    try:
        v = round(float(s), 3)
    except ValueError:
        return None
    return v if v > 0 else None


def read_csv(name: str) -> list[dict]:
    p = LEGACY / name
    if not p.exists():
        return []
    with p.open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def config() -> dict:
    return json.loads((LEGACY / "config.json").read_text(encoding="utf-8-sig"))


def main_station_id() -> str:
    return str(config()["Station"]["IDEESS"])


def price_history() -> dict[str, dict[str, dict]]:
    """{id: {fecha: {g, d}}} con el histórico de bonArea y de Utebo."""
    out: dict[str, dict[str, dict]] = {}
    main = main_station_id()
    for r in read_csv("history.csv"):
        e = {k: v for k, v in (("g", _f(r.get("Gas95"))), ("d", _f(r.get("Diesel")))) if v is not None}
        if e:
            out.setdefault(main, {})[r["Date"]] = e
    for r in read_csv("utebo_history.csv"):
        e = {k: v for k, v in (("g", _f(r.get("Gas95"))), ("d", _f(r.get("Diesel")))) if v is not None}
        if e:
            out.setdefault(str(r["IDEESS"]), {}).setdefault(r["Date"], e)
    return out


def stations() -> list[str]:
    data = json.loads((LEGACY / "utebo_stations.json").read_text(encoding="utf-8-sig"))
    ids = [str(s["IDEESS"]) for s in data.get("Estaciones", [])]
    main = main_station_id()
    if main not in ids:
        ids.insert(0, main)
    return ids


def refills() -> list[dict]:
    main = main_station_id()
    out = []
    for i, r in enumerate(read_csv("refills.csv")):
        eur = _f(r.get("Eur"))
        ppl = _f(r.get("PricePerL"))
        if not eur or not ppl or r.get("Type") not in ("Gas95", "Diesel"):
            continue
        rec = {"date": r["Date"], "type": r["Type"], "eur": round(eur, 2), "ppl": ppl, "station": main}
        km = (r.get("Km") or "").strip()
        if km:
            rec["km"] = int(round(float(km)))
            rec["kmEst"] = (r.get("KmEst") or "").strip() == "1"
        notes = (r.get("Notes") or "").strip()
        if notes:
            rec["notes"] = notes[:120]
        out.append(rec)
    return out


def car() -> dict:
    c = config().get("Car") or {}
    return {
        "initialKm": int(c.get("InitialKm") or 0),
        "consumo": float(c.get("ConsumoL100") or 6),
        "tank": int(c.get("TankLiters") or 41),   # Nissan Micra: 41 L (valor por defecto de la app antigua)
    }


def alert_state() -> dict:
    p = LEGACY / "state.json"
    if not p.exists():
        return {}
    s = json.loads(p.read_text(encoding="utf-8-sig"))
    return {"lastDate": s.get("LastAlertDate") or "", "lastGas95": s.get("LastAlert95") or 0, "lastDiesel": s.get("LastAlertDiesel") or 0}


def gmail_user() -> str:
    return (config().get("Gmail") or {}).get("User", "")
