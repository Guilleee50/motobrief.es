#!/usr/bin/env python3
"""Trazado y perfil de altura de las rutas de «Ruta del finde»: escribe src/data/rutas.json.

Uso (solo al añadir o cambiar una ruta; el resultado va en el repo):
    python3 tools/generar-rutas.py [--datos DIR] [--rehacer id,id]
    python3 tools/generar-rutas.py --urls   (lo que se pide a OSRM por cada ruta)

Las que ya están en rutas.json no se tocan (sus mapas dependen del trazado), salvo con --rehacer.

- Trazado: carreteras de OpenStreetMap por los puntos de paso de RUTAS (servidor de pruebas de OSRM, o el nuestro: motobrief-carretera
  no tiene Internet, así que se le pide aparte, desde su red, y se deja en DIR/r_<ruta>.json).
- Altura: EU-DEM, 25 m (Open Topo Data; no Open-Meteo, para no gastar el cupo de la web): el punto más alto y el más bajo del trazado
  son los dos sitios cuya previsión se pide (deploy/nginx.conf, /api/rutas).
En la página se cita OpenStreetMap (ODbL). Después, dibujar los fondos: tools/generar-fondos.py.
"""
import argparse, json, math, time, urllib.parse, urllib.request
from pathlib import Path

# (nombre, lat, lon, se escribe en el mapa)
RUTAS = {
    'montseny': ('Montseny', [('Sant Celoni', 41.6905, 2.4915, 1), ('Santa Fe', 41.7739, 2.4627, 1), ('Viladrau', 41.8474, 2.3893, 1), ('Seva', 41.8379, 2.2803, 1), ('Collformic', 41.8003, 2.3431, 1), ('Montseny', 41.7603, 2.3949, 0), ('Sant Celoni', 41.6905, 2.4915, 0)]),
    'garraf': ('Garraf', [('Castelldefels', 41.2800, 1.9767, 1), ('Garraf', 41.2540, 1.9010, 0), ('Sitges', 41.2390, 1.8130, 1), ('Sant Pere de Ribes', 41.2590, 1.7690, 1), ('Canyelles', 41.2860, 1.7220, 1), ('Avinyonet', 41.3600, 1.7790, 1), ('Olesa de Bonesvalls', 41.3550, 1.8500, 1), ('Begues', 41.3330, 1.9220, 1), ('Gavà', 41.3060, 2.0010, 1)]),
    'collserola': ('Collserola', [('Horta', 41.4320, 2.1520, 1), ('Arrabassada', 41.4301, 2.1142, 1), ('Sant Cugat', 41.4680, 2.0850, 1), ('Vallvidrera', 41.4150, 2.1040, 1), ('Tibidabo', 41.4215, 2.1190, 1)]),
    'montserrat': ('Montserrat', [('Collbató', 41.5700, 1.8270, 1), ('Monistrol', 41.6110, 1.8440, 1), ('Monestir', 41.5950, 1.8330, 1), ('Can Maçana', 41.6110, 1.7660, 1), ('El Bruc', 41.5810, 1.7800, 1), ('Collbató', 41.5700, 1.8270, 0)]),
    'bergueda': ('Berguedà', [('Berga', 42.1010, 1.8450, 1), ('Vallcebre', 42.2040, 1.8180, 1), ('Guardiola', 42.2320, 1.8790, 1), ('La Pobla de Lillet', 42.2440, 1.9750, 1), ("Castellar de n'Hug", 42.2830, 2.0170, 1), ('La Creueta', 42.3010, 1.9890, 1)]),
    'montsec': ('Montsec', [('Balaguer', 41.7900, 0.8060, 1), ('Àger', 42.0000, 0.7640, 1), ('Tremp', 42.1660, 0.8950, 1), ('Isona', 42.1180, 1.0450, 1), ('Coll de Comiols', 42.0550, 1.0900, 1), ('Artesa de Segre', 41.8950, 1.0470, 1)]),
    'prades': ('Prades', [("L'Espluga", 41.3960, 1.1020, 1), ('Prades', 41.3110, 0.9890, 1), ('Cornudella', 41.2650, 0.9060, 1), ('Siurana', 41.2580, 0.9330, 1)]),
    'picos': ('Picos de Europa', [('Cangas de Onís', 43.351, -5.129, 1), ('Puerto del Pontón', 43.099, -5.015, 1), ('Riaño', 42.976, -5.004, 1), ('San Glorio', 43.067, -4.764, 1), ('Potes', 43.153, -4.623, 1)]),
    'ribeira': ('Ribeira Sacra', [('Monforte', 42.522, -7.514, 1), ('Castro Caldelas', 42.375, -7.416, 1), ('Parada de Sil', 42.383, -7.569, 1), ('Luintra', 42.41, -7.73, 1), ('Ourense', 42.336, -7.864, 1)]),
    'urbasa': ('Urbasa', [('Estella', 42.671, -2.032, 1), ('Lizarraga', 42.8622, -2.0071, 1), ('Etxarri-Aranatz', 42.908, -2.066, 1), ('Olazti', 42.878, -2.201, 1), ('Urbasa', 42.8349, -2.1737, 1), ('Zudaire', 42.766, -2.15, 1), ('Estella', 42.671, -2.032, 0)]),
    'aragon': ('Pirineo aragonés', [('Aínsa', 42.418, 0.14, 1), ('Broto', 42.602, -0.123, 1), ('Cotefablo', 42.617, -0.215, 1), ('Biescas', 42.628, -0.323, 1), ('Portalet', 42.8, -0.417, 1)]),
    'guadarrama': ('Sierra de Guadarrama', [('Manzanares', 40.727, -3.862, 1), ('Navacerrada', 40.785, -4.004, 1), ('Cotos', 40.8233, -3.9605, 1), ('Rascafría', 40.904, -3.879, 1), ('La Morcuera', 40.829, -3.833, 1), ('Miraflores', 40.811, -3.768, 1), ('Manzanares', 40.727, -3.862, 0)]),
    'gredos': ('Gredos', [('Arenas de San Pedro', 40.209, -5.088, 1), ('Puerto del Pico', 40.321, -5.012, 1), ('Hoyos del Espino', 40.356, -5.175, 1), ('El Barco de Ávila', 40.357, -5.523, 1), ('Jerte', 40.222, -5.751, 1)]),
    'albarracin': ('Albarracín', [('Teruel', 40.344, -1.107, 1), ('Albarracín', 40.408, -1.443, 1), ('Noguera', 40.459, -1.597, 1), ('Orihuela', 40.548, -1.65, 1), ('Bronchales', 40.508, -1.588, 1), ('Albarracín', 40.408, -1.443, 0)]),
    'grazalema': ('Ronda y Grazalema', [('Ronda', 36.7423, -5.1671, 1), ('Grazalema', 36.7585, -5.3665, 1), ('Las Palomas', 36.7925, -5.3785, 1), ('Zahara', 36.8405, -5.3905, 1), ('Ronda', 36.7423, -5.1671, 0)]),
    'cazorla': ('Cazorla', [('Cazorla', 37.911, -3.003, 1), ('Arroyo Frío', 37.95, -2.92, 1), ('Torre del Vinagre', 38.0238, -2.8704, 1), ('El Tranco', 38.176, -2.793, 1), ('Hornos', 38.217, -2.72, 1)]),
    'alicante': ('Montaña de Alicante', [('Alcoi', 38.698, -0.474, 1), ('Confrides', 38.684, -0.268, 1), ('Guadalest', 38.677, -0.198, 1), ('Callosa', 38.652, -0.123, 1), ('Tàrbena', 38.695, -0.101, 1), ('Coll de Rates', 38.724, -0.079, 1), ('Parcent', 38.745, -0.065, 1), ('Pego', 38.843, -0.117, 1)]),
    'tramuntana': ('Serra de Tramuntana', [('Andratx', 39.575, 2.42, 1), ('Banyalbufar', 39.687, 2.514, 1), ('Valldemossa', 39.711, 2.623, 1), ('Deià', 39.748, 2.648, 1), ('Sóller', 39.766, 2.715, 1), ('Lluc', 39.823, 2.884, 1), ('Pollença', 39.877, 3.016, 1)]),
    'teide': ('Teide', [('La Orotava', 28.389, -16.523, 1), ('El Portillo', 28.306, -16.565, 1), ('Roques de García', 28.223, -16.629, 1), ('Boca Tauce', 28.212, -16.68, 1), ('Vilaflor', 28.159, -16.637, 1)]),
}
UA = {'User-Agent': 'generar-rutas'}


