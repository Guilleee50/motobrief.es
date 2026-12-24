#!/usr/bin/env python3
"""¿Acierta diademoto fuera de Barcelona? Un año, día a día, contra las estaciones de AEMET.

Uso:
    python3 tools/comparar-espana.py --clave ARCHIVO [--desde 2025-12-01] [--hasta 2026-11-30]
                                     [--datos DIR] [--solo sevilla,vigo] [--escribir]

Solo usa la biblioteca estándar. ARCHIVO tiene la clave de AEMET OpenData (gratis, en
opendata.aemet.es): va en una cabecera, no en la dirección, y no se imprime nunca. Con todo ya
descargado en --datos (por defecto /tmp/motobrief-espana) no hace falta. --escribir guarda
src/data/acierto-ciudades.json, de donde salen las frases de la web.

Gasta unas 3.200 consultas de las 10.000 diarias de Open-Meteo, que son las mismas de la web: va de
una en una y PARA al primer «429» en vez de insistir. Lo descargado se queda; al repetir, sigue.

Qué se compara, por ciudad:
- Previsión: Historical Forecast API de Open-Meteo en las coordenadas de la ciudad, con los modelos
  que usa la web allí (AROME HD y, si falta, best_match). Mide la previsión a pocas horas vista.
- Observación: resúmenes diarios de AEMET. AEMET no da datos horarios del pasado, solo las últimas
  12 horas: por horas se mide desde la 0.45.0 (api/acierto.ts).
- En los alrededores de Barcelona con estación de Meteocat (METEOCAT), la lluvia es la de esa estación
  (si tiene 300 días o más).
- Estación: la más cercana a 10 km o menos con 300 días de datos o más. Lluvia, rachas y
  temperatura pueden salir de estaciones distintas. Para rachas y temperatura, además, a no más de
  150 m de altitud de la ciudad (en un cerro sopla más y hace otra temperatura).

Reglas (las de src/lib/rules.ts y Zone.gusts; si cambian allí, cámbialas aquí):
- Lluvia: el «día» de AEMET va de 7 a 7 UTC, y la previsión se mira en esas mismas 24 horas. Día con
  lluvia: 1 mm o más (con 0,2 cuentan el rocío y la niebla). Avisado: alguna hora con «Lluvia» o
  «Puede llover». Aviso de balde: «Lluvia» un día de 0 mm. «Ip» (inapreciable) es 0; «Acum» no se usa.
- Rachas: día (UTC) con racha de 40 km/h o más; avisado, alguna hora con racha prevista desde el
  umbral de la ciudad. Aviso de balde: ese día no llegó a 40.
- Frío: día (UTC) con mínima de 1 °C o menos; avisado, alguna hora prevista a 3 °C o menos. Aviso
  de balde: la mínima no bajó de 3 °C.

Resultado de 2025-12-01 a 2026-11-30 (medido el 2026-12-24), sumando las ciudades de cada grupo (sin los
alrededores de Barcelona):

                          con AROME HD (90)           sin AROME HD (33)
  lluvia                  avisa 96 %, en seco 18 %    avisa 91 %, en seco 26 %
  rachas >= 40, desde 40  avisa 87 %, de balde 44 %   avisa 71 %, de balde 32 %  <- 0.45.0 sin AROME
                desde 45  avisa 74 %, de balde 33 %   avisa 57 %, de balde 23 %  <- 0.44.0 sin; 0.45.0 con AROME
                desde 50  avisa 58 %, de balde 24 %   avisa 43 %, de balde 19 %  <- 0.44.0 con AROME
  frío <= 1, desde 3      avisa 92 %, de balde  8 %   casi no hay mañanas frías

- Lluvia: los umbrales de Barcelona sirven. Lo peor, Canarias (La Laguna 59 de 84 días, San Bartolomé 7 de 12).
- Frío: 3 °C es el buen punto también aquí (con 2, 78 %; con 4, el 21 % de balde).
- Rachas: se escapaban muchos días, y por eso se bajaron 5 km/h en la 0.45.0 (Zone.gusts). Depende mucho de lo expuesta que esté la estación (Las Palmas, 80 de 95
  avisos de balde; Arrecife, 171 de 301 días avisados).

Un día entero es más fácil de acertar que una hora: estas cifras NO se comparan con las de horas de
Barcelona (tools/umbrales-probabilidad.py).
"""
import argparse
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
H, DIA = 3600, 86400
RAIN_MM, RAIN_P, MAYBE_P, COLD = 0.2, 90, 40, 3  # = THRESHOLDS de src/lib/rules.ts
DIA_LLUVIA_MM, RACHA_REAL, FRIO_REAL = 1.0, 40, 1
MAX_KM, MAX_DESNIVEL, MIN_DIAS = 10, 150, 300
# Alrededores de Barcelona con estación de Meteocat (= STATIONS de api/acierto.ts). Barcelona no está: su
# cifra, con más detalle, sale de tools/umbrales-probabilidad.py --dias (src/data/acierto-dias.json)
METEOCAT = {'badalona': 'WU', 'el-prat': 'XL', 'castelldefels': 'YY', 'martorell': 'XC', 'sant-cugat': 'XV',
            'sabadell': 'XF', 'terrassa': 'YK', 'mollet': 'XG', 'granollers': 'YM', 'mataro': 'YV'}
