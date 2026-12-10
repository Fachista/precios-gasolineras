"""
Publica la carpeta site/ en Firebase Hosting (https://precios-gasolineras.web.app)
con la API REST de Hosting: sin Node ni firebase-tools.

  python job/deploy_hosting.py                  (en GitHub Actions: FIREBASE_SERVICE_ACCOUNT)
  python job/deploy_hosting.py --sa ruta.json   (desde el PC)

Antes de subir, versiona los ficheros (?v=<huella>) para que el navegador nunca
mezcle una versión nueva con módulos viejos de su caché.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = "https://firebasehosting.googleapis.com/v1beta1"
SITE_ID = os.environ.get("HOSTING_SITE", "precios-gasolineras")
SITE_DIR = Path(__file__).resolve().parent.parent / "site"
EXCLUDE = {"demo"}            # datos de prueba locales: NUNCA se publican
IMPORT_RE = re.compile(r"""(['"])(\.{1,2}/[^'"]+\.js)\1""")


def credentials_token(sa_path: str | None) -> str:
    from firebase_admin import credentials
    raw = os.environ.get("FIREBASE_SERVICE_ACCOUNT")
    cred = credentials.Certificate(json.loads(raw) if raw else sa_path)
    return cred.get_access_token().access_token


def collect() -> dict[str, bytes]:
    files: dict[str, bytes] = {}
    for p in sorted(SITE_DIR.rglob("*")):
        rel = p.relative_to(SITE_DIR)
        if not p.is_file() or rel.parts[0] in EXCLUDE or p.suffix == ".tmp":
            continue
        files["/" + rel.as_posix()] = p.read_bytes()
    if "/index.html" not in files:
        sys.exit("No hay site/index.html")
    if not any(k.startswith("/data/") for k in files):
        print("AVISO: no hay site/data/stations.json (el buscador no funcionaría)")
    return files


def version_files(files: dict[str, bytes]) -> str:
    """Huella del código (no de los datos) y versionado de las referencias."""
    code = sorted((k, v) for k, v in files.items() if not k.startswith("/data/"))
    ver = hashlib.sha256(b"".join(k.encode() + v for k, v in code)).hexdigest()[:10]
    for k in list(files):
        if k in ("/index.html", "/sw.js"):
            files[k] = files[k].replace(b"__V__", ver.encode())
        elif k.endswith(".js"):
            txt = files[k].decode("utf-8")
            files[k] = IMPORT_RE.sub(lambda m: f"{m.group(1)}{m.group(2)}?v={ver}{m.group(1)}", txt).encode("utf-8")
    return ver


class Api:
    def __init__(self, tok: str):
        self.tok = tok

    def call(self, method: str, url: str, body=None, raw: bytes | None = None):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(url, data=data, method=method, headers={
            "Authorization": f"Bearer {self.tok}",
            "Content-Type": "application/octet-stream" if raw is not None else "application/json",
        })
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                txt = r.read()
                return json.loads(txt) if txt else {}
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {url} -> {e.code}: {e.read().decode()[:400]}") from None


CONFIG = {
    "headers": [
        # Con ?v=<huella> en cada referencia, js y css pueden guardarse un año
        {"glob": "/js/**", "headers": {"Cache-Control": "public, max-age=31536000, immutable"}},
        {"glob": "/css/**", "headers": {"Cache-Control": "public, max-age=31536000, immutable"}},
        {"glob": "/icons/**", "headers": {"Cache-Control": "public, max-age=86400"}},
        {"glob": "/data/**", "headers": {"Cache-Control": "public, max-age=300"}},
        {"regex": "^/(index\\.html|sw\\.js|manifest\\.webmanifest)?$", "headers": {"Cache-Control": "no-cache"}},
        {"glob": "**", "headers": {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin"}},
    ],
}


def deploy(sa_path: str | None) -> None:
    files = collect()
    ver = version_files(files)
    api = Api(credentials_token(sa_path))
    site = f"sites/{SITE_ID}"
    version = api.call("POST", f"{API}/{site}/versions", {"config": CONFIG})
    vname = version["name"]
    gz = {path: gzip.compress(data, mtime=0) for path, data in files.items()}
    hashes = {path: hashlib.sha256(g).hexdigest() for path, g in gz.items()}
    pop = api.call("POST", f"{API}/{vname}:populateFiles", {"files": hashes})
    need = set(pop.get("uploadRequiredHashes", []))
    by_hash = {h: gz[p] for p, h in hashes.items()}
    for h in need:
        api.call("POST", f"{pop['uploadUrl']}/{h}", raw=by_hash[h])
    api.call("PATCH", f"{API}/{vname}?update_mask=status", {"status": "FINALIZED"})
    api.call("POST", f"{API}/{site}/releases?versionName={vname}", {})
    # Se publica varias veces al día: solo se guardan las 30 últimas versiones
    # (si no, el espacio gratuito de Firebase se acabaría llenando)
    try:
        api.call("PATCH", f"{API}/{site}/config?update_mask=maxVersions", {"maxVersions": 30})
    except RuntimeError as e:
        print(f"AVISO: no se pudo limitar las versiones guardadas: {e}")
    print(f"Publicado en https://{SITE_ID}.web.app ({len(files)} ficheros, {len(need)} subidos, versión {ver})")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sa")
    deploy(ap.parse_args().sa)