def pide(url, path, data=None):
    if path.exists():
        return json.loads(path.read_text())
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=40) as r:
                b = r.read()
            path.write_bytes(b)
            time.sleep(1)
            return json.loads(b)
        except Exception as e:
            print(' ', path.name, e)
            time.sleep(3)
    raise SystemExit(f'No se ha podido descargar {path.name}')


def km(a, b):
    f = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * f) * 111.195


def simplifica(p, tol):
    """Douglas-Peucker; tol en km"""
    if len(p) < 3:
        return p
    a, b = p[0], p[-1]
    f = math.cos(math.radians(a[0]))
    dx, dy = (b[1] - a[1]) * f, b[0] - a[0]
    L = math.hypot(dx, dy)

    def d(q):
        x, y = (q[1] - a[1]) * f, q[0] - a[0]
        return (abs(dx * y - dy * x) / L if L > 1e-9 else math.hypot(x, y)) * 111.195

    i = max(range(1, len(p) - 1), key=lambda j: d(p[j]))
    if d(p[i]) <= tol:
        return [a, b]
    return simplifica(p[: i + 1], tol)[:-1] + simplifica(p[i:], tol)


def main():
    import sys
    sys.setrecursionlimit(20000)
    ap = argparse.ArgumentParser()
    ap.add_argument('--datos', default='/tmp/diademoto-rutas', type=Path)
    ap.add_argument('--rehacer', default='')
    ap.add_argument('--urls', action='store_true')
    arg = ap.parse_args()
    camino = lambda ps: '/route/v1/driving/' + ';'.join(f'{lo},{la}' for _, la, lo, _ in ps) + '?overview=full&geometries=geojson&continue_straight=false'
    if arg.urls:
        for id_, (_, ps) in RUTAS.items():
            print(id_, camino(ps))
        return
    D = arg.datos
    dst = Path(__file__).parent.parent / 'src/data/rutas.json'
    antes = {r['id']: r for r in json.loads(dst.read_text())['rutas'] if r['id'] not in arg.rehacer.split(',')}
    D.mkdir(parents=True, exist_ok=True)
    out = []
    for id_, (nombre, ps) in RUTAS.items():
        if id_ in antes:
            out.append(antes[id_])
            continue
        j = pide('https://router.project-osrm.org' + camino(ps), D / f'r_{id_}.json')
        r = j['routes'][0]
        t = [(la, lo) for lo, la in r['geometry']['coordinates']]
        sitios = [(n, *reversed(w['location']), v) for (n, _, _, v), w in zip(ps, j['waypoints'])]
        for (n, la, lo, _), w in zip(ps, j['waypoints']):
            if w['distance'] > 700:
                print('  OJO', nombre, n, 'a', round(w['distance']), 'm de la carretera')
        # Perfil: 200 puntos repartidos por distancia
        ac = [0.0]
        for a, b in zip(t, t[1:]):
            ac.append(ac[-1] + km(a, b))
        N = 200
        mu, k = [], 0
        for i in range(N):
            s = ac[-1] * i / (N - 1)
            while k < len(ac) - 2 and ac[k + 1] < s:
                k += 1
            u = (s - ac[k]) / ((ac[k + 1] - ac[k]) or 1)
            mu.append((t[k][0] + u * (t[k + 1][0] - t[k][0]), t[k][1] + u * (t[k + 1][1] - t[k][1])))
        h = []
        for i in range(0, N, 100):
            q = mu[i:i + 100]
            loc = '|'.join(f'{a:.5f},{b:.5f}' for a, b in q)
            r = pide('https://api.opentopodata.org/v1/eudem25m', D / f'e_{id_}_{i}.json', urllib.parse.urlencode({'locations': loc}).encode())
            h += [x['elevation'] or 0 for x in r['results']]
        alto, bajo = max(range(N), key=h.__getitem__), min(range(N), key=h.__getitem__)
        punto = lambda i: {'lat': round(mu[i][0], 3), 'lon': round(mu[i][1], 3), 'alt': round(h[i])}
        s = simplifica(t, 0.012 if ac[-1] < 50 else 0.03)
        out.append({'id': id_, 'nombre': nombre, 'km': round(ac[-1]), 'alto': punto(alto), 'bajo': punto(bajo),
                    'sitios': [{'nombre': n, 'lat': round(a, 4), 'lon': round(b, 4)} for n, a, b, v in sitios if v],
                    'trazado': [[round(a, 4), round(b, 4)] for a, b in s],
                    'perfil': [round(x) for x in h[::4]]})
        print(f"{nombre}: {out[-1]['km']} km, {min(h):.0f}-{max(h):.0f} m, {len(t)} -> {len(s)} puntos, alto en {punto(alto)}")
    dst.write_text(json.dumps({'rutas': out}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(dst, dst.stat().st_size)


if __name__ == '__main__':
    main()
