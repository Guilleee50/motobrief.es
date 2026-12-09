#!/usr/bin/env python3
"""Comprueba si las reglas de Barcelona (lluvia y rachas) aciertan igual en otras zonas del área.

Uso:
    python3 tools/comparar-zonas.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]
                                    [--estaciones X4,XF,...]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-zonas); bórralos para volver a descargar.

Para cada estación de Meteocat se pide a Open-Meteo la previsión en sus coordenadas (como
haría la web con una zona en ese punto) y se compara con lo que midió esa estación sola.
Barcelona sale también estación a estación (Raval, Zona Universitària), para comparar igual
con igual: un pluviómetro solo es más ruidoso que la media de dos que usa
tools/comparar-modelos.py.

Fuentes (las de tools/comparar-modelos.py y tools/comparar-viento.py):
- Previsión: Historical Forecast API de Open-Meteo, AROME HD + best_match, como la web. Mide
  la previsión a pocas horas vista. Se pide por trimestres, de una en una y con reintentos
  (una consulta de un año con varios modelos da "429 Too many concurrent requests").
- Observación: Meteocat (XEMA). Lluvia: variable 35 (mm). Rachas: variable 50 (racha máxima
  a 10 m, m/s); si la estación no la tiene, se salta el viento.

Reglas: las de src/lib/rules.ts (THRESHOLDS); si cambian allí, cámbialas aquí.
- Lluvia: mm de AROME HD (o best_match si falta) >= 0,2 o probabilidad de best_match >= 90 %;
  puede llover desde 40 %. Una hora "llovió" si la estación midió >= 0,2 mm. Tolerancia ±1 h.
- Rachas: AROME HD (o best_match) >= 50 km/h; "rachas fuertes" >= 65.

Días: de 6 a 23 h, hora de Madrid, que es cuando se va en moto.

Resultado de 2025-12-01 a 2026-11-30 (medido el 2026-12-09), con el que se abrieron las zonas
de la 0.12.0:
    lluvia, CSI (±1 h): Barcelona 0,62-0,63; Terrassa y Martorell 0,66; Sabadell, Sant Cugat,
      El Prat y Castelldefels 0,61-0,63; Granollers, Mataró y Mollet 0,58-0,60; Badalona 0,52
      (su pluviómetro cuenta menos horas de lluvia). 90/40 mejor que 60/30 en las 12 estaciones.
    rachas con 50/65: detecta el 69-85 % de las horas reales >= 40, salvo Terrassa (61 %),
      Mollet (66 %) y Martorell/Rubí (66 %). Con 45/60 ahí: 79 %, 85 % y 85 %, con un
      15-31 % de falsas -> Zone.gusts en src/lib/zones.ts. Badalona, Castelldefels y
      Granollers no tienen rachas a 10 m.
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
RAIN_MM, RAIN_P, MAYBE_P = 0.2, 90, 40  # = THRESHOLDS de src/lib/rules.ts
GUST, STRONG = 50, 65
MAIN, DEFAULT = 'meteofrance_arome_france_hd', 'best_match'

# Estación de Meteocat -> zona a la que representa
ESTACIONES = {
    'X4': 'Barcelona (Raval)',
    'X8': 'Barcelona (Zona Univ.)',
    'WU': 'Badalona',
    'XL': 'El Prat',
    'YY': 'Castelldefels (Viladecans)',
    'XC': 'Martorell/Rubí (Castellbisbal)',
    'XV': 'Sant Cugat',
    'XF': 'Sabadell',
    'YK': 'Terrassa',
    'XG': 'Mollet (Parets)',
    'YM': 'Granollers',
    'YV': 'Mataró',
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


def metadatos(datos: Path):
    rows = fetch('https://analisi.transparenciacatalunya.cat/resource/yqwd-vj5e.json?$limit=1000', datos / 'estaciones.json')
    return {r['codi_estacio']: r for r in rows}


def prevision(st, lat, lon, desde, hasta, datos: Path):
    """{variable: {hora UTC de inicio: valor}} con la serie de la web (AROME HD y, si falta, best_match)."""
    out = defaultdict(dict)
    for a, b in trimestres(desde, hasta):
        q = urllib.parse.urlencode({
            'latitude': lat, 'longitude': lon, 'start_date': a, 'end_date': b,
            'hourly': 'precipitation,precipitation_probability,wind_gusts_10m',
            'models': f'{DEFAULT},{MAIN}', 'timezone': 'GMT', 'timeformat': 'unixtime',
        })
        d = fetch(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}', datos / f'om_{st}_{a}.json')
        if 'hourly' not in d:
            raise SystemExit(f'Open-Meteo {st} {a}: {d}')
        h = d['hourly']
        get = lambda k: h.get(k) or [None] * len(h['time'])
        for i, t in enumerate(h['time']):
            k = t - H  # Open-Meteo da en T lo de T-1 a T
            for var, main, dflt in (('mm', 'precipitation_' + MAIN, 'precipitation_' + DEFAULT),
                                    ('gust', 'wind_gusts_10m_' + MAIN, 'wind_gusts_10m_' + DEFAULT)):
                v = get(main)[i]
                v = v if v is not None else get(dflt)[i]
                if v is not None:
                    out[var][k] = v
            p = get('precipitation_probability_' + DEFAULT)[i]
            if p is not None:
                out['prob'][k] = p
            m = get('precipitation_' + DEFAULT)[i]
            if m is not None:
                out['mm_bm'][k] = m
    return out


def observado(st, variable, desde, hasta, datos: Path, agg):
    q = urllib.parse.urlencode({
        '$where': f"codi_variable='{variable}' AND codi_estacio='{st}' AND data_lectura between '{desde}T00:00:00' and '{hasta}T23:59:59'",
        '$select': 'data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000'})
    vals = defaultdict(list)
    for r in fetch(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', datos / f'obs_{st}_{variable}_{desde}_{hasta}.json'):
        t = int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp())
        vals[t - t % H].append(float(r['valor_lectura']))
    return {h: agg(v) for h, v in vals.items() if len(v) == 2}  # solo horas con las dos medias horas


def lluvia(fc, obs):
    hours = sorted(set(obs) & set(fc['mm']) & set(fc['prob']))
    local = {h: datetime.fromtimestamp(h, MADRID) for h in hours}
    day = [h for h in hours if 6 <= local[h].hour <= 22]
    rained = {h for h in hours if obs[h] >= RAIN_MM}
    near = lambda h, s: any(h + d * H in s for d in (-1, 0, 1))

    def niveles(mm, rain_p, maybe_p):
        return {h: 'rain' if mm[h] >= RAIN_MM or fc['prob'][h] >= rain_p else ('maybe' if fc['prob'][h] >= maybe_p else 'dry')
                for h in hours}

    def puntua(level):
        warned = {h for h in hours if level[h] == 'rain'}
        hits = sum(1 for h in rained if near(h, warned))
        fa = sum(1 for h in warned if not near(h, rained))
        rain_days = {local[h].date() for h in day if h in rained}
        warn_days = {local[h].date() for h in day if level[h] != 'dry'}
        lluvia_days = {local[h].date() for h in day if level[h] == 'rain'}
        return {
            'pod': hits / len(rained) if rained else 0,
            'far': fa / len(warned) if warned else 0,
            'csi': hits / (len(rained) + fa) if rained else 0,
            'dias_lluvia': len(rain_days),
            'lluvia_seco': len(lluvia_days - rain_days),
            'aviso_seco': len(warn_days - rain_days),
            'sin_aviso': len(rain_days - warn_days),
        }

    mm_bm = {h: fc['mm_bm'].get(h, fc['mm'][h]) for h in hours}
    calib = {}
    for lo, hi in ((40, 90), (90, 101)):
        hs = [h for h in hours if fc['mm'][h] < RAIN_MM and lo <= fc['prob'][h] < hi]
        calib[lo] = (len(hs), sum(near(h, rained) for h in hs) / len(hs) if hs else 0)
    return {
        'horas': len(hours), 'horas_lluvia': len(rained),
        'actual': puntua(niveles(fc['mm'], RAIN_P, MAYBE_P)),
        'antes': puntua(niveles(fc['mm'], 60, 30)),
        'best_match': puntua(niveles(mm_bm, RAIN_P, MAYBE_P)),
        'calib': calib,
    }


def viento(fc, obs):
    hours = sorted(set(obs) & set(fc['gust']))
    local = {h: datetime.fromtimestamp(h, MADRID) for h in hours}
    day = [h for h in hours if 6 <= local[h].hour <= 22]
    near = lambda h, s: any(h + d * H in s for d in (-1, 0, 1))
    dias = lambda hs: len({local[h].date() for h in hs})

    def score(th_obs, th_fc):
        ev = {h for h in day if obs[h] >= th_obs}
        warned = {h for h in day if fc['gust'][h] >= th_fc}
        hits = sum(1 for h in ev if near(h, warned))
        fa = sum(1 for h in warned if not near(h, ev))
        return dias(warned), (hits / len(ev) if ev else None), (fa / len(warned) if warned else 0), dias(ev)

    xs = sorted(obs[h] for h in day)
    fs = sorted(fc['gust'][h] for h in day)
    return {'p99_obs': xs[int(0.99 * len(xs))], 'p99_fc': fs[int(0.99 * len(fs))],
            'aviso': score(40, GUST), 'fuerte': score(60, STRONG)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-zonas', type=Path)
    ap.add_argument('--estaciones', default=','.join(ESTACIONES))
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)

    meta = metadatos(args.datos)
    rows = []
    for st in args.estaciones.split(','):
        m = meta[st]
        lat, lon = round(float(m['latitud']), 2), round(float(m['longitud']), 2)
        print(f'{st} {ESTACIONES.get(st, m["nom_estacio"])} ({lat}, {lon}, {m["altitud"]} m)…', flush=True)
        fc = prevision(st, lat, lon, args.desde, args.hasta, args.datos)
        rain = observado(st, 35, args.desde, args.hasta, args.datos, sum)
        gust = observado(st, 50, args.desde, args.hasta, args.datos, lambda v: max(v) * 3.6)  # m/s -> km/h
        rows.append((st, ESTACIONES.get(st, m['nom_estacio']), float(m['altitud']),
                     lluvia(fc, rain) if rain else None, viento(fc, gust) if gust else None))

    print(f'\n## Lluvia con las reglas actuales ({RAIN_P} % / {MAYBE_P} %), tolerancia ±1 h; días de 6 a 23 h')
    print(f'{"zona":31} {"alt":>4} {"h":>5} {"h lluv":>6} | {"detecta":>7} {"falsas":>6} {"CSI":>4} | '
          f'{"días lluv":>9} {"«Lluvia» seco":>13} {"aviso seco":>10} {"sin aviso":>9} | {"CSI 60/30":>9} {"CSI bm":>6}')
    for st, name, alt, r, _ in rows:
        if not r:
            print(f'{name:31} sin datos de lluvia')
            continue
        a = r['actual']
        print(f'{name:31} {alt:4.0f} {r["horas"]:5d} {r["horas_lluvia"]:6d} | {a["pod"]:7.0%} {a["far"]:6.0%} {a["csi"]:4.2f} | '
              f'{a["dias_lluvia"]:9d} {a["lluvia_seco"]:13d} {a["aviso_seco"]:10d} {a["sin_aviso"]:9d} | '
              f'{r["antes"]["csi"]:9.2f} {r["best_match"]["csi"]:6.2f}')

    print('\n## Probabilidad cuando AROME HD no da lluvia: horas y en cuántas llovió (±1 h)')
    print(f'{"zona":31} {"40-90 %":>15} {"90-100 %":>15}')
    for st, name, alt, r, _ in rows:
        if r:
            c = r['calib']
            print(f'{name:31} {c[40][0]:5d} h {c[40][1]:5.0%}   {c[90][0]:5d} h {c[90][1]:5.0%}')

    print(f'\n## Rachas, de 6 a 23 h, tolerancia ±1 h (aviso: previsto ≥ {GUST} vs real ≥ 40; fuerte: ≥ {STRONG} vs real ≥ 60)')
    print(f'{"zona":31} {"p99 real":>8} {"p99 prev":>8} | {"días aviso":>10} {"detecta":>7} {"falsas":>6} {"días ≥40":>8} | '
          f'{"días fuerte":>11} {"detecta":>7} {"días ≥60":>8}')
    for st, name, alt, _, w in rows:
        if not w:
            print(f'{name:31} sin datos de rachas a 10 m')
            continue
        a, f = w['aviso'], w['fuerte']
        pct = lambda x: '   –' if x is None else f'{x:4.0%}'
        print(f'{name:31} {w["p99_obs"]:8.0f} {w["p99_fc"]:8.0f} | {a[0]:10d} {pct(a[1]):>7} {a[2]:6.0%} {a[3]:8d} | '
              f'{f[0]:11d} {pct(f[1]):>7} {f[3]:8d}')


if __name__ == '__main__':
    main()
