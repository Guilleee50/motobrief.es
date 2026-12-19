#!/usr/bin/env python3
"""Prueba umbrales de probabilidad para «Lluvia» y «Puede llover» contra la lluvia observada en Barcelona.

Uso:
    python3 tools/umbrales-probabilidad.py [--desde 2025-12-01] [--hasta 2026-11-30] [--datos DIR]
                                            [--dias src/data/acierto-dias.json]

Usa los mismos datos y la misma descarga que tools/comparar-modelos.py (mm de AROME HD y
probabilidad de best_match de la Historical Forecast API de Open-Meteo; pluviómetros de
Meteocat en el Raval y Zona Universitària). Ver allí las fuentes y las horas.

Para cada combinación (lluvia desde P1 %, puede llover desde P2 %) da:
- Lluvia (±1 h): horas avisadas, cuántas horas de lluvia detecta, cuántas avisadas no llovió, CSI
- Puede llover: horas y en cuántas llovió de verdad (±1 h)
- Seco: de las horas que se dan por secas, en cuántas llovió (te mojas sin aviso)
- Días (de 6 a 23 h, hora local): días con aviso (lluvia o puede llover) en los que no llovió
  nada y días con lluvia sin ningún aviso. Es lo que nota quien mira la web cada mañana.

Con --dias, escribe además cada día con lluvia y si tuvo aviso con los umbrales de la web
(--lluvia y --puede, 90 y 40 %): son los puntos de «Cuánto acierta» en /como-funciona.
"""
import argparse
import json
import importlib.util
from datetime import datetime
from pathlib import Path

spec = importlib.util.spec_from_file_location('comparar', Path(__file__).with_name('comparar-modelos.py'))
cm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cm)

H, RAIN_MM, MADRID = cm.H, cm.RAIN_MM, cm.MADRID
OFF = 101  # umbral que nunca se alcanza


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--desde', default='2025-12-01')
    ap.add_argument('--hasta', default='2026-11-30')
    ap.add_argument('--datos', default='/tmp/motobrief-comparar', type=Path)
    ap.add_argument('--dias', type=Path, help='JSON con los días de lluvia y si tuvieron aviso')
    ap.add_argument('--lluvia', type=int, default=90, help='umbral de «Lluvia» de la web (THRESHOLDS.rainProb)')
    ap.add_argument('--puede', type=int, default=40, help='umbral de «Puede llover» de la web (THRESHOLDS.maybeProb)')
    args = ap.parse_args()

    m, obs_raw = cm.download(args.desde, args.hasta, args.datos)
    series = {k: {t - H: x for t, x in zip(m['time'], v) if x is not None} for k, v in m.items() if k != 'time'}
    bm_mm, bm_p = series['precipitation_best_match'], series['precipitation_probability_best_match']
    hd_mm = series['precipitation_meteofrance_arome_france_hd']
    mm = lambda h: hd_mm[h] if h in hd_mm else bm_mm[h]

    st = {s: cm.hourly_obs(rows) for s, rows in obs_raw.items()}
    city = cm.mean_obs([st[s] for s in cm.STATIONS_CITY])
    hours = sorted(set(city) & set(bm_mm) & set(bm_p))
    rained = {h for h in hours if city[h] >= RAIN_MM}
    near = lambda h, s: any(h + d * H in s for d in (-1, 0, 1))
    local = {h: datetime.fromtimestamp(h, MADRID) for h in hours}
    day_hours = [h for h in hours if 6 <= local[h].hour <= 22]
    rain_days = {local[h].date() for h in day_hours if h in rained}
    all_days = {local[h].date() for h in day_hours}

    print(f'{len(hours)} h con datos, {len(rained)} h con lluvia ≥ {RAIN_MM} mm; '
          f'{len(all_days)} días, {len(rain_days)} con lluvia de 6 a 23 h')

    print('\nSolo la probabilidad, en horas en que AROME HD no da lluvia (< 0,2 mm): en cuántas llovió')
    for lo, hi in ((0, 10), (10, 20), (20, 30), (30, 40), (40, 50), (50, 60), (60, 70), (70, 80), (80, 90), (90, 101)):
        hs = [h for h in hours if mm(h) < RAIN_MM and lo <= bm_p[h] < hi]
        if hs:
            print(f'  {lo:3d}-{min(hi, 100):3d} %: {len(hs):5d} h, llovió en {sum(h in rained for h in hs) / len(hs):4.0%}'
                  f' (±1 h: {sum(near(h, rained) for h in hs) / len(hs):4.0%})')

    print(f'\n{"lluvia":>6} {"puede":>5} | {"h lluvia":>8} {"detecta":>7} {"falsas":>6} {"CSI":>4} | '
          f'{"h puede":>7} {"llovió":>6} | {"seco mojó":>9} | {"días aviso":>10} {"sin lluvia":>10} {"lluvia sin aviso":>16}')
    for rain_p in (50, 60, 70, 80, 90, OFF):
        for maybe_p in (20, 30, 40, 50, 60, OFF):
            if maybe_p != OFF and maybe_p >= rain_p:
                continue
            level = {}
            for h in hours:
                p = bm_p[h]
                level[h] = 'rain' if mm(h) >= RAIN_MM or p >= rain_p else ('maybe' if p >= maybe_p else 'dry')
            warned = {h for h in hours if level[h] == 'rain'}
            hits = sum(1 for h in rained if near(h, warned))
            fa = sum(1 for h in warned if not near(h, rained))
            csi = hits / (len(rained) + fa)
            maybe = [h for h in hours if level[h] == 'maybe']
            maybe_ok = sum(near(h, rained) for h in maybe) / len(maybe) if maybe else 0
            dry = [h for h in hours if level[h] == 'dry']
            dry_wet = sum(h in rained for h in dry) / len(dry)
            warn_days = {local[h].date() for h in day_hours if level[h] != 'dry'}
            name = lambda p: 'no' if p == OFF else f'{p} %'
            print(f'{name(rain_p):>6} {name(maybe_p):>5} | {len(warned):8d} {hits / len(rained):7.0%} {fa / len(warned):6.0%} {csi:4.2f} | '
                  f'{len(maybe):7d} {maybe_ok:6.0%} | {dry_wet:9.1%} | {len(warn_days):10d} {len(warn_days - rain_days):10d} '
                  f'{len(rain_days - warn_days):16d}')

    if args.dias:
        warn_days = {local[h].date() for h in day_hours
                     if mm(h) >= RAIN_MM or bm_p[h] >= args.puede or bm_p[h] >= args.lluvia}
        dias = [{'fecha': d.isoformat(), 'aviso': d in warn_days} for d in sorted(rain_days)]
        out = {
            'desde': args.desde,
            'hasta': args.hasta,
            'umbrales': {'lluvia': args.lluvia, 'puede': args.puede, 'mm': RAIN_MM},
            'dias': dias,
        }
        args.dias.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
        print(f'\n{args.dias}: {len(dias)} días con lluvia, {sum(not d["aviso"] for d in dias)} sin aviso')


if __name__ == '__main__':
    main()
