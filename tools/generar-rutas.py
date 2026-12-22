#!/usr/bin/env python3
"""Trazado, perfil de altura y mapa de las rutas de «Ruta del finde»: escribe src/data/rutas.json.

Uso (solo al cambiar una ruta; el resultado va en el repo):
    python3 tools/generar-rutas.py [--datos DIR]

- Trazado: carreteras de OpenStreetMap por los puntos de paso de RUTAS (servidor de pruebas de OSRM).
- Altura: EU-DEM, 25 m (Open Topo Data; no Open-Meteo, para no gastar el cupo de la web): el punto más alto y el más bajo del trazado
  son los dos sitios cuya previsión se pide (deploy/nginx.conf, /api/rutas).
- Costa: Eurostat GISCO, 1:1 000 000 (© EuroGeographics).
En la página se citan OpenStreetMap (ODbL) y EuroGeographics.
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
    D = ap.parse_args().datos
    D.mkdir(parents=True, exist_ok=True)
    out = []
    for id_, (nombre, ps) in RUTAS.items():
        cs = ';'.join(f'{lo},{la}' for _, la, lo, _ in ps)
        j = pide(f'https://router.project-osrm.org/route/v1/driving/{cs}?overview=full&geometries=geojson&continue_straight=false', D / f'r_{id_}.json')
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
    e = pide('https://gisco-services.ec.europa.eu/distribution/v2/countries/distribution/ES-region-01m-4326-2024.geojson', D / 'es.json')
    g = e['features'][0]['geometry'] if 'features' in e else e['geometry']
    anillo = max((p[0] for p in g['coordinates']), key=len)
    # En este recuadro el contorno de España es solo costa (la frontera con Francia va más al norte)
    en = lambda p: 40.7 < p[1] < 42.1 and 0.6 < p[0] < 3.4
    anillo = anillo[:-1]
    i0 = next(i for i in range(len(anillo)) if en(anillo[i]) and not en(anillo[i - 1]))
    costa = []
    for lo, la in anillo[i0:] + anillo[:i0]:
        if not en((lo, la)):
            break
        costa.append((la, lo))
    if costa[0][1] > costa[-1][1]:
        costa.reverse()
    print('costa:', len(costa), costa[0], costa[-1], 'salto mayor', round(max(km(a, b) for a, b in zip(costa, costa[1:])), 1), 'km')
    costa = [simplifica(costa, 0.1)]
    dst = Path(__file__).parent.parent / 'src/data/rutas.json'
    dst.write_text(json.dumps({'rutas': out, 'costa': [[[round(a, 4), round(b, 4)] for a, b in x] for x in costa]}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(dst, dst.stat().st_size)


if __name__ == '__main__':
    main()
