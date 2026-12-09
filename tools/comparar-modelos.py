#!/usr/bin/env python3
"""Compara la previsión de lluvia de varios modelos de Open-Meteo con la lluvia observada en Barcelona.

Uso:
    python3 tools/comparar-modelos.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-comparar); bórralos para volver a descargar.

Fuentes:
- Previsión: Historical Forecast API de Open-Meteo (lo que predijo cada modelo en el pasado).
  Ojo: guarda las primeras horas de cada pasada del modelo, así que mide la previsión a pocas
  horas vista, no la de mañana.
- Observación: pluviómetros de Meteocat (XEMA, datos abiertos de la Generalitat, sin clave):
  el Raval (X4) y Zona Universitària (X8), y el Observatori Fabra (D5, a 410 m) como contraste.

Horas: todo en UTC y cada hora etiquetada con su inicio (h = de h a h+1), como en la web.
- Open-Meteo da en T la lluvia de T-1 a T -> etiqueta T-1.
- Meteocat da lecturas semihorarias en UTC marcadas con su inicio -> hora = la de la marca.

Los umbrales copian THRESHOLDS de src/lib/rules.ts: si cambian allí, cámbialos aquí.

Métricas (una hora "llueve" si la media de las estaciones es >= 0,2 mm):
- detecta: de las horas con lluvia, cuántas estaban avisadas
- falsas: de las horas avisadas, cuántas no llovió
- CSI: aciertos / (aciertos + fallos + falsas alarmas); 1 es perfecto
Con tolerancia ±1 h, un aviso acierta si llueve una hora antes o después (y al revés).

Resultado de 2025-12-01 a 2026-11-30 (Raval + ZU, "Lluvia", ±1 h), con el que se eligió AROME HD:
    anterior (por defecto: mm + prob)   detecta 88 %, falsas 40 %, CSI 0,50
    actual (mm AROME HD + prob)         detecta 91 %, falsas 36 %, CSI 0,55
(con los umbrales de probabilidad de entonces, 60 / 30; desde la 0.11.1 son 90 / 40,
ver tools/umbrales-probabilidad.py)
"""
import argparse
import json
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

LAT, LON = 41.39, 2.17
MODELS = ['best_match', 'meteofrance_seamless', 'meteofrance_arome_france_hd']
STATIONS_CITY = ['X4', 'X8']
STATION_HILL = 'D5'
RAIN_MM, RAIN_P, MAYBE_P = 0.2, 90, 40  # = THRESHOLDS de src/lib/rules.ts
H = 3600
MADRID = ZoneInfo('Europe/Madrid')


def get_json(url: str, path: Path):
    if not path.exists():
        print(f'Descargando {path.name}…')
        req = urllib.request.Request(url, headers={'User-Agent': 'motobrief-comparar'})
        with urllib.request.urlopen(req, timeout=120) as res:
            path.write_bytes(res.read())
    return json.loads(path.read_text())


def download(desde: str, hasta: str, data: Path):
    data.mkdir(parents=True, exist_ok=True)
    q = urllib.parse.urlencode({
        'latitude': LAT, 'longitude': LON, 'start_date': desde, 'end_date': hasta,
        'hourly': 'precipitation,precipitation_probability', 'models': ','.join(MODELS),
        'timezone': 'GMT', 'timeformat': 'unixtime',
    })
    models = get_json(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}', data / f'modelos_{desde}_{hasta}.json')
    if 'hourly' not in models:
        raise SystemExit(f'Open-Meteo: {models}')

    obs = {}
    for st in STATIONS_CITY + [STATION_HILL]:
        q = urllib.parse.urlencode({
            '$where': f"codi_variable='35' AND codi_estacio='{st}' AND data_lectura between '{desde}T00:00:00' and '{hasta}T23:59:59'",
            '$select': 'data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000',
        })
        obs[st] = get_json(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', data / f'obs_{st}_{desde}_{hasta}.json')
    return models['hourly'], obs


def hourly_obs(rows):
    """Lecturas semihorarias -> mm por hora (solo horas con las dos medias horas)."""
    total, count = defaultdict(float), defaultdict(int)
    for r in rows:
        t = int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp())
        total[t - t % H] += float(r['valor_lectura'])
        count[t - t % H] += 1
    return {h: v for h, v in total.items() if count[h] == 2}


def mean_obs(per_station):
    hours = set.intersection(*(set(p) for p in per_station))
    return {h: sum(p[h] for p in per_station) / len(per_station) for h in hours}


