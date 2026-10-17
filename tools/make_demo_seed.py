"""Genera site/demo/seed.json (datos para el modo de pruebas local) a partir de
la app antigua. Esa carpeta NO se sube a internet (.gitignore)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import legacy  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
cat = json.loads((ROOT / "site" / "data" / "stations.json").read_text(encoding="utf-8"))
ix = {c: i for i, c in enumerate(cat["cols"])}
by_id = {r[ix["id"]]: r for r in cat["rows"]}


def prof_station(sid: str) -> dict:
    r = by_id[sid]
    return {"name": r[ix["rot"]], "addr": r[ix["dir"]], "mun": r[ix["mun"]], "prov": r[ix["prov"]],
            "idm": r[ix["idm"]], "lat": r[ix["lat"]] or 0, "lon": r[ix["lon"]] or 0}


main = legacy.main_station_id()
ids = [s for s in legacy.stations() if s in by_id]
now = int(time.time() * 1000)
uid = "demo-admin"
seed = {
    "admins": {uid: True},
    "members": {
        uid: {"name": "Demo", "email": "demo@local", "active": True, "created": now, "mustChangePassword": False},
        "demo-maria": {"name": "María (prueba)", "email": "maria@local", "active": True, "created": now - 86400000, "mustChangePassword": True},
    },
    "users": {uid: {
        "profile": {"name": "Demo", "fuel": "Gas95", "main": main, "car": legacy.car(),
                    "stations": {s: prof_station(s) for s in ids},
                    "alerts": {"enabled": True, "email": "demo@local"}, "created": now},
        "refills": {f"m{i:03d}": {**r, "created": now} for i, r in enumerate(legacy.refills())},
    }},
    "prices": {s: v for s, v in legacy.price_history().items() if s in ids},
    "stationsMeta": {s: {"histFrom": min(legacy.price_history().get(s, {"9999": 0}))} for s in ids},
    "meta": {"lastRun": {"at": time.strftime("%Y-%m-%dT%H:%M:%S+02:00"), "ok": True}},
}
out = ROOT / "site" / "demo" / "seed.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(seed, ensure_ascii=False), encoding="utf-8")
print(f"seed.json: {len(ids)} gasolineras, {len(seed['users'][uid]['refills'])} repostajes, "
      f"{sum(len(v) for v in seed['prices'].values())} precios")
