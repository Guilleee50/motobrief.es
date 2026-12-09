#!/usr/bin/env python3
"""¿Cuánto empeora la previsión de lluvia de mañana frente a la de hoy? Contra los pluviómetros de Meteocat.

Uso:
    python3 tools/comparar-manana.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]
                                     [--estaciones X4+X8,YK,XF]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-manana); bórralos para volver a descargar.

Los demás scripts (comparar-modelos, umbrales-probabilidad, comparar-zonas) miden la previsión a
pocas horas vista: la Historical Forecast API guarda las primeras horas de cada pasada. Este usa
la Previous Runs API de Open-Meteo, que guarda también lo que se predijo uno y dos días antes:
- día 0: la pasada más reciente (unas horas antes), como los otros scripts
- día 1: la de un día antes (24-47 h vista): lo que se ve la noche antes o en el resumen de la mañana
- día 2: la de dos días antes (solo best_match; AROME HD no llega tan lejos)

Limitaciones de la API: no guarda la probabilidad de días anteriores (solo la del día 0) ni las
rachas de AROME HD. Así que aquí se mide solo «Lluvia» por mm (>= 0,2 mm), como la web: AROME HD
y, donde no hay, best_match. Las horas que se dan por «puede llover» por probabilidad no entran.

Observación: Meteocat, variable 35 (mm), lecturas semihorarias. "X4+X8" = media del Raval y Zona
Universitària (Barcelona, como tools/comparar-modelos.py); una estación sola, su código.

Métricas:
- horas (±1 h): detecta, falsas, CSI, como los otros scripts
- días (de 6 a 23 h, hora de Madrid): días con «Lluvia» en algún momento frente a días en que
  llovió (>= 0,2 mm en alguna hora): detecta, falsas, y los días sin aviso
- umbral de mm: ¿avisar desde menos mm (0,1) mañana compensa lo que se pierde?

Resultados (2025-12-01 a 2026-11-30, medidos el 2026-12-09; días = de 6 a 23 h):

                     CSI hoy  CSI mañana  CSI pasado | días con lluvia sin aviso hoy → mañana | días de aviso sin llover hoy → mañana
  Barcelona (X4+X8)   0,61      0,44        0,35     |  9 → 15 (de 63)                        | 16 → 25
  YK                  0,66      0,54        0,41     | 10 → 15 (de 66)                        | 18 → 19
  XF                  0,64      0,51        0,40     | 12 → 17 (de 63)                        | 27 → 15
  YM                  0,60      0,50        0,33     |  8 → 15 (de 67)                        | 15 → 17

- Mañana falla bastante más que hoy (CSI de 0,6 a 0,5; en Barcelona, 0,44): unos 15 días al año
  llueve sin que la víspera lo avisara (con la de hoy, unos 10).
- Cambiar el umbral no lo arregla: con 0,1 mm se ganan 0-5 días con lluvia y se añaden 7-8 días
  de aviso sin llover; con 0,5 mm se pierden 5-7. Mejor dejar 0,2 mm.
- best_match en vez de AROME HD para mañana: peor CSI (0,42-0,46). Mejor dejar AROME HD.
- Pasado mañana (solo best_match): CSI 0,33-0,41, mucho peor.
- El día 1 es la pasada de 24-47 h antes: la noche antes, a las 22 h, la previsión de la tarde
  siguiente tiene menos horas de antelación, así que esto es el caso peor de «mañana».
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
RAIN_MM = 0.2  # = THRESHOLDS.rainMm de src/lib/rules.ts
MAIN, DEFAULT = 'meteofrance_arome_france_hd', 'best_match'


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
            print(f'  {path.name}: {e}; reintento en {espera} s')
            time.sleep(espera)
    raise SystemExit(f'No se ha podido descargar {path.name}')


def trimestres(desde: str, hasta: str):
    d, fin = date.fromisoformat(desde), date.fromisoformat(hasta)
    while d <= fin:
        m = d.month + 3
        siguiente = date(d.year + (m - 1) // 12, (m - 1) % 12 + 1, 1)
        yield d.isoformat(), min(fin, date.fromordinal(siguiente.toordinal() - 1)).isoformat()
        d = siguiente


def estaciones_meta(datos: Path):
    rows = fetch('https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json?$limit=1000', datos / 'estaciones.json')
    return {r['codi_estacio']: r for r in rows}


def prevision(nombre, lat, lon, desde, hasta, datos: Path):
    """{serie: {hora UTC de inicio: mm}}: mm_d0, mm_d1 (como la web: AROME HD o best_match), bm_d1, bm_d2"""
    out = defaultdict(dict)
    for a, b in trimestres(desde, hasta):
        q = urllib.parse.urlencode({
            'latitude': lat, 'longitude': lon, 'start_date': a, 'end_date': b,
            'hourly': 'precipitation,precipitation_previous_day1,precipitation_previous_day2',
            'models': f'{DEFAULT},{MAIN}', 'timezone': 'GMT', 'timeformat': 'unixtime',
        })
        d = fetch(f'https://previous-runs-api.open-meteo.com/v1/forecast?{q}', datos / f'prev_{nombre}_{a}.json')
        if 'hourly' not in d:
            raise SystemExit(f'Open-Meteo {nombre} {a}: {d}')
        h = d['hourly']
        get = lambda k: h.get(k) or [None] * len(h['time'])
        for i, t in enumerate(h['time']):
            k = t - H  # Open-Meteo da en T lo de T-1 a T
            for serie, main, dflt in (('mm_d0', 'precipitation_', 'precipitation_'),
                                      ('mm_d1', 'precipitation_previous_day1_', 'precipitation_previous_day1_')):
                v = get(main + MAIN)[i]
                if v is not None:
                    out['hd_' + serie[3:]][k] = v
                v = v if v is not None else get(dflt + DEFAULT)[i]
                if v is not None:
                    out[serie][k] = v
            for serie, var in (('bm_d0', 'precipitation_'), ('bm_d1', 'precipitation_previous_day1_'),
                               ('bm_d2', 'precipitation_previous_day2_')):
                v = get(var + DEFAULT)[i]
                if v is not None:
                    out[serie][k] = v
    return out


def observado(st, desde, hasta, datos: Path):
    q = urllib.parse.urlencode({
        '$where': f"codi_variable='35' AND codi_estacio='{st}' AND data_lectura between '{desde}T00:00:00' and '{hasta}T23:59:59'",
        '$select': 'data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000'})
    total, n = defaultdict(float), defaultdict(int)
    for r in fetch(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', datos / f'obs_{st}_{desde}_{hasta}.json'):
        t = int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp())
        total[t - t % H] += float(r['valor_lectura'])
        n[t - t % H] += 1
    return {h: v for h, v in total.items() if n[h] == 2}


def puntua(fc, obs, hours, th):
    near = lambda h, s: any(h + d * H in s for d in (-1, 0, 1))
    local = {h: datetime.fromtimestamp(h, MADRID) for h in hours}
    rained = {h for h in hours if obs[h] >= RAIN_MM}
    warned = {h for h in hours if fc[h] >= th}
    hits = sum(1 for h in rained if near(h, warned))
    fa = sum(1 for h in warned if not near(h, rained))
    day = [h for h in hours if 6 <= local[h].hour <= 22]
    rain_days = {local[h].date() for h in day if h in rained}
    warn_days = {local[h].date() for h in day if h in warned}
    return {
        'h_aviso': len(warned),
        'pod': hits / len(rained) if rained else 0,
        'far': fa / len(warned) if warned else 0,
        'csi': hits / (len(rained) + fa) if rained else 0,
        'dias_aviso': len(warn_days),
        'dias_ok': len(warn_days & rain_days),
        'dias_seco': len(warn_days - rain_days),
        'dias_sin': len(rain_days - warn_days),
        'dias_lluvia': len(rain_days),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-manana', type=Path)
    ap.add_argument('--estaciones', default='X4+X8')
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)
    meta = estaciones_meta(args.datos)

    for grupo in args.estaciones.split(','):
        codes = grupo.split('+')
        if grupo == 'X4+X8':
            nombre, lat, lon = 'barcelona', 41.39, 2.17  # la zona de la web, como comparar-modelos.py
        else:
            m = meta[codes[0]]
            nombre, lat, lon = codes[0], round(float(m['latitud']), 2), round(float(m['longitud']), 2)
        print(f'\n# {grupo} ({nombre}: {lat}, {lon})', flush=True)
        fc = prevision(nombre, lat, lon, args.desde, args.hasta, args.datos)
        per = [observado(c, args.desde, args.hasta, args.datos) for c in codes]
        common = set.intersection(*(set(p) for p in per))
        obs = {h: sum(p[h] for p in per) / len(per) for h in common}

        hours = sorted(set(obs) & set(fc['mm_d0']) & set(fc['mm_d1']) & set(fc['bm_d2']))
        cover = sum(1 for h in hours if h in fc['hd_d1']) / len(hours)
        print(f'{len(hours)} h con todo; AROME HD tiene el día 1 en el {cover:.0%} de las horas (el resto, best_match)')

        print(f'\n{"previsión":32} {"umbral":>6} | {"h aviso":>7} {"detecta":>7} {"falsas":>6} {"CSI":>4} | '
              f'{"días aviso":>10} {"aciertos":>8} {"sin llover":>10} {"lluvia sin aviso":>16}')
        filas = [
            ('Hoy (día 0), como la web', 'mm_d0', RAIN_MM),
            ('Mañana (día 1), como la web', 'mm_d1', RAIN_MM),
            ('Mañana, desde 0,1 mm', 'mm_d1', 0.1),
            ('Mañana, desde 0,5 mm', 'mm_d1', 0.5),
            ('Mañana, solo best_match', 'bm_d1', RAIN_MM),
            ('Pasado mañana (día 2, best_match)', 'bm_d2', RAIN_MM),
        ]
        for titulo, serie, th in filas:
            r = puntua(fc[serie], obs, hours, th)
            print(f'{titulo:32} {th:6.1f} | {r["h_aviso"]:7d} {r["pod"]:7.0%} {r["far"]:6.0%} {r["csi"]:4.2f} | '
                  f'{r["dias_aviso"]:10d} {r["dias_ok"]:8d} {r["dias_seco"]:10d} {r["dias_sin"]:16d} (de {r["dias_lluvia"]})')


if __name__ == '__main__':
    main()
