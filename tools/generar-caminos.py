#!/usr/bin/env python3
"""Por dónde se va de una zona a otra, para «Gasolineras»: escribe src/data/caminos.json.

Uso (solo al añadir una zona o cambiar una ruta del finde; el resultado va en el repo):
    python3 tools/generar-caminos.py [--datos DIR]

- `trayectos`: la carretera entre cada par de zonas de src/lib/zones.ts (OpenStreetMap, servidor de
  pruebas de OSRM: una petición por segundo). Solo un sentido, «a_b» en el orden de ZONES.
- `rutas`: las de Ruta del finde (src/data/rutas.json).
Todo simplificado a 80 m: las gasolineras se buscan a 1 o 2 km. En la página se cita OpenStreetMap (ODbL).
"""
import argparse, json, re, sys
from itertools import combinations
from pathlib import Path

import importlib.util
AQUI = Path(__file__).parent
spec = importlib.util.spec_from_file_location('generar_rutas', AQUI / 'generar-rutas.py')
gr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gr)


def main():
    sys.setrecursionlimit(20000)
    ap = argparse.ArgumentParser()
    ap.add_argument('--datos', default='/tmp/diademoto-caminos', type=Path)
    D = ap.parse_args().datos
    D.mkdir(parents=True, exist_ok=True)
    fino = lambda t: [[round(a, 4), round(b, 4)] for a, b in gr.simplifica(t, 0.08)]
    zonas = re.findall(r"\{ id: '([a-z-]+)', name: .*?lat: ([\d.]+), lon: ([\d.]+)", (AQUI / '../src/lib/zones.ts').read_text())
    trayectos = {}
    for (a, la, lo), (b, lb, lp) in combinations(zonas, 2):
        j = gr.pide(f'https://router.project-osrm.org/route/v1/driving/{lo},{la};{lp},{lb}?overview=full&geometries=geojson', D / f'{a}_{b}.json')
        trayectos[f'{a}_{b}'] = fino([(y, x) for x, y in j['routes'][0]['geometry']['coordinates']])
    rutas = {r['id']: fino([tuple(p) for p in r['trazado']]) for r in json.loads((AQUI / '../src/data/rutas.json').read_text())['rutas']}
    dst = AQUI.parent / 'src/data/caminos.json'
    dst.write_text(json.dumps({'trayectos': trayectos, 'rutas': rutas}, separators=(',', ':')) + '\n')
    print(len(zonas), 'zonas,', len(trayectos), 'trayectos,', sum(map(len, trayectos.values())), 'puntos,', dst.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
