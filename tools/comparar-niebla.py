#!/usr/bin/env python3
"""¿Prevé Open-Meteo la niebla de Sabadell y El Prat? Previsión frente a los METAR de los aeropuertos.

Uso:
    python3 tools/comparar-niebla.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-niebla); bórralos para volver a descargar.

Fuentes:
- Observación: METAR de Sabadell (LELL, automático las 24 h) y El Prat (LEBL), cada media hora,
  del archivo público de la Iowa Environmental Mesonet (mesonet.agron.iastate.edu). Visibilidad
  en millas (se pasa a metros); el METAR da como mucho 10 km.
- Previsión: Historical Forecast API de Open-Meteo (pocas horas vista). Solo ICON da visibilidad
  (best_match = icon_seamless); AROME HD no, así que se prueba también con su humedad y su viento.

Una hora «tiene niebla» si algún METAR de esa hora da menos de --niebla metros (1000 por
defecto: la definición de niebla). Horas en UTC etiquetadas con su inicio (Open-Meteo da en T el
valor instantáneo de T: se compara con los METAR de T-30 min a T+30 min). Solo de 6 a 23 h
(hora de Madrid), y además las mañanas (6 a 10 h), que es cuando hay niebla y se va a trabajar.

Métricas por candidato a aviso: detecta (horas con niebla avisadas, ±1 h), falsas (horas
avisadas sin niebla a ±1 h), CSI, y por días: mañanas con niebla, avisadas y avisos en falso.

Resultado (mañanas de 6 a 10 h con niebla < 1000 m; avisadas / en falso):
                                   2025-12 a 2026-11      2023-12 a 2025-11      tres años
    Sabadell, mañanas con niebla          9                     10                    19
      ICON visib. < 1000 m             6 / 26                 1 / 26               7 / 52
      ICON visib. < 5000 m             9 / 58                 8 / 131             17 / 189
      AROME hum. >= 95 %, viento <= 10 4 / 4                  4 / 24               8 / 28
    El Prat, mañanas con niebla           2                      6                     8
      ICON visib. < 1000 m             0 / 6                  0 / 4                0 / 10
      AROME hum. >= 95 %, viento <= 10 1 / 5                  3 / 32               4 / 37
- La niebla es rara: unas 6 mañanas al año en Sabadell y 3 en El Prat.
- Ningún candidato la prevé: el que más avisa la pierde menos pero da 10 mañanas falsas por cada
  una buena; el más fino se deja más de la mitad. El buen año de ICON (6 de 9) fue suerte:
  los dos anteriores cogió 1 de 10.
Decisión (2026-12-10): no se avisa de niebla, ni prevista ni la medida «ahora» en los aeropuertos
(unas 6 mañanas al año no compensan otra fuente con salida a Internet). Volver a medir si
Open-Meteo añade visibilidad de AROME.
"""
import argparse
import csv
import io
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
MILE = 1609.34
MADRID = ZoneInfo('Europe/Madrid')
AEROPUERTOS = {'LELL': ('Sabadell', 41.52, 2.10), 'LEBL': ('El Prat', 41.30, 2.08)}
AROME, ICON = 'meteofrance_arome_france_hd', 'best_match'


def fetch(url: str, path: Path, raw=False, intentos: int = 6):
    if not path.exists():
        for i in range(intentos):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'motobrief-comparar'})
                with urllib.request.urlopen(req, timeout=300) as res:
                    path.write_bytes(res.read())
                time.sleep(3)  # sin prisa: son servicios gratuitos
                break
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
                espera = 30 * (i + 1)
                print(f'  {path.name}: {e}; reintento en {espera} s', flush=True)
                time.sleep(espera)
        else:
            raise SystemExit(f'No se ha podido descargar {path.name}')
    return path.read_text() if raw else json.loads(path.read_text())


