"""Qué es cada evento y hacia dónde suele empujar al S&P 500.

nivel 3 = mueve mucho la bolsa, 2 = bastante, 1 = poco.
claro = False cuando la reacción sale al revés con frecuencia.
{p} es la previsión; si no la hay, se usan los textos «sin».
"""

EVENTOS = {
    "fed": dict(nombre="La Fed decide los tipos", nivel=3, claro=True, icono="banco",
        que="El banco central de EE. UU. decide cuánto cuesta pedir dinero prestado.",
        sin=("Baja los tipos o suena tranquila", "Los sube por sorpresa o avisa de más subidas"),
        con=("Los deja por debajo de {p} o suena tranquila", "Los pone por encima de {p} o avisa de más subidas")),
    "ipc": dict(nombre="Inflación de EE. UU.", nivel=3, claro=True, icono="carro",
        que="Cuánto han subido los precios. Si suben mucho, la Fed sube los tipos.",
        sin=("La inflación sale menor de lo previsto", "La inflación sale mayor de lo previsto"),
        con=("Sale por debajo de {p}", "Sale por encima de {p}")),
    "empleo": dict(nombre="Empleo de EE. UU.", nivel=3, claro=False, icono="personas",
        que="Cuántos puestos de trabajo se crearon el mes pasado.",
        sin=("Se crea algo menos de empleo del previsto", "Se crea mucho más, y se temen subidas de tipos"),
        con=("Sale algo por debajo de {p}", "Sale muy por encima de {p}, y se temen subidas de tipos")),
    "pce": dict(nombre="Inflación que vigila la Fed", nivel=3, claro=True, icono="carro",
        que="Otra medida de los precios, la preferida de la Fed.",
        sin=("Sale menor de lo previsto", "Sale mayor de lo previsto"),
        con=("Sale por debajo de {p}", "Sale por encima de {p}")),
    "pib": dict(nombre="Crecimiento de EE. UU.", nivel=2, claro=False, icono="grafica",
        que="Cuánto crece la economía.",
        sin=("Crece más de lo previsto", "Crece menos de lo previsto"),
        con=("Sale por encima de {p}", "Sale por debajo de {p}")),
    "ipp": dict(nombre="Precios de fábrica", nivel=2, claro=True, icono="carro",
        que="Lo que cobran las empresas. Adelanta la inflación.",
        sin=("Suben menos de lo previsto", "Suben más de lo previsto"),
        con=("Sale por debajo de {p}", "Sale por encima de {p}")),
    "ventas": dict(nombre="Ventas de las tiendas", nivel=2, claro=False, icono="carro",
        que="Cuánto está gastando la gente en EE. UU.",
        sin=("Se vende más de lo previsto", "Se vende menos de lo previsto"),
        con=("Sale por encima de {p}", "Sale por debajo de {p}")),
    "ism_ind": dict(nombre="Actividad de las fábricas", nivel=2, claro=False, icono="grafica",
        que="Encuesta a las fábricas. Más de 50 es que crecen.",
        sin=("Sale mejor de lo previsto", "Sale peor de lo previsto"),
        con=("Sale por encima de {p}", "Sale por debajo de {p}")),
    "ism_ser": dict(nombre="Actividad de los servicios", nivel=2, claro=False, icono="grafica",
        que="Encuesta a bancos, tiendas, hoteles… Más de 50 es que crecen.",
        sin=("Sale mejor de lo previsto", "Sale peor de lo previsto"),
        con=("Sale por encima de {p}", "Sale por debajo de {p}")),
    "confianza": dict(nombre="Confianza de la gente", nivel=1, claro=False, icono="personas",
        que="Si la gente se siente con ánimo de gastar.",
        sin=("Sale mejor de lo previsto", "Sale peor de lo previsto"),
        con=("Sale por encima de {p}", "Sale por debajo de {p}")),
    "vacantes": dict(nombre="Ofertas de trabajo", nivel=2, claro=False, icono="personas",
        que="Cuántos puestos hay sin cubrir en EE. UU.",
        sin=("Hay algo menos de lo previsto", "Hay muchas más, y se temen subidas de tipos"),
        con=("Sale algo por debajo de {p}", "Sale muy por encima de {p}, y se temen subidas de tipos")),
    "adp": dict(nombre="Adelanto del empleo", nivel=2, claro=False, icono="personas",
        que="Una empresa de nóminas adelanta cómo irá el empleo.",
        sin=("Sale algo menor de lo previsto", "Sale mucho mayor de lo previsto"),
        con=("Sale algo por debajo de {p}", "Sale muy por encima de {p}")),
    "actas": dict(nombre="La Fed cuenta su última reunión", nivel=2, claro=True, icono="banco",
        que="Se publica lo que hablaron al decidir los tipos.",
        sin=("Se les ve tranquilos con los precios", "Se les ve con ganas de subir los tipos"), con=None),
    "discurso": dict(nombre="Habla la presidencia de la Fed", nivel=2, claro=True, icono="banco",
        que="Una frase suya sobre los tipos puede mover la bolsa.",
        sin=("Suena tranquila con los precios", "Avisa de más subidas de tipos"), con=None),
    "politica": dict(nombre="Discurso de la Casa Blanca", nivel=2, claro=False, icono="banco",
        que="Puede anunciar aranceles, impuestos o conflictos.",
        sin=("Anuncia acuerdos o rebajas", "Anuncia aranceles o conflictos"), con=None),
    "otro": dict(nombre="Otro dato importante", nivel=2, claro=False, icono="grafica",
        que="Dato marcado como importante en el calendario económico.",
        sin=("Sale mejor de lo previsto", "Sale peor de lo previsto"), con=None),
}

