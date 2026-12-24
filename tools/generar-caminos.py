#!/usr/bin/env python3
"""Por dónde se va de una ciudad a otra, para «Gasolineras»: public/caminos/NN.json y src/data/caminos-rutas.json.

Uso (solo al añadir una ciudad o cambiar una ruta del finde; el resultado va en el repo):
    python3 tools/generar-caminos.py [--datos DIR] [--rehacer]

- `public/caminos/NN.json`: la carretera entre cada par de ciudades a MAX_KM o menos en línea recta y entre
  todas las de Barcelona y alrededores (OpenStreetMap, servidor de pruebas de OSRM: una petición por segundo).
  Solo un sentido, «a_b» en el orden de ZONES, y en el archivo de la provincia de `a`. Más lejos no hay camino:
  se busca cerca de la salida y de la llegada. Los que ya están no se vuelven a pedir (salvo --rehacer).
- `caminos-rutas.json`: las de Ruta del finde (src/data/rutas.json).
De cada uno, `p`: las provincias con gasolineras a su lado, para pedir solo esos precios. Sale de los precios
del Ministerio de ese momento. Los caminos, simplificados a 80 m: las gasolineras se buscan a 1 o 2 km. En la
página se cita OpenStreetMap (ODbL).
"""
import argparse
import importlib.util
import json
import math
import re
import sys
import urllib.request
from collections import defaultdict
from itertools import combinations
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
spec = importlib.util.spec_from_file_location('generar_rutas', AQUI / 'generar-rutas.py')
gr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gr)

MAX_KM = 30  # = MAX_CAMINO_KM de src/lib/gasolineras.ts
SIN_CARRETERA = {'ceuta', 'melilla'}  # = SIN_CARRETERA de src/lib/gasolineras.ts: por mar
MINISTERIO = 'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/'


def ciudades():
    """(id, lat, lon, provincia, de Barcelona y alrededores), en el orden de ZONES"""
    area = re.findall(r"^  \{ id: '([a-z-]+)', name: .*?lat: ([\d.]+), lon: ([\d.]+), ine: '(\d\d)", (RAIZ / 'src/lib/zones.ts').read_text(), re.M)
    resto = re.findall(r"""^\s*\['([a-z-]+)', (?:'[^']*'|"[^"]*"), '(\d\d)', (-?[\d.]+), (-?[\d.]+)""", (RAIZ / 'src/lib/zonas-espana.ts').read_text(), re.M)
    return [(i, float(a), float(b), p, True) for i, a, b, p in area] + [(i, float(a), float(b), p, False) for i, p, a, b in resto]


def distancia(p, camino):
    """Km de un punto a un camino, como distancia() de src/lib/gasolineras.ts"""
    f, menor = math.cos(math.radians(p[0])), math.inf
    for a, b in zip(camino, camino[1:]):
        ax, ay, bx, by = (a[1] - p[1]) * f * 111.195, (a[0] - p[0]) * 111.195, (b[1] - p[1]) * f * 111.195, (b[0] - p[0]) * 111.195
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        u = min(1, max(0, -(ax * dx + ay * dy) / L)) if L else 0
        menor = min(menor, math.hypot(ax + u * dx, ay + u * dy))
    return menor


def gasolineras(D):
    """[(lat, lon, provincia)] de toda España"""
    f = D / 'ministerio.json'
    if not f.exists():
        req = urllib.request.Request(MINISTERIO, headers={'Accept': 'application/json', 'User-Agent': 'diademoto.com'})
        with urllib.request.urlopen(req, timeout=120) as r:
            f.write_bytes(r.read())
    num = lambda s: float(s.replace(',', '.') or 0)
    return [(num(e['Latitud']), num(e['Longitud (WGS84)']), e['IDProvincia']) for e in json.loads(f.read_text(encoding='utf-8-sig'))['ListaEESSPrecio']]


def main():
    sys.setrecursionlimit(20000)
    ap = argparse.ArgumentParser()
    ap.add_argument('--datos', default='/tmp/diademoto-caminos', type=Path)
    ap.add_argument('--rehacer', action='store_true')
    arg = ap.parse_args()
    D = arg.datos
    D.mkdir(parents=True, exist_ok=True)
    fino = lambda t: [[round(a, 4), round(b, 4)] for a, b in gr.simplifica(t, 0.08)]
    dst = RAIZ / 'public/caminos'
    dst.mkdir(exist_ok=True)
    antes = {}
    if not arg.rehacer:
        for f in dst.glob('*.json'):
            antes |= {k: v['c'] for k, v in json.loads(f.read_text()).items()}
    est = gasolineras(D)

    def provincias(camino, km, siempre):
        g = km / 100  # algo más de `km`, en grados
        la0, la1 = min(p[0] for p in camino) - g, max(p[0] for p in camino) + g
        lo0, lo1 = min(p[1] for p in camino) - g, max(p[1] for p in camino) + g
        cerca = {p for la, lo, p in est if p not in siempre and la0 < la < la1 and lo0 < lo < lo1 and distancia((la, lo), camino) <= km}
        return sorted(cerca | set(siempre))

    por_provincia, pedidos = defaultdict(dict), 0
    for (a, la, lo, pa, xa), (b, lb, lp, pb, xb) in combinations(ciudades(), 2):
        if not (xa and xb) and (gr.km((la, lo), (lb, lp)) > MAX_KM or {a, b} & SIN_CARRETERA):
            continue
        k = f'{a}_{b}'
        if k not in antes:
            j = gr.pide(f'https://router.project-osrm.org/route/v1/driving/{lo},{la};{lp},{lb}?overview=full&geometries=geojson', D / f'{k}.json')
            r = j['routes'][0]
            antes[k] = fino([(y, x) for x, y in r['geometry']['coordinates']])
            pedidos += 1
            recta = gr.km((la, lo), (lb, lp))
            if r['distance'] / 1000 > 2.5 * recta + 5:
                print('  OJO', k, f"{r['distance'] / 1000:.0f} km por carretera, {recta:.0f} en línea recta", flush=True)
        por_provincia[pa][k] = {'p': provincias(antes[k], 1, {pa, pb}), 'c': antes[k]}
    for f in dst.glob('*.json'):
        f.unlink()
    for p, t in por_provincia.items():
        (dst / f'{p}.json').write_text(json.dumps(t, separators=(',', ':')) + '\n')
    rutas = {}
    for r in json.loads((RAIZ / 'src/data/rutas.json').read_text())['rutas']:
        c = fino([tuple(p) for p in r['trazado']])
        rutas[r['id']] = {'p': provincias(c, 2, set()), 'c': c}
    (RAIZ / 'src/data/caminos-rutas.json').write_text(json.dumps(rutas, separators=(',', ':')) + '\n')
    n = [len(t) for t in por_provincia.values()]
    print(sum(n), 'caminos,', pedidos, 'nuevos, en', len(n), 'provincias; el archivo mayor,', max(f.stat().st_size for f in dst.glob('*.json')), 'bytes')
    print('con tres provincias o más:', [k for t in por_provincia.values() for k, v in t.items() if len(v['p']) > 2])


if __name__ == '__main__':
    main()