MAIN, DEFAULT = 'meteofrance_arome_france_hd', 'best_match'
AEMET = 'https://opendata.aemet.es/opendata'
VARS = 'precipitation,precipitation_probability,wind_gusts_10m,temperature_2m'


def km(a, b, c, d):
    r = math.pi / 180
    h = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def ciudades():
    """Las de zonas-espana.ts y las 17 de Barcelona y alrededores (`area`)"""
    area = re.compile(r"""^  \{ id: '([^']+)', name: (?:'([^']*)'|"([^"]*)"), lat: ([\d.]+), lon: ([\d.]+), ine: '\d+', hab: (\d+)""", re.M)
    alrededores = [{'id': m[1], 'name': m[2] or m[3], 'lat': float(m[4]), 'lon': float(m[5]), 'hab': int(m[6]), 'arome': True, 'area': True}
                   for m in area.finditer((RAIZ / 'src/lib/zones.ts').read_text())]
    texto = (RAIZ / 'src/lib/zonas-espana.ts').read_text()
    fila = re.compile(r"""^\s*\['([^']+)', (?:'([^']*)'|"([^"]*)"), '(\d\d)', (-?[\d.]+), (-?[\d.]+), (\d+), ([01])""", re.M)
    return alrededores + [{'id': m[1], 'name': m[2] or m[3], 'lat': float(m[5]), 'lon': float(m[6]), 'hab': int(m[7]), 'arome': m[8] == '1', 'area': False}
                          for m in fila.finditer(texto)]