def corr(a, b, keys):
    xs, ys = [a[k] for k in keys], [b[k] for k in keys]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    var = (sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)) ** 0.5
    return cov / var if var else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-comparar', type=Path)
    args = ap.parse_args()

    m, obs_raw = download(args.desde, args.hasta, args.datos)
    # Etiqueta T-1: el dato en T es la lluvia de T-1 a T
    series = {k: {t - H: x for t, x in zip(m['time'], v) if x is not None} for k, v in m.items() if k != 'time'}
    bm_mm, bm_p = series['precipitation_best_match'], series['precipitation_probability_best_match']
    sl_mm, hd_mm = series['precipitation_meteofrance_seamless'], series['precipitation_meteofrance_arome_france_hd']
    hd = lambda h: hd_mm[h] if h in hd_mm else bm_mm[h]  # como la web: sin AROME HD, el modelo por defecto

    def level(mm, prob):
        return 'rain' if mm >= RAIN_MM or (prob is not None and prob >= RAIN_P) else ('maybe' if prob is not None and prob >= MAYBE_P else 'dry')

    systems = {
        'Actual (mm AROME HD + prob por defecto)': lambda h: level(hd(h), bm_p[h]),
        'Anterior (por defecto: mm + prob)': lambda h: level(bm_mm[h], bm_p[h]),
        'Por defecto, solo mm': lambda h: level(bm_mm[h], None),
        'AROME seamless, solo mm': lambda h: level(sl_mm[h], None),
        'AROME HD, solo mm': lambda h: level(hd(h), None),
        'mm AROME seamless + prob por defecto': lambda h: level(sl_mm[h], bm_p[h]),
    }

    st = {s: hourly_obs(rows) for s, rows in obs_raw.items()}
    city = mean_obs([st[s] for s in STATIONS_CITY])
    with_hill = mean_obs([st[s] for s in STATIONS_CITY + [STATION_HILL]])
    common = sorted(set(city) & set(bm_mm) & set(bm_p) & set(sl_mm))

    print('\nDesfase: correlación lluvia observada (ciudad) vs modelo desplazado k horas (el máximo debería estar cerca de 0)')
    for name, s in (('por defecto', bm_mm), ('AROME seamless', sl_mm), ('AROME HD', hd_mm)):
        cells = []
        for k in range(-3, 4):
            shifted = {h + k * H: v for h, v in s.items()}
            cells.append(f'{k:+d}h {corr(city, shifted, [h for h in city if h in shifted]):.2f}')
        print(f'  {name:15}', '  '.join(cells))

    def report(title, obs, hours):
        rain_obs = {h for h in hours if obs[h] >= RAIN_MM}
        print(f'\n## {title}: {len(hours)} h con datos, {len(rain_obs)} h con lluvia ≥ {RAIN_MM} mm')
        for tol in (0, 1):
            for warn, wname in ((('rain',), '"Lluvia"'), (('rain', 'maybe'), '"Lluvia" o "Puede llover"')):
                print(f'\n  Aviso = {wname}, tolerancia ±{tol} h')
                print(f'  {"sistema":42} {"h aviso":>7} {"detecta":>8} {"falsas":>7} {"CSI":>5}')
                for name, fc in systems.items():
                    if warn != ('rain',) and 'prob' not in name:
                        continue
                    warned = {h for h in hours if fc(h) in warn}
                    near = lambda h, s: any(h + d * H in s for d in range(-tol, tol + 1))
                    hits = sum(1 for h in rain_obs if near(h, warned))
                    fa = sum(1 for h in warned if not near(h, rain_obs))
                    misses = len(rain_obs) - hits
                    pod = hits / len(rain_obs) if rain_obs else 0
                    far = fa / len(warned) if warned else 0
                    csi = hits / (hits + misses + fa) if hits + misses + fa else 0
                    print(f'  {name:42} {len(warned):7d} {pod:8.0%} {far:7.0%} {csi:5.2f}')

    report('Barcelona ciudad (media Raval + Zona Universitària)', city, common)
    report('Solo de 6 a 23 h (hora local)', city, [h for h in common if 6 <= datetime.fromtimestamp(h, MADRID).hour <= 22])
    report('Con el Observatori Fabra (media de 3 estaciones)', with_hill, sorted(set(with_hill) & set(common)))

    print('\nLluvia total (mm): observada', round(sum(city[h] for h in common), 1),
          '| por defecto', round(sum(bm_mm[h] for h in common), 1),
          '| AROME seamless', round(sum(sl_mm[h] for h in common), 1),
          '| AROME HD', round(sum(hd_mm.get(h, 0) for h in common), 1))

    print('\n¿Acierta la probabilidad del modelo por defecto? Horas con esa probabilidad y en cuántas llovió:')
    for lo, hi in ((0, 10), (10, 30), (30, 60), (60, 101)):
        hs = [h for h in common if lo <= bm_p[h] < hi]
        if hs:
            print(f'  {lo:3d}-{min(hi, 100):3d} %: {len(hs):5d} h, llovió en {sum(1 for h in hs if city[h] >= RAIN_MM) / len(hs):.0%}')


if __name__ == '__main__':
    main()
