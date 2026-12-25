#!/usr/bin/env python3
"""Genera api/carreteras-trayectos.json: por qué carreteras se va entre cada par de ciudades (Tráfico, 0.51.0).

    python3 tools/generar-trayectos.py --urls              (una petición de OSRM por par, a MAX_KM o menos en línea recta)
    python3 tools/generar-trayectos.py --respuestas DIR    (DIR/<a>_<b>.json: lo que ha contestado OSRM a cada una)

Las respuestas, del OSRM propio (motobrief-carretera; unos segundos). Repetirlo al cambiar una ciudad. Un solo sentido,
«a_b» en el orden de ZONES. De cada par:
- `km`; `v`: las carreteras por las que más se va, para decirlas; `t`: [carretera, [[lat, lon], ...]], sin las calles.
- `f`: de quién son los avisos (dgt, sct) y `sin`: pasa por el País Vasco, del que no hay. La provincia de cada punto, la
  de la gasolinera más cercana (precios del Ministerio, como generar-caminos.py).
- Si se va por mar, solo `mar`: se mira cerca de las dos ciudades.
"""
import argparse
import importlib.util
import json
import math
from collections import defaultdict
from itertools import combinations
from pathlib import Path

AQUI = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('generar_caminos', AQUI / 'generar-caminos.py')
gc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gc)
gr = gc.gr

MAX_KM = 100  # = MAX_KM de src/lib/commute.ts
SCT, PAIS_VASCO = {'08', '17', '25', '43'}, {'01', '20', '48'}  # = fuenteProv() de src/lib/trafico.ts
largo = lambda ps: sum(gr.km(a, b) for a, b in zip(ps, ps[1:]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--urls', action='store_true')
    ap.add_argument('--respuestas', type=Path)
    ap.add_argument('--datos', default='/tmp/diademoto-caminos', type=Path)
    arg = ap.parse_args()
    pares = [(a, b) for a, b in combinations(gc.ciudades(), 2) if gr.km(a[1:3], b[1:3]) <= MAX_KM]
    if arg.urls:
        for a, b in pares:
            print(f'{a[0]}_{b[0]}', f'/route/v1/driving/{a[2]},{a[1]};{b[2]},{b[1]}?overview=false&steps=true&geometries=geojson')
        return
    arg.datos.mkdir(parents=True, exist_ok=True)
    celdas = defaultdict(list)
    for la, lo, p in gc.gasolineras(arg.datos):
        celdas[int(la * 5), int(lo * 5)].append((la, lo, p))

    def provincia(q):
        for r in range(1, 6):
            cerca = [e for i in range(-r, r + 1) for j in range(-r, r + 1) for e in celdas.get((int(q[0] * 5) + i, int(q[1] * 5) + j), ())]
            if cerca:
                return min(cerca, key=lambda e: gr.km(q, e[:2]))[2]

    out = {}
    for a, b in pares:
        k = f'{a[0]}_{b[0]}'
        r = json.loads((arg.respuestas / f'{k}.json').read_text())['routes'][0]
        pasos = [s for leg in r['legs'] for s in leg['steps']]
        if any(s['mode'] == 'ferry' for s in pasos):
            out[k] = {'mar': 1}
            continue
        trozos, kms, por_region = [], defaultdict(float), defaultdict(float)
        for s in pasos:
            ps = [(la, lo) for lo, la in s['geometry']['coordinates']]
            for i in range(0, max(1, len(ps) - 1), 20):
                por_region[provincia(ps[i])] += largo(ps[i:i + 21])
            for via in dict.fromkeys(v.strip() for v in s.get('ref', '').split(';')):
                if not via or not any(c.isdigit() or c == '-' for c in via):
                    continue
                kms[via] += s['distance'] / 1000
                otro = next((t for t in reversed(trozos) if t[0] == via), None)
                if otro and gr.km(otro[1][-1], ps[0]) < 1:
                    otro[1].extend(ps)
                else:
                    trozos.append([via, ps])
        km = r['distance'] / 1000
        regiones = defaultdict(float)
        for p, n in por_region.items():
            regiones['sct' if p in SCT else 'sin' if p in PAIS_VASCO else 'dgt'] += n
        for c in (a, b):
            regiones['sct' if c[3] in SCT else 'sin' if c[3] in PAIS_VASCO else 'dgt'] += 2
        principales = sorted((v for v in kms if kms[v] >= max(1.5, km * .08)), key=lambda v: -kms[v])[:4]
        x = {'km': round(km), 'v': [v for v in kms if v in principales], 'f': [f for f in ('dgt', 'sct') if regiones[f] >= 2]}
        if regiones['sin'] >= 2:
            x['sin'] = 1
        x['t'] = [[v, [[round(p, 3), round(q, 3)] for p, q in gr.simplifica(ps, .05)]] for v, ps in trozos if largo(ps) >= .4]
        out[k] = x
    dst = AQUI.parent / 'api/carreteras-trayectos.json'
    dst.write_text('{\n' + ',\n'.join(f'{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(",", ":"))}' for k, v in out.items()) + '\n}\n')
    print(len(out), 'pares,', sum('mar' in v for v in out.values()), 'por mar,', sum('sin' in v for v in out.values()), 'por el País Vasco,', dst.stat().st_size, 'bytes')
    print('sin carreteras:', [k for k, v in out.items() if 'mar' not in v and not v['t']])


main()
