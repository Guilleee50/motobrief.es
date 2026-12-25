#!/usr/bin/env python3
"""Genera api/carreteras-rutas.json: por qué carreteras va cada ruta de Ruta del finde (0.50.0).

    python3 tools/generar-carreteras.py --urls              (una petición de OSRM por ruta)
    python3 tools/generar-carreteras.py --respuestas DIR    (DIR/<ruta>.json: lo que ha contestado OSRM a cada una)

Con esto api/trafico.ts sabe si una incidencia está en la ruta: misma carretera y en el trozo por el que pasa. Las
respuestas, del OSRM propio (motobrief-carretera). Repetirlo al cambiar una ruta de generar-rutas.py.
"""
import argparse
import importlib.util
import json
from pathlib import Path

AQUI = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('generar_rutas', AQUI / 'generar-rutas.py')
gr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gr)
# Trozos más cortos que esto (km), fuera: rotondas y cruces
MINIMO = 0.3
# Con los puntos de generar-rutas.py, OSRM ya no va por donde el trazado publicado: se le dan puntos del trazado
POR_TRAZADO = {'garraf': 20, 'prades': 12}


def densos(ps):
    """Los mismos puntos, con más en medio: uno cada 200 m como mucho"""
    out = [tuple(ps[0])]
    for a, b in zip(ps, ps[1:]):
        n = max(1, round(gr.km(a, b) / .2))
        out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--urls', action='store_true')
    ap.add_argument('--respuestas', type=Path)
    arg = ap.parse_args()
    trazados = {r['id']: r for r in json.loads((AQUI.parent / 'src/data/rutas.json').read_text())['rutas']}
    if arg.urls:
        for id_, (_, ps) in gr.RUTAS.items():
            sitios = [(la, lo) for _, la, lo, _ in ps]
            if id_ in POR_TRAZADO:
                t, n = trazados[id_]['trazado'], POR_TRAZADO[id_]
                sitios = [t[round(i * (len(t) - 1) / n)] for i in range(n + 1)]
            print(id_, '/route/v1/driving/' + ';'.join(f'{lo},{la}' for la, lo in sitios) + '?overview=false&steps=true&geometries=geojson&continue_straight=false')
        return
    out = {}
    for id_ in gr.RUTAS:
        r = json.loads((arg.respuestas / f'{id_}.json').read_text())['routes'][0]
        if abs(r['distance'] / 1000 - trazados[id_]['km']) > 2:
            print('  OJO', id_, round(r['distance'] / 1000), 'km, y en rutas.json', trazados[id_]['km'])
        trozos = []
        for paso in (s for leg in r['legs'] for s in leg['steps']):
            via = paso.get('ref', '')
            ps = [(la, lo) for lo, la in paso['geometry']['coordinates']]
            if trozos and trozos[-1][0] == via:
                trozos[-1][1].extend(ps[1:])
            else:
                trozos.append((via, ps))
        res = []
        for via, ps in trozos:
            if sum(gr.km(a, b) for a, b in zip(ps, ps[1:])) >= MINIMO:
                res.append({'via': via, 'puntos': [[round(a, 4), round(b, 4)] for a, b in gr.simplifica(ps, 0.03)]})
        # La misma carretera partida por una rotonda es un solo trozo
        juntos = []
        for t in res:
            if t['via'] and juntos and juntos[-1]['via'] == t['via'] and gr.km(juntos[-1]['puntos'][-1], t['puntos'][0]) < MINIMO:
                juntos[-1]['puntos'] += t['puntos']
            else:
                juntos.append(t)
        out[id_] = res = juntos
        todos = [p for t in res for p in densos(t['puntos'])]
        lejos = sum(min(gr.km(p, q) for q in todos) > 0.3 for p in trazados[id_]['trazado']) / len(trazados[id_]['trazado'])
        fuera = sum(min(gr.km(p, q) for q in densos(trazados[id_]['trazado'])) > 0.3 for p in todos[::5]) / len(todos[::5])
        if lejos > .03 or fuera > .03:
            print(f'  OJO {id_}: {lejos:.0%} del trazado sin carretera y {fuera:.0%} de las carreteras fuera del trazado')
        print(id_, [(t['via'] or '¿?', round(sum(gr.km(a, b) for a, b in zip(t['puntos'], t['puntos'][1:])), 1)) for t in res])
    dst = AQUI.parent / 'api/carreteras-rutas.json'
    dst.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(dst, dst.stat().st_size)


main()