# Título del calendario semanal -> evento. El orden dentro de cada evento decide
# qué previsión se enseña cuando salen varios datos a la vez.
TITULOS = [
    ("federal funds rate", "fed"), ("fomc statement", "fed"),
    ("fomc economic projections", "fed"), ("fomc press conference", "fed"),
    ("fomc meeting minutes", "actas"),
    ("core pce price index m/m", "pce"),
    ("core cpi m/m", "ipc"), ("cpi m/m", "ipc"), ("cpi y/y", "ipc"),
    ("adp non-farm employment change", "adp"),
    ("non-farm employment change", "empleo"), ("unemployment rate", "empleo"),
    ("average hourly earnings m/m", "empleo"),
    ("advance gdp q/q", "pib"), ("prelim gdp q/q", "pib"), ("final gdp q/q", "pib"),
    ("core ppi m/m", "ipp"), ("ppi m/m", "ipp"),
    ("retail sales m/m", "ventas"), ("core retail sales m/m", "ventas"),
    ("ism manufacturing pmi", "ism_ind"), ("ism services pmi", "ism_ser"),
    ("cb consumer confidence", "confianza"),
    ("prelim uom consumer sentiment", "confianza"),
    ("jolts job openings", "vacantes"),
]


def clasificar(titulo, impacto):
    """(evento, prioridad) o None si no merece salir."""
    t = titulo.strip().lower()
    for i, (nombre, clave) in enumerate(TITULOS):
        if t == nombre:
            return clave, i
    if t.startswith("fed chair") and "speaks" in t:
        return "discurso", 0
    if t.startswith("president") and "speaks" in t:
        return "politica", 0
    if impacto == "High":
        return "otro", 0
    return None


# Inflación y empleo: BLS no admite robots, así que sus fechas van escritas.
# Contrastadas el 25-12-2026 en varios listados. Renovar cada diciembre.
BLS = {
    "ipc": ["2027-01-13", "2027-02-11", "2027-03-10", "2027-04-13", "2027-05-12", "2027-06-10",
            "2027-07-14", "2027-08-11", "2027-09-14", "2027-10-14", "2027-11-10", "2027-12-10"],
    "empleo": ["2027-01-08", "2027-02-05", "2027-03-05", "2027-04-02", "2027-05-07", "2027-06-04",
               "2027-07-02", "2027-08-06", "2027-09-03", "2027-10-08", "2027-11-05", "2027-12-03"],
}