def meteocat(desde, hasta, datos: Path):
    """Como diarios(), pero la lluvia de Meteocat (variable 35, cada media hora) sumada de 7 a 7 UTC"""
    out = {}
    for codigo in METEOCAT.values():
        archivo = datos / f'meteocat_{codigo}.json'
        if not archivo.exists():
            q = urllib.parse.urlencode({
                '$where': f"codi_variable='35' AND codi_estacio='{codigo}' AND data_lectura between '{desde}T07:00:00' and '{hasta + timedelta(days=1)}T06:59:59'",
                '$select': 'data_lectura,valor_lectura', '$limit': '100000'})
            archivo.write_bytes(leer(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}'))
        dias = defaultdict(list)
        for r in json.loads(archivo.read_text()):
            dias[(datetime.fromisoformat(r['data_lectura'][:19]) - timedelta(hours=7)).date().isoformat()].append(float(r['valor_lectura']))
        out[codigo] = {f: {'prec': round(sum(v), 1), 'racha': None, 'tmin': None} for f, v in dias.items() if len(v) == 48}
    return out


def leer(url, cabeceras=None):
    req = urllib.request.Request(url, headers={'User-Agent': 'motobrief-comparar', **(cabeceras or {})})
    with urllib.request.urlopen(req, timeout=120) as res:
        return res.read()


def aemet(ruta, archivo: Path, clave):
    if archivo.exists():
        return json.loads(archivo.read_text())
    if not clave:
        raise SystemExit(f'Falta {archivo.name}: hace falta --clave para descargarlo')
    for i in range(8):
        try:
            r = json.loads(leer(AEMET + ruta, {'api_key': clave}).decode('latin-1'))
            if r.get('estado') == 200 and r['datos'].startswith('https://opendata.aemet.es/'):
                crudo = leer(r['datos'])
                try:
                    datos = json.loads(crudo.decode('utf-8'))
                except UnicodeDecodeError:
                    datos = json.loads(crudo.decode('latin-1'))
                archivo.write_text(json.dumps(datos))
                time.sleep(3)
                return datos
            error = f"{r.get('estado')} {r.get('descripcion')}"
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
            error = f'{type(e).__name__} {getattr(e, "code", "")}'
        print(f'  AEMET {archivo.name}: {error}; reintento en 30 s', flush=True)
        time.sleep(30)
    raise SystemExit(f'AEMET no da {archivo.name}')


def numero(v):
    if v == 'Ip':
        return 0.0
    try:
        return float(str(v).replace(',', '.'))
    except ValueError:
        return None  # falta o «Acum»


def diarios(desde, hasta, datos: Path, clave):
    """{estación: {fecha: {prec, racha (km/h), tmin}}}, de 15 en 15 días (el tope de la API)"""
    (datos / 'diario').mkdir(parents=True, exist_ok=True)
    out = defaultdict(dict)
    a = desde
    while a <= hasta:
        b = min(a + timedelta(days=14), hasta)
        ruta = f'/api/valores/climatologicos/diarios/datos/fechaini/{a}T00:00:00UTC/fechafin/{b}T23:59:59UTC/todasestaciones'
        for r in aemet(ruta, datos / 'diario' / f'{a}.json', clave):
            racha = numero(r.get('racha'))
            out[r['indicativo']][r['fecha']] = {
                'prec': numero(r.get('prec')), 'tmin': numero(r.get('tmin')), 'racha': None if racha is None else racha * 3.6}
        a = b + timedelta(days=1)
    return out


def estaciones(datos: Path, clave):
    def grados(x):
        v = int(x[:2]) + int(x[2:4]) / 60 + int(x[4:6]) / 3600
        return -v if x[-1] in 'SW' else v
    filas = aemet('/api/valores/climatologicos/inventarioestaciones/todasestaciones', datos / 'inv.json', clave)
    return {r['indicativo']: {'nombre': ' '.join(r['nombre'].split()), 'lat': grados(r['latitud']), 'lon': grados(r['longitud']), 'alt': int(r['altitud'])}
            for r in filas}


def prevision(z, desde, hasta, datos: Path):
    """(altitud, {hora UTC de inicio: (mm, prob, racha, temp)})"""
    (datos / 'om').mkdir(parents=True, exist_ok=True)
    horas, altitud, temps = {}, None, {}
    a = desde
    while a <= hasta + timedelta(days=1):  # el último día de lluvia acaba a las 7 del siguiente
        b = min(a + timedelta(days=91), hasta + timedelta(days=1))
        archivo = datos / 'om' / f"{z['id']}_{a}.json"
        if archivo.exists():
            d = json.loads(archivo.read_text())
        else:
            q = urllib.parse.urlencode({
                'latitude': z['lat'], 'longitude': z['lon'], 'start_date': a, 'end_date': b, 'hourly': VARS,
                'models': f'{DEFAULT},{MAIN}' if z['arome'] else DEFAULT, 'timezone': 'GMT', 'timeformat': 'unixtime'})
            for intento in range(4):
                try:
                    crudo = leer(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}')
                    break
                except urllib.error.HTTPError as e:
                    if e.code == 429:
                        raise SystemExit(f'Open-Meteo: 429 en {archivo.name}. Paro para no dejar a la web sin previsión; repetir mañana.')
                    print(f'  {archivo.name}: HTTP {e.code}', flush=True)
                except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                    print(f'  {archivo.name}: {type(e).__name__}', flush=True)
                time.sleep(20)
            else:
                raise SystemExit(f'Open-Meteo no da {archivo.name}')
            d = json.loads(crudo)
            archivo.write_bytes(crudo)
            time.sleep(2)  # sin prisa: es una API gratuita
        altitud, h = d.get('elevation'), d['hourly']
        n = len(h['time'])

        def serie(v):
            main = h.get(f'{v}_{MAIN}') or [None] * n
            dflt = h.get(f'{v}_{DEFAULT}') or h.get(v) or [None] * n
            return [m if m is not None else x for m, x in zip(main, dflt)]
        mm, prob, racha, temp = (serie(v) for v in VARS.split(','))
        for i, t in enumerate(h['time']):
            temps[t] = temp[i]
            horas[t - H] = (mm[i], prob[i], racha[i])  # Open-Meteo da en T lo de T-1 a T
        a = b + timedelta(days=1)

    def minima(t):
        v = [x for x in (temps.get(t), temps.get(t + H)) if x is not None]
        return min(v) if v else None
    return altitud, {t: (*v, minima(t)) for t, v in horas.items()}


def elige(z, altitud, est, dia, campo, desnivel):
    if z['id'] in METEOCAT:
        if campo != 'prec':
            return None
        if len(dia[METEOCAT[z['id']]]) >= MIN_DIAS:
            return METEOCAT[z['id']], None
        # La de Castelldefels no tiene el año entero: la de AEMET más cercana
    cerca = sorted((km(z['lat'], z['lon'], e['lat'], e['lon']), i) for i, e in est.items() if i in dia)
    for d, i in cerca:
        if d > MAX_KM:
            return None
        if desnivel and altitud is not None and abs(est[i]['alt'] - altitud) > MAX_DESNIVEL:
            continue
        if sum(v[campo] is not None for v in dia[i].values()) >= MIN_DIAS:
            return i, round(d, 1)
    return None


def cuenta(dias, real, avisado, balde):
    """dias: [(medido, previsión del día)]"""
    con = [p for m, p in dias if real(m)]
    avisos = [(m, p) for m, p in dias if avisado(p)]
    return {'dias': len(dias), 'reales': len(con), 'avisados': sum(avisado(p) for p in con),
            'avisos': len(avisos), 'balde': sum(balde(m) for m, _ in avisos)}


def mide(z, est, dia, desde, hasta, datos):
    altitud, fc = prevision(z, desde, hasta, datos)
    fechas = [desde + timedelta(days=i) for i in range((hasta - desde).days + 1)]
    t0 = {f: int(datetime(f.year, f.month, f.day, tzinfo=timezone.utc).timestamp()) for f in fechas}
    out = {'altitud': altitud}

    def dias(campo, desnivel, inicio, i):
        e = elige(z, altitud, est, dia, campo, desnivel)
        if not e:
            return None, []
        filas = []
        for f in fechas:
            m = dia[e[0]].get(f.isoformat(), {}).get(campo)
            horas = [fc[t] for t in range(t0[f] + inicio, t0[f] + inicio + DIA, H) if t in fc and fc[t][i] is not None]
            if m is not None and len(horas) == 24:
                filas.append((m, horas))
        return e, filas

    e, filas = dias('prec', False, 7 * H, 0)
    if e:
        llueve = lambda h: h[0] >= RAIN_MM or (h[1] or 0) >= RAIN_P
        r = cuenta(filas, lambda m: m >= DIA_LLUVIA_MM, lambda hs: any(llueve(h) or (h[1] or 0) >= MAYBE_P for h in hs), lambda m: m == 0)
        solo = cuenta(filas, lambda m: m >= DIA_LLUVIA_MM, lambda hs: any(llueve(h) for h in hs), lambda m: m == 0)
        r.update(conLluvia=solo['avisados'], lluviaAvisos=solo['avisos'], lluviaBalde=solo['balde'], estacion=e[0], km=e[1])
        out['lluvia'] = r
    e, filas = dias('racha', True, 0, 2)
    if e:
        out['viento'] = {'estacion': e[0], 'km': e[1], 'fuertes': sum(m >= 60 for m, _ in filas)}
        for u in (35, 40, 45, 50, 55, 60):
            out['viento'][str(u)] = cuenta(filas, lambda m: m >= RACHA_REAL, lambda hs, u=u: max(h[2] for h in hs) >= u, lambda m: m < RACHA_REAL)
        for u in (50, 55, 60, 65):
            out['viento'][f'f{u}'] = cuenta(filas, lambda m: m >= 60, lambda hs, u=u: max(h[2] for h in hs) >= u, lambda m: m < 60)
    e, filas = dias('tmin', True, 0, 3)
    if e:
        out['frio'] = {'estacion': e[0], 'km': e[1]}
        for u in (1, 2, 3, 4, 5):
            out['frio'][str(u)] = cuenta(filas, lambda m: m <= FRIO_REAL, lambda hs, u=u: min(h[3] for h in hs) <= u, lambda m: m > 3)
    return out


def pct(a, b):
    return f'{100 * a / b:3.0f} %' if b else '  -  '


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--clave')
    p.add_argument('--desde', default='2025-12-01')
    p.add_argument('--hasta', default='2026-11-30')
    p.add_argument('--datos', default='/tmp/motobrief-espana')
    p.add_argument('--solo')
    p.add_argument('--escribir', action='store_true')
    a = p.parse_args()
    datos = Path(a.datos)
    datos.mkdir(parents=True, exist_ok=True)
    clave = Path(a.clave).read_text().strip() if a.clave else None
    desde, hasta = date.fromisoformat(a.desde), date.fromisoformat(a.hasta)
    zs = [z for z in ciudades() if z['id'] != 'barcelona']
    est, dia = estaciones(datos, clave), {**diarios(desde, hasta, datos, clave), **meteocat(desde, hasta, datos)}
    # Sin ninguna estación cerca no se gasta ni una consulta
    con = [z for z in zs if elige(z, None, est, dia, 'prec', False) or elige(z, None, est, dia, 'racha', False)]
    print(f'{len(con)} de {len(zs)} ciudades con estación a {MAX_KM} km o menos. Sin medir:', ', '.join(z['name'] for z in zs if z not in con))
    if a.solo:
        con = [z for z in con if z['id'] in a.solo.split(',')]
    res = {}
    for n, z in enumerate(sorted(con, key=lambda z: -z['hab']), 1):
        r = res[z['id']] = mide(z, est, dia, desde, hasta, datos)
        ll, u = r.get('lluvia'), '45' if z['arome'] else '40'
        v, f = r.get('viento'), r.get('frio')
        print(f"{n:3} {z['name'][:26]:26} {'AROME' if z['arome'] else '  -  '}",
              f"lluvia {ll['avisados']:3}/{ll['reales']:3} «Lluvia» en seco {ll['lluviaBalde']:3}/{ll['lluviaAvisos']:3}" if ll else 'lluvia -',
              f"| rachas {v[u]['avisados']:3}/{v[u]['reales']:3} de balde {v[u]['balde']:3}/{v[u]['avisos']:3}" if v else '| rachas -',
              f"| frío {f['3']['avisados']:3}/{f['3']['reales']:3} de balde {f['3']['balde']:3}/{f['3']['avisos']:3}" if f else '| frío -', flush=True)
    (datos / 'resultado.json').write_text(json.dumps(res))

    for grupo, sel in (('con AROME HD', True), ('sin AROME HD', False)):
        ids = [z['id'] for z in con if z['arome'] is sel and not z['area']]

        def suma(que, clave_):
            t = defaultdict(int)
            for i in ids:
                for k, x in (res[i].get(que, {}).get(clave_, {}) if clave_ else res[i].get(que, {})).items():
                    if isinstance(x, int):
                        t[k] += x
            return t
        ll = suma('lluvia', None)
        print(f"\n{grupo}, {len(ids)} ciudades")
        print(f"  lluvia: avisa {pct(ll['avisados'], ll['reales'])} de {ll['reales']} días; con «Lluvia» {pct(ll['conLluvia'], ll['reales'])}; «Lluvia» en seco {pct(ll['lluviaBalde'], ll['lluviaAvisos'])}")
        for que, umbrales in (('viento', ('35', '40', '45', '50', '55', '60', 'f50', 'f55', 'f60', 'f65')), ('frio', ('1', '2', '3', '4', '5'))):
            for u in umbrales:
                t = suma(que, u)
                print(f"  {que} {u:>3}: avisa {pct(t['avisados'], t['reales'])} de {t['reales']}; de balde {pct(t['balde'], t['avisos'])} de {t['avisos']}")

    if a.escribir:
        salida = {'desde': a.desde, 'hasta': a.hasta, 'ciudades': {}}
        for z in zs:
            ll = res.get(z['id'], {}).get('lluvia')
            if ll:
                salida['ciudades'][z['id']] = {
                    'fuente': 'Meteocat' if ll['estacion'] in METEOCAT.values() else 'AEMET', 'km': ll['km'], 'dias': ll['dias'], 'lluvia': ll['reales'],
                    'avisados': ll['avisados'], 'avisosLluvia': ll['lluviaAvisos'], 'enSeco': ll['lluviaBalde']}
        (RAIZ / 'src/data/acierto-ciudades.json').write_text(json.dumps(salida, ensure_ascii=False, indent=1) + '\n')


if __name__ == '__main__':
    main()
