"""
Publica docs/ en Firebase Hosting con la API REST, sin Node.
En el PC usa la clave de Precios Gasolineras; en GitHub, el secreto FIREBASE_SERVICE_ACCOUNT.
El sitio está en sitio.txt; con --crear lo crea si no existe.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = "https://firebasehosting.googleapis.com/v1beta1"
CUENTA = Path(r"C:\claude\PreciosGasolineras\privado\service-account.json")
RAIZ = Path(__file__).resolve().parent
BASE = "https://precios-gasolineras-dceae-default-rtdb.europe-west1.firebasedatabase.app"
CARPETA = RAIZ / "docs"
ELEGIDO = RAIZ / "sitio.txt"

CONFIG = {
    "headers": [
        {
            "glob": "**",
            "headers": {
                "Cache-Control": "no-cache",
                "X-Content-Type-Options": "nosniff",
                "X-Robots-Tag": "noindex, nofollow",
                "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer",
                "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
                "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
                "Content-Security-Policy": (
                    "default-src 'none'; script-src 'self' https://www.gstatic.com/firebasejs/; style-src 'self'; "
                    "img-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; "
                    "frame-ancestors 'none'; connect-src 'self' https://www.gstatic.com/firebasejs/ "
                    "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com "
                    "https://*.europe-west1.firebasedatabase.app wss://*.europe-west1.firebasedatabase.app"
                ),
            },
        },
    ],
}


class Api:
    def __init__(self, token: str):
        self.token = token

    def llamar(self, metodo: str, url: str, cuerpo=None, crudo: bytes | None = None):
        datos = crudo if crudo is not None else (json.dumps(cuerpo).encode() if cuerpo is not None else None)
        peticion = urllib.request.Request(url, data=datos, method=metodo, headers={
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/octet-stream" if crudo is not None else "application/json",
        })
        try:
            with urllib.request.urlopen(peticion, timeout=120) as respuesta:
                texto = respuesta.read()
                return json.loads(texto) if texto else {}
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"{metodo} {url} -> {error.code}: {error.read().decode()[:300]}") from None


def cuenta() -> dict:
    return json.loads(os.environ.get("FIREBASE_SERVICE_ACCOUNT") or CUENTA.read_text(encoding="utf-8"))


def direccion() -> str:
    return f"https://{ELEGIDO.read_text(encoding='utf-8').strip()}.web.app"


def base(ruta: str):
    """Referencia a la base de datos privada."""
    import firebase_admin
    from firebase_admin import credentials, db
    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(cuenta()), {"databaseURL": BASE})
    return db.reference(ruta)


def publicar() -> None:
    archivos = {
        "/" + ruta.relative_to(CARPETA).as_posix(): ruta.read_bytes()
        for ruta in sorted(CARPETA.rglob("*")) if ruta.is_file()
    }
    if "/index.html" not in archivos:
        sys.exit("Falta docs/index.html")
    from firebase_admin import credentials
    clave = cuenta()
    api = Api(credentials.Certificate(clave).get_access_token().access_token)
    sitio = ELEGIDO.read_text(encoding="utf-8").strip()
    if "--crear" in sys.argv:
        api.llamar("POST", f"{API}/projects/{clave['project_id']}/sites?siteId={sitio}", {})

    version = api.llamar("POST", f"{API}/sites/{sitio}/versions", {"config": CONFIG})["name"]
    comprimidos = {ruta: gzip.compress(datos, mtime=0) for ruta, datos in archivos.items()}
    resumenes = {ruta: hashlib.sha256(datos).hexdigest() for ruta, datos in comprimidos.items()}
    respuesta = api.llamar("POST", f"{API}/{version}:populateFiles", {"files": resumenes})
    pendientes = set(respuesta.get("uploadRequiredHashes", []))
    por_resumen = {resumen: comprimidos[ruta] for ruta, resumen in resumenes.items()}
    for resumen in pendientes:
        api.llamar("POST", f"{respuesta['uploadUrl']}/{resumen}", crudo=por_resumen[resumen])
    api.llamar("PATCH", f"{API}/{version}?update_mask=status", {"status": "FINALIZED"})
    api.llamar("POST", f"{API}/sites/{sitio}/releases?versionName={version}", {})
    print(f"Publicado en https://{sitio}.web.app ({len(archivos)} archivos, {len(pendientes)} subidos)")


if __name__ == "__main__":
    publicar()