def trimestres(desde: str, hasta: str):
    d, fin = date.fromisoformat(desde), date.fromisoformat(hasta)
    while d <= fin:
        m = d.month + 3
        siguiente = date(d.year + (m - 1) // 12, (m - 1) % 12 + 1, 1)
        yield d.isoformat(), min(fin, date.fromordinal(siguiente.toordinal() - 1)).isoformat()
        d = siguiente


def metar(icao, desde, hasta, datos: Path):
    """{hora UTC: visibilidad mínima en metros} con los METAR de T-30 min a T+30 min."""
    a, b = date.fromisoformat(desde), date.fromordinal(date.fromisoformat(hasta).toordinal() + 1)
    q = urllib.parse.urlencode([
        ('station', icao), ('data', 'vsby'), ('tz', 'Etc/UTC'), ('format', 'onlycomma'), ('latlon', 'no'),
        ('missing', 'M'), ('trace', 'T'), ('direct', 'no'), ('report_type', '3'), ('report_type', '4'),
        ('year1', a.year), ('month1', a.month), ('day1', a.day), ('year2', b.year), ('month2', b.month), ('day2', b.day)])
    text = fetch(f'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?{q}', datos / f'metar_{icao}_{desde}_{hasta}.csv', raw=True)
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        if r['vsby'] == 'M':
            continue
        t = int(datetime.fromisoformat(r['valid']).replace(tzinfo=timezone.utc).timestamp())
        h = (t + H // 2) // H * H  # la hora en punto más cercana
        out[h] = min(out.get(h, 1e9), float(r['vsby']) * MILE)
    return out


def prevision(icao, lat, lon, desde, hasta, datos: Path):
    out = defaultdict(dict)
    for a, b in trimestres(desde, hasta):
        q = urllib.parse.urlencode({
            'latitude': lat, 'longitude': lon, 'start_date': a, 'end_date': b,
            'hourly': 'visibility,relative_humidity_2m,wind_speed_10m',
            'models': f'{ICON},{AROME}', 'timezone': 'GMT', 'timeformat': 'unixtime'})
        d = fetch(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}', datos / f'om_{icao}_{a}.json')
        if 'hourly' not in d:
            raise SystemExit(f'Open-Meteo {icao} {a}: {d}')
        h = d['hourly']
        for var in ('visibility', 'relative_humidity_2m', 'wind_speed_10m'):
            for model in (ICON, AROME):
                for t, v in zip(h['time'], h.get(f'{var}_{model}') or []):
                    if v is not None:
                        out[f'{var}_{model}'][t] = v
    return out


def candidatos(fc):
    vis, rh_i, rh_a, w_a = (fc[k] for k in ('visibility_' + ICON, 'relative_humidity_2m_' + ICON,
                                             'relative_humidity_2m_' + AROME, 'wind_speed_10m_' + AROME))
    out = {}
    for m in (1000, 2000, 3000, 5000):
        out[f'ICON visib. < {m} m'] = lambda h, m=m: h in vis and vis[h] < m
    for p in (97, 99):
        out[f'ICON humedad >= {p} %'] = lambda h, p=p: h in rh_i and rh_i[h] >= p
    for p in (95, 97, 99):
        out[f'AROME hum. >= {p} %, viento <= 10'] = lambda h, p=p: h in rh_a and rh_a[h] >= p and w_a.get(h, 99) <= 10
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-niebla', type=Path)
    ap.add_argument('--niebla', type=float, default=1000, help='metros de visibilidad por debajo de los que hay niebla')
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)

    for icao, (name, lat, lon) in AEROPUERTOS.items():
        obs = metar(icao, args.desde, args.hasta, args.datos)
        fc = prevision(icao, lat, lon, args.desde, args.hasta, args.datos)
        hours = sorted(h for h in obs if h in fc['visibility_' + ICON])
        local = {h: datetime.fromtimestamp(h, MADRID) for h in hours}
        day = [h for h in hours if 6 <= local[h].hour <= 22]
        fog = {h for h in hours if obs[h] < args.niebla}
        near = lambda h, s: any(h + k * H in s for k in (-1, 0, 1))
        morning = lambda h: 6 <= local[h].hour <= 10
        fog_days = {local[h].date() for h in day if h in fog and morning(h)}
        print(f'\n## {icao} {name}: {len(hours)} h, del día {len(day)}, con niebla (< {args.niebla:.0f} m) '
              f'{sum(h in fog for h in day)} h; mañanas con niebla (6-10 h): {len(fog_days)}')
        print(f'   peor visibilidad por mañana con niebla: '
              + ', '.join(f'{d:%d/%m} {min(obs[h] for h in day if local[h].date() == d and morning(h)):.0f}' for d in sorted(fog_days)))
        print(f'{"aviso":34} {"detecta":>7} {"falsas":>6} {"CSI":>4} | {"mañanas avisadas":>16} {"en falso":>8}')
        for label, warn in candidatos(fc).items():
            warned = {h for h in day if warn(h)}
            fd = [h for h in day if h in fog]
            hits = sum(1 for h in fd if near(h, warned))
            fa = sum(1 for h in warned if not near(h, fog))
            warn_days = {local[h].date() for h in warned if morning(h)}
            print(f'{label:34} {hits / len(fd) if fd else 0:7.0%} {fa / len(warned) if warned else 0:6.0%} '
                  f'{hits / (len(fd) + fa) if fd else 0:4.2f} | {len(warn_days & fog_days):7d} de {len(fog_days):<5d} '
                  f'{len(warn_days - fog_days):8d}')


if __name__ == '__main__':
    main()
