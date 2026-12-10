#!/usr/bin/env python3
"""¿Acierta más la hora de la lluvia con la previsión cada 15 min de AROME HD que con la horaria?

Uso:
    python3 tools/comparar-15min.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]
                                    [--estaciones X4,X8,...]

Solo usa la biblioteca estándar. Descarga los datos la primera vez y los guarda en --datos
(por defecto /tmp/motobrief-15min); bórralos para volver a descargar. Pide los datos por
trimestres y de uno en uno: con un año de golpe, Open-Meteo responde 429.

Fuentes:
- Previsión cada 15 min: modelo `meteofrance_arome_france_hd_15min` de Open-Meteo (datos propios
  cada 15 min). Ojo: con `minutely_15` y cualquier otro modelo (best_match, AROME HD horario),
  Open-Meteo reparte la lluvia de la hora en cuatro partes iguales: no aportan nada.
- Previsión horaria: la de la web (mm de AROME HD, si falta los de best_match, y probabilidad de
  best_match), con las reglas de src/lib/rules.ts.
- Observación: pluviómetros de Meteocat (XEMA, lecturas cada media hora).
Ambas del histórico de Open-Meteo, que guarda las primeras horas de cada pasada: mide la
previsión a pocas horas vista, que es para lo que serviría la de 15 min («¿me mojo si salgo ya?»).

Tiempos en UTC y cada intervalo etiquetado con su inicio:
- Open-Meteo da en T lo caído en el intervalo que acaba en T (15 min o 1 h).
- Meteocat marca cada media hora con su inicio.
Se compara por medias horas (la resolución de Meteocat): dos cuartos de hora de previsión
forman una media hora. Solo horas del día, de 6 a 23 h (hora de Madrid).

Métricas:
- Medias horas: una media hora «llueve» si el pluviómetro marca >= --obs mm. La previsión
  horaria avisa las dos medias horas de cada hora con «Lluvia»; la de 15 min, las medias horas
  con >= --mm15 mm. Aciertos con tolerancia ±30 min. CSI = aciertos / (aciertos + fallos + falsas).
- Empieza a llover: medias horas con lluvia tras 2 h secas. Para cada una se busca el empiece
  previsto más cercano (media hora con aviso tras una sin aviso) a ±3 h y se mide el error.
  La previsión horaria solo puede decir «a las 18 h»: su empiece es la primera media hora.
- Deja de llover: igual, con la última media hora de lluvia antes de 2 h secas.

Resultado de 2025-12-01 a 2026-11-30, 10 estaciones (--obs 0.2), 799 empieces y 741 finales:
                      detecta falsas  CSI | empieza ±30 / ±60 min, sin aviso, sesgo | para ±30 / ±60
    web (horaria)       82 %   44 %  0,45 |   33 % / 46 %, 27 %, -19 min         |   30 % / 47 %
    15 min >= 0,1 mm    70 %   37 %  0,49 |   40 % / 57 %, 20 %,  -3 min         |   41 % / 57 %
    15 min >= 0,2 mm    63 %   32 %  0,49 |   34 % / 50 %, 27 %,  +5 min         |   38 % / 51 %
    15 min >= 0,3 mm    57 %   29 %  0,47 |   30 % / 45 %, 33 %,  +8 min         |   35 % / 47 %
- La de 15 min acierta algo mejor cuándo empieza y para (unos 10 puntos más a ±1 h, sin sesgo),
  pero 6 de cada 10 veces se equivoca en más de 30 min: no da para decir «empieza a las 18:30».
- Detecta menos lluvia que la web (70 % frente a 82 %): no sirve para sustituir a la horaria.
- Solo llega unas horas por delante (el 2026-12-10 a las 15:20 tenía datos hasta las 20:00).
Decisión (2026-12-10): no se usa en la web (el usuario prefiere detectar más lluvia y no da para
horas exactas). Volver a medir si Open-Meteo añade otra fuente cada 15 min (p. ej. radar).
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

MODEL15 = 'meteofrance_arome_france_hd_15min'
MAIN, DEFAULT = 'meteofrance_arome_france_hd', 'best_match'
RAIN_MM, RAIN_P = 0.2, 90  # = THRESHOLDS de src/lib/rules.ts («Lluvia»)
H, S, Q = 3600, 1800, 900
DRY_SLOTS = 4  # 2 h secas antes de empezar o después de parar
WINDOW = 6  # ±3 h para buscar el empiece previsto
MADRID = ZoneInfo('Europe/Madrid')

ESTACIONES = {
    'X4': 'Barcelona (Raval)',
    'X8': 'Barcelona (Zona Univ.)',
    'WU': 'Badalona',
    'XL': 'El Prat',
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
            print(f'  {path.name}: {e}; reintento en {espera} s', flush=True)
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
    """(mm15 por media hora, «Lluvia» de la web por hora), claves = inicio en UTC."""
    mm15, web = {}, {}
    for a, b in trimestres(desde, hasta):
        q = urllib.parse.urlencode({
            'latitude': lat, 'longitude': lon, 'start_date': a, 'end_date': b,
            'minutely_15': 'precipitation', 'hourly': 'precipitation,precipitation_probability',
            'models': f'{DEFAULT},{MAIN},{MODEL15}', 'timezone': 'GMT', 'timeformat': 'unixtime',
        })
        d = fetch(f'https://historical-forecast-api.open-meteo.com/v1/forecast?{q}', datos / f'om_{st}_{a}.json')
        if 'minutely_15' not in d or 'hourly' not in d:
            raise SystemExit(f'Open-Meteo {st} {a}: {d}')
        m = d['minutely_15']
        quarters = defaultdict(list)
        for t, v in zip(m['time'], m['precipitation_' + MODEL15]):
            if v is not None:
                start = t - Q
                quarters[start - start % S].append(v)
        mm15.update({s: sum(v) for s, v in quarters.items() if len(v) == 2})
        h = d['hourly']
        get = lambda k: h.get(k) or [None] * len(h['time'])
        for i, t in enumerate(h['time']):
            mm = get('precipitation_' + MAIN)[i]
            mm = mm if mm is not None else get('precipitation_' + DEFAULT)[i]
            p = get('precipitation_probability_' + DEFAULT)[i]
            if mm is not None and p is not None:
                web[t - H] = mm >= RAIN_MM or p >= RAIN_P
    return mm15, web


def observado(st, desde, hasta, datos: Path):
    q = urllib.parse.urlencode({
        '$where': f"codi_variable='35' AND codi_estacio='{st}' AND data_lectura between '{desde}T00:00:00' and '{hasta}T23:59:59'",
        '$select': 'data_lectura,valor_lectura', '$order': 'data_lectura', '$limit': '100000'})
    rows = fetch(f'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json?{q}', datos / f'obs_{st}_{desde}_{hasta}.json')
    return {int(datetime.fromisoformat(r['data_lectura'][:19]).replace(tzinfo=timezone.utc).timestamp()): float(r['valor_lectura'])
            for r in rows}


def onsets(rain: dict, slots: list, end=False):
    """Medias horas en que empieza (o, con end, acaba) la lluvia tras (o antes de) 2 h secas."""
    step = S if end else -S
    out = []
    for s in slots:
        if not rain.get(s):
            continue
        around = [s + step * k for k in range(1, DRY_SLOTS + 1)]
        if all(a in rain and not rain[a] for a in around):
            out.append(s)
    return out


def edges(warned: dict, end=False):
    """Empieces (o finales) previstos: media hora con aviso tras (o antes de) una sin aviso."""
    step = S if end else -S
    return {s for s, w in warned.items() if w and (s + step) in warned and not warned[s + step]}


def errores(events, predicted):
    """Error en minutos del borde previsto más cercano a ±3 h (None si no hay)."""
    out = []
    for s in events:
        cands = [k for k in range(-WINDOW, WINDOW + 1) if s + k * S in predicted]
        out.append(min(cands, key=lambda k: (abs(k), k)) * 30 if cands else None)
    return out


def resumen_errores(errs):
    n = len(errs)
    if not n:
        return 'sin casos'
    found = [e for e in errs if e is not None]
    pct = lambda c: f'{c / n:4.0%}'
    media = sum(found) / len(found) if found else 0
    return (f'n={n:3d} | exacto {pct(sum(e == 0 for e in found))} · ±30 min {pct(sum(abs(e) <= 30 for e in found))} · '
            f'±60 min {pct(sum(abs(e) <= 60 for e in found))} · sin aviso a ±3 h {pct(n - len(found))} | '
            f'sesgo {media:+.0f} min')


def puntua(warned: dict, rain: dict, slots: list):
    near = lambda s, d: any(d.get(s + k * S) for k in (-1, 0, 1))
    rained = [s for s in slots if rain[s]]
    w = [s for s in slots if warned[s]]
    hits = sum(1 for s in rained if near(s, warned))
    fa = sum(1 for s in w if not near(s, rain))
    return {'pod': hits / len(rained) if rained else 0, 'far': fa / len(w) if w else 0,
            'csi': hits / (len(rained) + fa) if rained else 0, 'avisos': len(w)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-15min', type=Path)
    ap.add_argument('--estaciones', default=','.join(ESTACIONES))
    ap.add_argument('--obs', type=float, default=0.2, help='mm en media hora para contar que llueve')
    ap.add_argument('--mm15', default='0.1,0.2,0.3', help='umbrales de la previsión de 15 min (mm en media hora)')
    args = ap.parse_args()
    args.datos.mkdir(parents=True, exist_ok=True)
    mm15_ths = [float(x) for x in args.mm15.split(',')]

    meta = metadatos(args.datos)
    total = defaultdict(lambda: defaultdict(list))
    for st in args.estaciones.split(','):
        m = meta[st]
        lat, lon = round(float(m['latitud']), 2), round(float(m['longitud']), 2)
        name = ESTACIONES.get(st, m['nom_estacio'])
        print(f'\n## {st} {name} ({lat}, {lon})', flush=True)
        mm15, web = prevision(st, lat, lon, args.desde, args.hasta, args.datos)
        obs = observado(st, args.desde, args.hasta, args.datos)
        slots = sorted(s for s in set(obs) & set(mm15) if (s - s % H) in web)
        rain = {s: obs[s] >= args.obs for s in slots}
        day = [s for s in slots if 6 <= datetime.fromtimestamp(s, MADRID).hour <= 22]
        print(f'medias horas: {len(slots)} (del día {len(day)}), con lluvia {sum(rain[s] for s in day)}; '
              f'cobertura 15 min {len(mm15) / max(1, len(set(obs))):.0%}')
        series = {'web (horaria)': {s: web[s - s % H] for s in slots}}
        for th in mm15_ths:
            series[f'15 min >= {th} mm'] = {s: mm15[s] >= th for s in slots}
        starts, ends = onsets(rain, day), onsets(rain, day, end=True)
        for label, warned in series.items():
            sc = puntua(warned, rain, day)
            es, ee = errores(starts, edges(warned)), errores(ends, edges(warned, end=True))
            for k in ('pod', 'far', 'csi'):
                total[label][k].append(sc[k])
            total[label]['es'] += es
            total[label]['ee'] += ee
            print(f'  {label:16} detecta {sc["pod"]:4.0%} falsas {sc["far"]:4.0%} CSI {sc["csi"]:.2f} ({sc["avisos"]} avisadas)')
            print(f'  {"":16} empieza: {resumen_errores(es)}')
            print(f'  {"":16} para:    {resumen_errores(ee)}')

    print('\n## Todas las estaciones (media de CSI; empieces y finales juntos)')
    for label, t in total.items():
        mean = lambda k: sum(t[k]) / len(t[k])
        print(f'{label:16} detecta {mean("pod"):4.0%} falsas {mean("far"):4.0%} CSI {mean("csi"):.2f}')
        print(f'{"":16} empieza: {resumen_errores(t["es"])}')
        print(f'{"":16} para:    {resumen_errores(t["ee"])}')


if __name__ == '__main__':
    main()
