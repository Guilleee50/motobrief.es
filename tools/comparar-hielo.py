#!/usr/bin/env python3
"""¿Cuántas mañanas hace frío para que haya hielo, y lo acierta la previsión? Contra Meteocat.

Uso:
    python3 tools/comparar-hielo.py [--inviernos 2024,2025] [--datos DIR] [--estaciones XF,YK,...]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-hielo); bórralos para volver a descargar.

Qué se mide, por estación y por mañana de invierno (noviembre a marzo; «invierno 2025» = de
noviembre de 2025 a marzo de 2026):
- La mínima del aire de 5 a 10 h (hora de Madrid), que es cuando sale la gente: Meteocat,
  variable 42 (temperatura mínima de cada media hora, a unos 2 m).
- La previsión: temperatura a 2 m de Open-Meteo, AROME HD y, donde no hay, best_match (como la
  web), mínima de las mismas horas:
  - hoy: Historical Forecast API (la pasada más reciente, unas horas antes)
  - la víspera: Previous Runs API, temperature_2m_previous_day1 (24-47 h antes)
- Mañana «fría» si la mínima es <= umbral (0, 1, 2 y 3 °C). El asfalto, en noches despejadas,
  queda 2-3 °C por debajo del aire: con el aire a 3 °C ya puede haber escarcha; no hay medida
  del suelo con la que comprobarlo.
- Hielo por agua: mañana fría (<= 1 °C) y lluvia (>= 0,2 mm) en las 12 h anteriores.

Métricas: mañanas frías observadas; de ellas, cuántas avisaba la previsión (detecta); mañanas
avisadas sin frío (falsas); error medio de la mínima prevista (previsto - observado) en las
mañanas en que hizo <= 5 °C. Y avisar con margen: «frío» si la previsión da <= umbral + 1 o + 2.

Resultados (inviernos 2024-25 y 2025-26, 300 mañanas por estación; medidos el 2026-12-09):

                     error mínima   mañanas <= 0 / 1 / 3 °C   aire <= 1 °C con previsión <= 3 °C
                     (hoy, víspera)                           (hoy: detecta, falsas)
  Barcelona (Raval)    +0,4  +0,9      0 /  0 /  1             -
  Sant Cugat           +0,2  +0,4     10 / 16 / 47             16/16, 39
  Castellbisbal        +1,5  +1,7      7 / 13 / 53             12/13, 11
  Sabadell             +1,7  +2,0     13 / 33 / 81             28/33, 13
  Terrassa             +0,4  +0,7      6 /  9 / 37              9/9,  24
  Parets (Mollet)      +1,2  +1,6     13 / 20 / 57             18/20, 15
  Granollers           +1,5  +1,5      5 /  5 / 33              5/5,   5

- En Barcelona (y la costa) no hay mañanas frías: no hace falta avisar.
- En el Vallès y el Baix Llobregat la previsión es demasiado templada en las mañanas frías
  (+1,2 a +2,0 °C en los valles: el aire frío se queda en el fondo y el modelo no lo ve).
  Con el umbral tal cual (previsión <= 1 °C) se pierden la mitad o más de las mañanas a 1 °C.
- Con 2 °C de margen (avisar si la previsión da <= 3 °C) se cogen casi todas las mañanas con el
  aire a 1 °C o menos. Las «falsas» son mañanas con el aire a 1-3 °C más o menos: con cielo
  despejado el asfalto puede estar 2-3 °C más frío, así que tampoco son avisos de balde.
- La víspera acierta algo menos, pero parecido.
- Hielo por agua (aire <= 1 °C y lluvia en las 12 h anteriores): 1 mañana en dos inviernos (Terrassa).
"""
import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

H = 3600
MADRID = ZoneInfo('Europe/Madrid')
MAIN, DEFAULT = 'meteofrance_arome_france_hd', 'best_match'
MORNING = range(5, 10)  # de 5:00 a 10:00 (horas de inicio 5..9)

ESTACIONES = {
    'X4': 'Barcelona (Raval)',
    'XV': 'Sant Cugat',
    'XC': 'Martorell/Rubí (Castellbisbal)',
    'XF': 'Sabadell',
    'YK': 'Terrassa',
    'XG': 'Mollet (Parets)',
    'YM': 'Granollers',
}


def fetch(url: str, path: Path, intentos: int = 6):
    if path.exists():
        return json.loads(path.read_text())
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'motobrief-comparar'})
            with urllib.request.urlopen(req, timeout=300) as res:
                data = res.read()
            path.write_bytes(data)
            time.sleep(3)  # sin prisa: es una API gratuita
            return json.loads(data)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            espera = 30 * (i + 1)
            print(f'  {path.name}: {e}; reintento en {espera} s', flush=True)
            time.sleep(espera)
    raise SystemExit(f'No se ha podido descargar {path.name}')


def periodos(inviernos):
    """Trozos de como mucho dos meses (de noviembre a marzo de cada invierno)"""
    for y in inviernos:
        yield f'{y}-11-01', f'{y}-12-31'
        yield f'{y + 1}-01-01', f'{y + 1}-02-28'
        yield f'{y + 1}-03-01', f'{y + 1}-03-31'


def to_hour(t):
    return t - H  # Open-Meteo da en T lo de T-1 a T para la lluvia; la temperatura es instantánea en T


