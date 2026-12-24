#!/usr/bin/env python3
"""Escribe api/estaciones-aemet.ts: qué estación de AEMET mide cada ciudad, hora a hora (api/acierto.ts).

Uso: python3 tools/generar-estaciones-aemet.py --clave ARCHIVO [--datos DIR]

Con las reglas de tools/comparar-espana.py: la más cercana a 10 km o menos; para rachas y temperatura,
además, a no más de 150 m de altitud de la ciudad. Vale la que haya dado el dato en 10 o más de las 12
últimas horas (AEMET no da más por horas): si un día faltan varias, repetirlo otro día. No todas las
que dan resumen diario dan datos horarios, ni al revés. La altitud de cada ciudad es la de Open-Meteo.
"""
import argparse
import importlib.util
import json
import urllib.parse
from collections import defaultdict
from pathlib import Path

spec = importlib.util.spec_from_file_location('espana', Path(__file__).with_name('comparar-espana.py'))
espana = importlib.util.module_from_spec(spec)
spec.loader.exec_module(espana)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--clave')
    p.add_argument('--datos', default='/tmp/motobrief-espana')
    a = p.parse_args()
    datos = Path(a.datos)
    datos.mkdir(parents=True, exist_ok=True)
    clave = Path(a.clave).read_text().strip() if a.clave else None
    obs = espana.aemet('/api/observacion/convencional/todas', datos / 'obs.json', clave)
    est, n = {}, defaultdict(lambda: defaultdict(int))
    for r in obs:
        est[r['idema']] = r
        for k in ('prec', 'vmax', 'tamin'):
            n[r['idema']][k] += r.get(k) is not None
    zs = [z for z in espana.ciudades() if z['id'] not in ('barcelona', *espana.METEOCAT)]
    archivo = datos / 'altitudes.json'
    if not archivo.exists():
        alt = []
        for i in range(0, len(zs), 100):
            q = urllib.parse.urlencode({'latitude': ','.join(str(z['lat']) for z in zs[i:i + 100]), 'longitude': ','.join(str(z['lon']) for z in zs[i:i + 100])})
            alt += json.loads(espana.leer(f'https://api.open-meteo.com/v1/elevation?{q}'))['elevation']
        archivo.write_text(json.dumps({z['id']: x for z, x in zip(zs, alt)}))
    alt = json.loads(archivo.read_text())
    lineas, sin = [], []
    for z in zs:
        cerca = sorted((espana.km(z['lat'], z['lon'], e['lat'], e['lon']), i) for i, e in est.items())

        def elige(campo, desnivel):
            for d, i in cerca:
                if d > espana.MAX_KM:
                    break
                if n[i][campo] >= 10 and not (desnivel and abs(est[i]['alt'] - alt[z['id']]) > espana.MAX_DESNIVEL):
                    return i
            return None
        ids = [elige('prec', False), elige('vmax', True), elige('tamin', True)]
        if ids[0]:
            nombre = ' '.join(est[ids[0]]['ubi'].split())
            lineas.append(f"  {json.dumps(z['id'])[1:-1].join(chr(39) * 2)}: [{', '.join(repr(i) if i else 'null' for i in ids)}], // {nombre}")
        else:
            sin.append(z['name'])
    (espana.RAIZ / 'api/estaciones-aemet.ts').write_text(
        '// Generado por tools/generar-estaciones-aemet.py: no editar a mano.\n\n'
        '/** Estaciones de AEMET de cada ciudad, por su indicativo: [lluvia, rachas, temperatura]. null: ninguna cerca lo mide */\n'
        'export const ESTACIONES_AEMET: Record<string, readonly [string, string | null, string | null]> = {\n' + '\n'.join(lineas) + '\n};\n')
    print(len(lineas), 'ciudades. Sin estación con datos horarios:', ', '.join(sin))


if __name__ == '__main__':
    main()
