# Precios Gasolineras

Web para saber cuándo conviene repostar: precio de tus gasolineras, veredicto
(«Echa ahora» / «Mejor espera»), histórico, comparativa, repostajes y aviso por
email. Multiusuario: cada persona solo ve sus datos. Solo se entra con una
invitación del administrador (enlace de un solo uso que caduca a los 7 días).
Las cuentas creadas sin invitación no pueden ver nada y el proceso automático las borra.

## Cómo funciona

| Pieza | Dónde | Qué hace |
|---|---|---|
| Web (`site/`) | Firebase Hosting: https://precios-gasolineras.web.app | HTML + JS sin compilar (`job/deploy_hosting.py`). Tema claro/oscuro automático. La antigua dirección de GitHub Pages redirige aquí (`redirect/`). |
| Datos y cuentas | Firebase (plan gratuito Spark) | Authentication (email + contraseña) y Realtime Database. |
| Proceso automático (`job/update.py`) | GitHub Actions, 3 veces al día | Catálogo del buscador, histórico de precios, avisos por email y bajas. |
| Reglas (`database.rules.json`) | Firebase | Garantizan que nadie lee ni toca los datos de otro. |

Fuente de los precios: API pública del Ministerio para la Transición Ecológica.

## Secretos (GitHub → Settings → Secrets and variables → Actions)

- `FIREBASE_SERVICE_ACCOUNT`: el JSON completo de la cuenta de servicio de Firebase.
- `GMAIL_USER` y `GMAIL_APP_PASSWORD`: cuenta que envía los avisos (contraseña de aplicación de Google).

## Herramientas (en el PC)

```
python tools/setup.py rules          # sube las reglas
python tools/setup.py test-rules     # más de 50 comprobaciones de seguridad con usuarios simulados
python tools/setup.py admin --email X --name Y
python tools/setup.py migrate --email X   # trae los datos de la app antigua (C:\claude\GasolineraUtebo)
python tools/setup.py status
python tools/devserver.py            # web en http://localhost:8130 (modo de pruebas: ?demo)
python job/update.py --catalog-only  # genera site/data/stations.json para probar en local
```

La cuenta de servicio vive fuera del repositorio, en `..\privado\service-account.json`.