def prevision(st, lat, lon, a, b, datos: Path):
    """{serie: {hora UTC: valor}}: t0 (hoy), t1 (víspera), mm0"""
    out = defaultdict(dict)
    for api, host, hourly in (
        ('hf', 'historical-forecast-api', 'temperature_2m,precipitation'),
        ('pr', 'previous-runs-api', 'temperature_2m_previous_day1'),
    ):
        q = urllib.parse.urlencode({
            'latitude': lat, 'longitude': lon, 'start_date': a, 'end_date': b, 'hourly': hourly,
            'models': f'{DEFAULT},{MAIN}', 'timezone': 'GMT', 'timeformat': 'unixtime',
        })
        d = fetch(f'https://{host}.open-meteo.com/v1/forecast?{q}', datos / f'{api}_{st}_{a}.json')
        if 'hourly' not in d:
            raise SystemExit(f'Open-Meteo {st} {a}: {d}')
        h = d['hourly']
        get = lambda k: h.get(k) or [None] * len(h['time'])
        for var, serie, shift in (('temperature_2m_previous_day1', 't1', 0), ('temperature_2m', 't0', 0),
                                  ('precipitation', 'mm0', H)):
            if f'{var}_{DEFAULT}' not in h and f'{var}_{MAIN}' not in h:
                continue
            for i, t in enumerate(h['time']):
                v = get(f'{var}_{MAIN}')[i]
                v = v if v is not None else get(f'{var}_{DEFAULT}')[i]
                if v is not None:
                    out[serie][t - shift] = v
    return out


def observado(st, a, b, datos: Path):
    """{hora UTC: mínima de la hora}, {hora UTC: mm}"""
    q = urllib.parse.urlencode({
        '$where': f"codi_variable in ('42','35') AND codi_estacio='{st}' AND data_lectura between '{a}T00:00:00' and '{b}T23:59:59'",
        '$select': 'codi_variable,data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000'})
    tmin, mm, n = {}, defaultdict(float), defaultdict(int)
    for r in fetch(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', datos / f'obs_{st}_{a}.json'):
        t = int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp())
        h, v = t - t % H, float(r['valor_lectura'])
        if r['codi_variable'] == '42':
            tmin[h] = min(tmin.get(h, v), v)
        else:
            mm[h] += v
            n[h] += 1
    return tmin, {h: v for h, v in mm.items() if n[h] == 2}


def mananas(series_por_hora):
    """{día local: mínima de 5 a 10 h}, solo si están todas las horas"""
    por_dia = defaultdict(list)
    for h, v in series_por_hora.items():
        loc = datetime.fromtimestamp(h, MADRID)
        if loc.hour in MORNING:
            por_dia[loc.date()].append(v)
    return {d: min(v) for d, v in por_dia.items() if len(v) == len(MORNING)}


def mojado(mm, dia):
    """¿Llovió (>= 0,2 mm en alguna hora) en las 12 h antes de las 10:00 de ese día?"""
    fin = int(datetime(dia.year, dia.month, dia.day, 10, tzinfo=MADRID).timestamp())
    return any(mm.get(fin - k * H, 0) >= 0.2 for k in range(1, 13))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--inviernos', default='2024,2025')
    ap.add_argument('--datos', default='/tmp/motobrief-hielo', type=Path)
    ap.add_argument('--estaciones', default=','.join(ESTACIONES))
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)
    meta = {r['codi_estacio']: r for r in fetch(
        'https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json?$limit=1000', args.datos / 'estaciones.json')}
    inviernos = [int(y) for y in args.inviernos.split(',')]

    resumen = []
    for st in args.estaciones.split(','):
        m = meta[st]
        lat, lon = round(float(m['latitud']), 2), round(float(m['longitud']), 2)
        print(f'\n# {st} {ESTACIONES.get(st, m["nom_estacio"])} ({m.get("altitud")} m)', flush=True)
        fc, tmin, mm = defaultdict(dict), {}, {}
        for a, b in periodos(inviernos):
            for k, v in prevision(st, lat, lon, a, b, args.datos).items():
                fc[k].update(v)
            t, r = observado(st, a, b, args.datos)
            tmin.update(t)
            mm.update(r)
        obs = mananas(tmin)
        f0, f1 = mananas(fc['t0']), mananas(fc['t1'])
        dias = sorted(set(obs) & set(f0) & set(f1))
        print(f'{len(dias)} mañanas con todo')

        frias = [d for d in dias if obs[d] <= 5]
        for nombre, f in (('hoy', f0), ('víspera', f1)):
            if frias:
                err = sum(f[d] - obs[d] for d in frias) / len(frias)
                print(f'  error medio de la mínima ({nombre}), mañanas <= 5 °C: {err:+.1f} °C ({len(frias)} mañanas)')

        print(f'  {"umbral":>6} {"frías":>5} {"mojadas":>7} | {"previsión":10} {"margen":>6} {"detecta":>9} {"falsas":>6}')
        for th in (0, 1, 2, 3):
            fr = {d for d in dias if obs[d] <= th}
            moj = sum(1 for d in fr if th <= 1 and mojado(mm, d))
            for nombre, f in (('hoy', f0), ('víspera', f1)):
                for margen in (0, 1, 2):
                    av = {d for d in dias if f[d] <= th + margen}
                    hit = len(fr & av)
                    print(f'  {th:6d} {len(fr):5d} {moj if th <= 1 else "":>7} | {nombre:10} {margen:+6d} '
                          f'{hit:4d}/{len(fr):<4d} {len(av - fr):6d}')
                    if margen == 0 and nombre == 'hoy':
                        resumen.append((st, th, len(fr), hit, len(av - fr)))

    print('\nResumen (previsión de hoy, sin margen): mañanas <= umbral, detectadas, falsas')
    for st, th, n, hit, fa in resumen:
        print(f'  {st} {ESTACIONES.get(st, st):32} <= {th} °C: {n:3d} {hit:3d} {fa:3d}')


if __name__ == '__main__':
    main()
