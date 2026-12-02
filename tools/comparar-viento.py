#!/usr/bin/env python3
"""Compara las rachas de viento previstas por Open-Meteo con las observadas en Barcelona.

Uso:
    python3 tools/comparar-viento.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]
                                     [--modelos best_match,meteofrance_arome_france_hd]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-viento); bórralos para volver a descargar.

Fuentes (las mismas que tools/comparar-modelos.py):
- Previsión: Historical Forecast API de Open-Meteo. Mide la previsión a pocas horas vista.
  Las consultas de un año con varios modelos pueden tardar minutos y provocar
  "429 Too many concurrent requests": por eso se pide por trimestres, de una en una, con
  reintentos; un modelo que no se puede descargar se salta.
- Observación: Meteocat (XEMA), racha máxima a 10 m (variable 50, m/s), lecturas semihorarias
  en UTC marcadas con su inicio. Raval (X4) y Zona Universitària (X8): se toma la mayor de las
  dos (una racha en cualquier punto de la ciudad cuenta). Observatori Fabra (D5, 410 m) solo
  como referencia.

Horas: todo en UTC y cada hora etiquetada con su inicio. Open-Meteo da en T la racha máxima
de la hora anterior -> etiqueta T-1 (como la lluvia).

Los umbrales de aviso son THRESHOLDS.gustKmh y strongGustKmh de src/lib/rules.ts.

Resultado de 2025-12-01 a 2026-11-30, de 6 a 23 h (medido el 2026-12-02), con el que se
eligieron AROME HD y los umbrales de 50 y 65 km/h:
    rachas reales >= 40 km/h: 48 días al año; >= 50: 24; >= 60: 7; >= 70: 2
    correlación a 0 h: best_match 0,76, AROME seamless 0,82, AROME HD 0,85
    los modelos exageran: p99 observado 52 km/h; best_match 58, AROME HD 63
    best_match >= 45 (umbral anterior): ~49 días, detecta 66 % de las horas reales >= 40, 26 % falsas
    AROME HD   >= 50: ~47 días, detecta 77 %, 12 % falsas
    AROME HD   >= 65: ~14 días, detecta 80 % de las horas reales >= 60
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

LAT, LON = 41.39, 2.17
H = 3600
MADRID = ZoneInfo('Europe/Madrid')
NOMBRES = {'best_match': 'por defecto', 'meteofrance_seamless': 'AROME seamless', 'meteofrance_arome_france_hd': 'AROME HD'}


def fetch(url: str, path: Path, intentos: int = 6):
    if path.exists():
        return json.loads(path.read_text())
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'motobrief-comparar'})
            with urllib.request.urlopen(req, timeout=300) as res:
                data = res.read()
            path.write_bytes(data)
            return json.loads(data)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            espera = 30 * (i + 1)
            print(f'  {path.name}: {e}; reintento en {espera} s')
            time.sleep(espera)
    return None


def trimestres(desde: str, hasta: str):
    d, fin = date.fromisoformat(desde), date.fromisoformat(hasta)
    while d <= fin:
        m = d.month + 3
        siguiente = date(d.year + (m - 1) // 12, (m - 1) % 12 + 1, 1)
        yield d.isoformat(), min(fin, date.fromordinal(siguiente.toordinal() - 1)).isoformat()
        d = siguiente


def modelo(nombre, desde, hasta, datos: Path):
    gust = {}
    for a, b in trimestres(desde, hasta):
        q = urllib.parse.urlencode({'latitude': LAT, 'longitude': LON, 'start_date': a, 'end_date': b,
                                    'hourly': 'wind_gusts_10m', 'models': nombre, 'timezone': 'GMT', 'timeformat': 'unixtime'})
        print(f'Open-Meteo {nombre} {a}…{b}')
        d = fetch(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}', datos / f'{nombre}_{a}.json')
        if not d or 'hourly' not in d:
            print(f'  sin datos de {nombre}: se salta este modelo')
            return None
        h = d['hourly']
        gust.update({t - H: x for t, x in zip(h['time'], h['wind_gusts_10m']) if x is not None})
    return gust


def estacion(st, desde, hasta, datos: Path):
    q = urllib.parse.urlencode({
        '$where': f"codi_variable='50' AND codi_estacio='{st}' AND data_lectura between '{desde}T00:00:00' and '{hasta}T23:59:59'",
        '$select': 'data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000'})
    print(f'Meteocat {st}')
    vals = defaultdict(list)
    for r in fetch(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', datos / f'meteocat_{st}_{desde}_{hasta}.json'):
        t = int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp())
        vals[t - t % H].append(float(r['valor_lectura']) * 3.6)  # m/s -> km/h
    return {h: max(v) for h, v in vals.items() if len(v) == 2}


def pct(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p / 100 * len(xs)))]


def corr(a, b, keys):
    xs, ys = [a[k] for k in keys], [b[k] for k in keys]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    var = (sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)) ** 0.5
    return cov / var if var else 0


def score(obs, fc, hours, th_obs, th_fc, tol=1):
    ev = {h for h in hours if obs[h] >= th_obs}
    warned = {h for h in hours if fc.get(h, -1) >= th_fc}
    near = lambda h, s: any(h + d * H in s for d in range(-tol, tol + 1))
    hits = sum(1 for h in ev if near(h, warned))
    fa = sum(1 for h in warned if not near(h, ev))
    return (hits / len(ev) if ev else 0), (fa / len(warned) if warned else 0)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-viento', type=Path)
    ap.add_argument('--modelos', default='best_match,meteofrance_seamless,meteofrance_arome_france_hd')
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)

    obs = {st: estacion(st, args.desde, args.hasta, args.datos) for st in ('X4', 'X8', 'D5')}
    city = {h: max(obs['X4'][h], obs['X8'][h]) for h in set(obs['X4']) & set(obs['X8'])}
    gusts = {}
    for m in args.modelos.split(','):
        g = modelo(m, args.desde, args.hasta, args.datos)
        if g:
            gusts[NOMBRES.get(m, m)] = g
    if not gusts:
        raise SystemExit('No se ha podido descargar ningún modelo')

    common = sorted(set(city).intersection(*(set(g) for g in gusts.values())))
    day = [h for h in common if 6 <= datetime.fromtimestamp(h, MADRID).hour <= 22]
    dias = lambda hs: len({datetime.fromtimestamp(h, MADRID).date() for h in hs})
    print(f'\n{len(common)} h con datos ({len(day)} de 6 a 23 h, {dias(day)} días)')

    print('\n## Rachas (km/h)')
    for nombre, s in [('Raval', obs['X4']), ('Zona Universitària', obs['X8']), ('Fabra (410 m)', obs['D5']),
                      ('ciudad = máx(Raval, ZU)', city)] + [(f'modelo {n}', g) for n, g in gusts.items()]:
        xs = [s[h] for h in common if h in s]
        print(f'  {nombre:26} media {sum(xs)/len(xs):5.1f}  p50 {pct(xs, 50):5.1f}  p90 {pct(xs, 90):5.1f}  p99 {pct(xs, 99):5.1f}  máx {max(xs):5.1f}')

    print('\n## Días al año con rachas reales (ciudad, de 6 a 23 h)')
    for th in (30, 40, 50, 60, 70):
        hs = [h for h in day if city[h] >= th]
        print(f'  ≥ {th} km/h: {len(hs):4d} h en {dias(hs):3d} días')

    print('\n## Desfase: correlación con el modelo desplazado k horas (el máximo debería estar en 0)')
    for n, g in gusts.items():
        cells = [f'{k:+d}h {corr(city, {h + k * H: v for h, v in g.items()}, [h for h in common if h - k * H in g]):.2f}' for k in range(-2, 3)]
        print(f'  {n:15}', '  '.join(cells))

    print('\n## Avisar con racha prevista ≥ umbral (de 6 a 23 h, tolerancia ±1 h)')
    print(f'  {"modelo":15} {"umbral":>6} {"días aviso":>10} {"detecta ≥40":>12} {"falsas":>7} {"detecta ≥60":>12} {"falsas":>7}')
    for n, g in gusts.items():
        for t in (40, 45, 50, 55, 60, 65, 70):
            d40, f40 = score(city, g, day, 40, t)
            d60, f60 = score(city, g, day, 60, t)
            print(f'  {n:15} {t:6d} {dias([h for h in day if g.get(h, -1) >= t]):10d} {d40:12.0%} {f40:7.0%} {d60:12.0%} {f60:7.0%}')


if __name__ == '__main__':
    main()
