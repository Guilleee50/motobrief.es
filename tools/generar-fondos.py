#!/usr/bin/env python3
"""Dibuja los fondos de los mapas de Ruta del finde: src/assets/rutas/<ruta>-claro.webp y -oscuro.webp (0.49.0).

Los de las 7 rutas de Cataluña y «general» se dibujaron aparte (0.32.0); este hace los demás con el mismo estilo.
Todo está donde toca: pueblos, ríos y carreteras de OpenStreetMap (ODbL), relieve de Terrain Tiles y bosques y campos
de ESA WorldCover 2021 (CC BY 4.0; en OpenStreetMap faltan casi todos en muchas zonas). El tamaño y el número de
árboles, casas y campos, a ojo. La nieve, solo por altura (NIEVE). Sin rutas ni nombres: los ponen
components/rutas/MapaRuta.astro y MapaGeneral.astro con el mismo marco (lib/mapa.ts).

Necesita osmium-tool, python3-numpy, python3-scipy, python3-pil, python3-rasterio y ca-certificates:
    python3 tools/generar-fondos.py --pbf DIR --datos DIR mapa [mapa...]
En --pbf, espana.osm.pbf y canarias.osm.pbf (preparar-mapa.sh del homelab). Mapa: una ruta o general-<zona>.
"""
import argparse
import json
import math
import random
import subprocess
import urllib.request
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFilter
from rasterio.windows import from_bounds
from scipy import ndimage as nd

RAIZ = Path(__file__).resolve().parent.parent
# RUTA y GENERALES de lib/mapa.ts (ancho, alto y márgenes), y píxeles por unidad: la imagen sale a 3; se dibuja al
# doble y se reduce. Los de cada mapa los pone tamano()
RUTA = (360, 340, (32, 42, 30, 42))
GENERALES = {
    'general-norte': (360, 170, (30, 40, 30, 40), ['picos', 'ribeira', 'urbasa', 'aragon']),
    'general-centro': (360, 200, (30, 44, 30, 44), ['guadarrama', 'gredos', 'albarracin']),
    'general-sur': (360, 250, (30, 40, 30, 44), ['grazalema', 'cazorla', 'alicante']),
}
SALIDA, K = 3, 6
# Metros a partir de los que se pinta nieve
NIEVE = {'picos': 1850, 'aragon': 2150, 'guadarrama': 2000, 'gredos': 2050, 'teide': 3100, 'general-norte': 2000, 'general-centro': 2050, 'general-sur': 2700}
# En los generales, solo los ríos grandes
RIOS = {'Río Ebro', 'Ebro', 'Río Duero', 'Rio Douro', 'Río Miño', 'Río Sil', 'Río Tajo', 'Río Guadiana', 'Río Guadalquivir', 'Río Júcar', 'Riu Xúquer', 'Río Segura', 'Río Genil'}


def tamano(ancho, alto, margen):
    global ANCHO, ALTO, MARGEN, W, H
    ANCHO, ALTO, MARGEN, W, H = ancho, alto, margen, ancho * K, alto * K


tamano(*RUTA)
# Finas: hay muchas y, más anchas, tapan el paisaje y la ruta
ANCHOS = {'motorway': 9, 'trunk': 8, 'primary': 6.5, 'secondary': 4.5, 'tertiary': 3}
LUZ = (255, 226, 150, 255)
SEPARA = 230  # píxeles del lienzo entre dos pueblos


def marco(ps):
    """marco() de lib/mapa.ts, en píxeles del lienzo: (lat, lon) -> (x, y), sus límites y los metros por píxel"""
    la, lo = [p[0] for p in ps], [p[1] for p in ps]
    n, s, e, o = max(la), min(la), max(lo), min(lo)
    f = math.cos(math.radians((n + s) / 2))
    ar, de, ab, iz = MARGEN
    w, h = ANCHO - iz - de, ALTO - ar - ab
    k = min(w / ((e - o) * f), h / (n - s))
    dx, dy = iz + (w - (e - o) * f * k) / 2, ar + (h - (n - s) * k) / 2
    lim = (o - dx / (f * k), n - (ALTO - dy) / k, o + (ANCHO - dx) / (f * k), n + dy / k)  # oeste, sur, este, norte
    return (lambda lat, lon: ((dx + (lon - o) * f * k) * K, (dy + (n - lat) * k) * K)), lim, 111195 / k / K


def relieve(lim, D):
    """Metros de altura, a media resolución"""
    o, s, e, n = lim
    w, h = W // 2, H // 2
    z = min(12, math.ceil(math.log2(w * 360 / (e - o) / 256)))
    N = 256 * 2 ** z
    xs = (o + (np.arange(w) + 0.5) / w * (e - o) + 180) / 360 * N
    sen = np.sin(np.radians(n - (np.arange(h) + 0.5) / h * (n - s)))
    ys = (0.5 - np.log((1 + sen) / (1 - sen)) / (4 * math.pi)) * N
    x0, x1, y0, y1 = int(xs[0]) // 256, int(xs[-1] + 1) // 256, int(ys[0]) // 256, int(ys[-1] + 1) // 256
    A = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            f = D / f't_{z}_{x}_{y}.png'
            if not f.exists():
                with urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', timeout=30) as r:
                    f.write_bytes(r.read())
            t = np.asarray(Image.open(f).convert('RGB')).astype(float)
            A[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    yy, xx = np.meshgrid(ys - y0 * 256 - 0.5, xs - x0 * 256 - 0.5, indexing='ij')
    return nd.map_coordinates(A, [yy, xx], order=1, mode='nearest')


def cubiertas(lim, D, id_):
    """Parte de cada píxel, de 0 a 1, con bosque, matorral, campo y roca (ESA WorldCover, en hojas de 3 por 3 grados)"""
    o, s, e, n = lim
    f = D / f'{id_}-suelo.npy'
    q = 3
    w, h = W // 2 * q, H // 2 * q
    if not f.exists():
        A = np.zeros((h, w), np.uint8)
        for la in range(math.floor(s / 3) * 3, math.ceil(n / 3) * 3, 3):
            for lo in range(math.floor(o / 3) * 3, math.ceil(e / 3) * 3, 3):
                hoja = f"{'N' if la >= 0 else 'S'}{abs(la):02d}{'E' if lo >= 0 else 'W'}{abs(lo):03d}"
                a, b, c, d = max(o, lo), max(s, la), min(e, lo + 3), min(n, la + 3)
                x0, x1, y0, y1 = (round(v) for v in ((a - o) / (e - o) * w, (c - o) / (e - o) * w, (n - d) / (n - s) * h, (n - b) / (n - s) * h))
                if x1 <= x0 or y1 <= y0:
                    continue
                url = f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{hoja}_Map.tif'
                try:
                    with rasterio.open(url) as t:
                        A[y0:y1, x0:x1] = t.read(1, window=from_bounds(a, b, c, d, t.transform), out_shape=(y1 - y0, x1 - x0))
                except rasterio.errors.RasterioIOError as err:  # las que son todo mar no existen
                    print('  sin hoja', hoja, str(err)[:80])
        np.save(f, A)
    A = np.load(f)
    return {k: (A == v).reshape(H // 2, q, W // 2, q).mean((1, 3)) for k, v in (('bosque', 10), ('matorral', 20), ('campo', 40), ('roca', 60))}


def osm(lim, pbf, D, id_):
    """Lo que se dibuja, de OpenStreetMap: (propiedades, tipo de geometría, coordenadas)"""
    general = id_.startswith('general')
    f = D / ('generales.geojsonseq' if general else f'{id_}.geojsonseq')
    o, s, e, n = lim
    pbf = pbf / ('canarias.osm.pbf' if n < 30 else 'espana.osm.pbf')
    if general and not f.exists():
        c = lambda *x: subprocess.run(['osmium', *x], check=True, stdout=subprocess.DEVNULL)
        c('tags-filter', '--no-progress', '-O', '-o', str(D / 'generales.osm.pbf'), str(pbf), 'w/highway=motorway,trunk', 'nwr/water=reservoir,lake', 'w/waterway=river', 'w/natural=coastline', 'n/place=city,town')
        c('export', '--no-progress', '-O', '-f', 'geojsonseq', '-x', 'print_record_separator=false', '-o', str(f) + '.tmp', str(D / 'generales.osm.pbf'))
        Path(str(f) + '.tmp').rename(f)
    if not f.exists():
        a, b = str(D / f'{id_}-a.osm.pbf'), str(D / f'{id_}-b.osm.pbf')
        c = lambda *x: subprocess.run(['osmium', *x], check=True, stdout=subprocess.DEVNULL)
        c('extract', '--no-progress', '-O', '-s', 'smart', '-b', f'{o - .02},{s - .02},{e + .02},{n + .02}', '-o', a, str(pbf))
        vias = ','.join(x for t in ANCHOS for x in (t, t + '_link'))
        c('tags-filter', '--no-progress', '-O', '-o', b, a, f'w/highway={vias}', 'nwr/natural=water,bare_rock,scree',
          'nwr/landuse=residential,reservoir', 'w/waterway=river', 'w/natural=coastline', 'n/place=city,town,village,hamlet')
        c('export', '--no-progress', '-O', '-f', 'geojsonseq', '-x', 'print_record_separator=false', '-o', str(f) + '.tmp', b)
        Path(str(f) + '.tmp').rename(f)
    for l in f.open():
        x = json.loads(l)
        c = x['geometry']['coordinates']
        if general:
            p = x['properties']
            q = c
            while isinstance(q[0], list):
                q = q[0]
            if not (o - 1 < q[0] < e + 1 and s - 1 < q[1] < n + 1) or p.get('waterway') == 'river' and p.get('name') not in RIOS:
                continue
            if p.get('water') in ('reservoir', 'lake'):
                p['natural'] = 'water'
            if p.get('place') and int(''.join(ch for ch in p.get('population', '') if ch.isdigit()) or 0) < 70000:
                continue
        yield x['properties'], x['geometry']['type'], c


def ruido(rng, escala):
    """Manchas suaves, de 0 a 1"""
    w, h = W // 2, H // 2
    a = rng.random((h // escala + 3, w // escala + 3))
    z = nd.zoom(a, ((h + 2 * escala) / (h // escala + 3), (w + 2 * escala) / (w // escala + 3)), order=3)[:h, :w]
    return np.clip((z - z.min()) / (z.max() - z.min()), 0, 1)


def suave(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---- Dibujos pequeños: se pintan a 4 veces su tamaño y se reducen ----

def sprite(w, h, pinta):
    im = Image.new('RGBA', (w * 4, h * 4))
    pinta(ImageDraw.Draw(im), w * 4, h * 4)
    return im.resize((w, h), Image.LANCZOS)


def abeto(h, claro, osc):
    def pinta(d, w, h):
        c = w / 2
        d.rectangle([c - 8, h * .86, c + 8, h], fill=(92, 66, 48, 255))
        for i, (a, b, an) in enumerate(((.42, .92, 1), (.2, .66, .78), (0, .42, .54))):
            y0, y1, m, f = a * h, b * h, an * c * .97, 1 + i * .07
            for lado, tono in ((-1, claro), (1, osc)):
                borde = [(c + lado * m * (3 - k) / 3, y1 - (12 if k % 2 else 0)) for k in range(4)]
                d.polygon([(c, y0), *borde], fill=tuple(min(255, int(v * f)) for v in tono) + (255,))
    return sprite(int(h * .62), h, pinta)


def redondo(h, claro, osc):
    def pinta(d, w, h):
        d.rectangle([w * .45, h * .7, w * .55, h], fill=(104, 78, 54, 255))
        bolas = [(.3, .5, .25), (.7, .5, .25), (.5, .58, .25), (.38, .3, .24), (.62, .3, .24), (.5, .42, .28)]
        for x, y, r in bolas:
            d.ellipse([w * (x - r), h * (y - r), w * (x + r), h * (y + r)], fill=osc + (255,))
        for x, y, r in bolas:
            d.ellipse([w * (x - r * .8), h * (y - r * .85), w * (x + r * .62), h * (y + r * .62)], fill=claro + (255,))
    return sprite(int(h * 1.05), h, pinta)


def casa(rnd, w, noche):
    pared, teja = rnd.choice([(250, 244, 230), (244, 234, 216), (255, 251, 242)]), rnd.choice([(214, 84, 56), (200, 72, 52), (224, 104, 66)])

    def pinta(d, w, h):
        d.rectangle([w * .1, h * .42, w * .9, h * .98], fill=pared + (255,))
        d.rectangle([w * .1, h * .42, w * .9, h * .52], fill=tuple(int(v * .82) for v in pared) + (255,))
        d.polygon([(0, h * .46), (w * .16, h * .06), (w * .84, h * .06), (w, h * .46)], fill=teja + (255,))
        d.rectangle([w * .43, h * .64, w * .57, h * .98], fill=(118, 78, 58, 255))
        for x in (.2, .68):
            d.rectangle([w * x, h * .62, w * (x + .13), h * .8], fill=LUZ if noche else (110, 124, 146, 255))
    return sprite(w, int(w * .82), pinta)


def iglesia(w, noche):
    def pinta(d, w, h):
        d.rectangle([w * .4, h * .58, w * .98, h * .99], fill=(248, 240, 224, 255))
        d.polygon([(w * .36, h * .61), (w * .46, h * .4), (w * .92, h * .4), (w, h * .61)], fill=(206, 80, 56, 255))
        d.rectangle([w * .08, h * .24, w * .42, h * .99], fill=(255, 249, 238, 255))
        d.rectangle([w * .33, h * .24, w * .42, h * .99], fill=(224, 210, 190, 255))
        d.polygon([(w * .03, h * .26), (w * .25, 0), (w * .47, h * .26)], fill=(214, 84, 56, 255))
        for a in ((.18, .36, .32, .5), (.55, .7, .65, .84), (.76, .7, .86, .84)):
            d.rectangle([w * a[0], h * a[1], w * a[2], h * a[3]], fill=LUZ if noche else (110, 124, 146, 255))
    return sprite(w, int(w * 1.35), pinta)


def bloque(rnd, w, noche):
    pared, filas = rnd.choice([(246, 240, 230), (238, 214, 190), (222, 228, 238), (240, 226, 206)]), rnd.choice([3, 4])

    def pinta(d, w, h):
        d.rectangle([w * .06, h * .05, w * .94, h * .99], fill=pared + (255,))
        d.rectangle([w * .02, h * .01, w * .98, h * .1], fill=tuple(int(v * .9) for v in pared) + (255,))
        for i in range(filas):
            for x in (.18, .43, .68):
                y = .2 + i * .74 / filas
                d.rectangle([w * x, h * y, w * (x + .14), h * (y + .36 / filas)], fill=LUZ if noche and rnd.random() < .6 else (120, 132, 152, 255))
    return sprite(w, int(w * (1.15 if filas == 3 else 1.5)), pinta)


# ---- El dibujo ----

def capa():
    im = Image.new('L', (W, H))
    return im, ImageDraw.Draw(im)


def grandes(mascara, minimo):
    """Solo las manchas de más de `minimo` píxeles"""
    et, n = nd.label(mascara)
    if not n:
        return mascara
    return np.isin(et, 1 + np.flatnonzero(np.bincount(et.ravel())[1:] > minimo))


def dibuja(id_, trazados, pbf, D):
    nieve, general = NIEVE.get(id_), id_.startswith('general')
    xy, lim, mpp = marco([p for t in trazados for p in t])
    rng, rnd = np.random.default_rng(7), random.Random(7)
    alt = relieve(lim, D)
    w2, h2 = W // 2, H // 2

    zonas = {k: capa() for k in ('roca', 'agua', 'casas')}
    clases = {('natural', 'water'): 'agua', ('landuse', 'reservoir'): 'agua', ('natural', 'bare_rock'): 'roca', ('natural', 'scree'): 'roca', ('landuse', 'residential'): 'casas'}
    vias, rios, lugares, costa = [], [], [], False
    for p, tipo, c in osm(lim, pbf, D, id_):
        if tipo == 'Point':
            if p.get('place') in ('city', 'town', 'village', 'hamlet'):
                hab = int(''.join(ch for ch in p.get('population', '') if ch.isdigit()) or 0)
                lugares.append((p['place'], hab, *xy(c[1], c[0])))
        elif tipo == 'LineString':
            q = [xy(b, a) for a, b in c]
            hw = p.get('highway', '').replace('_link', '')
            if hw in ANCHOS:
                vias.append((ANCHOS[hw] * (.5 if general else 1) * (.6 if p['highway'].endswith('_link') else 1), q))
            elif p.get('waterway') == 'river' and p.get('tunnel') != 'yes':
                rios.append((p.get('name', ''), q))
            costa = costa or p.get('natural') == 'coastline'
        else:
            k = clases.get(('natural', p.get('natural'))) or clases.get(('landuse', p.get('landuse')))
            for pol in (c if tipo == 'MultiPolygon' else [c]) if k else []:
                fuera, *islas = [[xy(b, a) for a, b in an] for an in pol]
                if not islas:
                    zonas[k][1].polygon(fuera, fill=255)
                else:  # con islas dentro, aparte: no borran lo ya pintado
                    im, d = capa()
                    d.polygon(fuera, fill=255)
                    for an in islas:
                        d.polygon(an, fill=0)
                    zonas[k][0].paste(255, (0, 0), im)
    M = {k: np.asarray(v[0].resize((w2, h2), Image.BOX)).astype(float) / 255 for k, v in zonas.items()}
    for k, v in cubiertas(lim, D, id_).items():
        M[k] = np.maximum(nd.gaussian_filter(v, 1.5), M.get(k, 0))
    # Las calles de las ciudades son una maraña a esta escala: fuera las pequeñas
    res = np.asarray(zonas['casas'][0]) > 127
    dentro_ = lambda q: np.mean([0 <= x < W and 0 <= y < H and res[int(y), int(x)] for x, y in q]) > .6
    vias = [(an, q) for an, q in vias if an > ANCHOS['tertiary'] or not dentro_(q)]

    # Los arroyos cortos, fuera: cuenta lo que mide cada río (por nombre) dentro del mapa
    largo = {}
    for nombre, q in rios:
        largo[nombre] = largo.get(nombre, 0) + sum(math.dist(a, b) for a, b in zip(q, q[1:]) if 0 <= a[0] <= W and 0 <= a[1] <= H)
    rios = [q for nombre, q in rios if largo[nombre] > 420]

    # Agua: embalses que se vean (los charcos, no), ríos y, si hay costa, el mar
    agua = Image.fromarray((grandes(np.asarray(zonas['agua'][0]) > 127, 700) * 255).astype(np.uint8))
    agua = agua.filter(ImageFilter.GaussianBlur(5)).point(lambda v: 255 if v > 108 else 0)
    d = ImageDraw.Draw(agua)
    for q in rios:
        d.line(q, fill=255, width=11, joint='curve')
    if costa:
        mar = np.asarray(Image.fromarray(((nd.gaussian_filter(alt, 2) <= 0.6) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)) > 127
        agua = Image.fromarray(np.maximum(np.asarray(agua), grandes(mar, 60000) * 255).astype(np.uint8))
    agua = agua.filter(ImageFilter.GaussianBlur(3)).point(lambda v: min(255, max(0, (v - 85) * 3)))

    # Suelo: verdes por manchas, roca arriba y luz desde arriba a la izquierda
    h = nd.gaussian_filter(alt, 2.2)
    gy, gx = np.gradient(h, mpp * 2)
    pend = np.hypot(gx, gy)
    ex = 0.5 / max(0.12, np.percentile(pend, 88))  # se exagera lo que haga falta para que se lea igual en todas
    sol = np.clip((gx * ex * .8 + gy * ex * .8 + 1) / np.sqrt(1 + (gx * ex) ** 2 + (gy * ex) ** 2), 0.25, 1.5)
    hueco = np.clip((h - nd.gaussian_filter(h, 38)) / (h.std() + 1), -1.3, 1.3)
    m1, m2, m3 = ruido(rng, 90), ruido(rng, 28), ruido(rng, 7)
    mezcla = np.clip(.62 * m1 + .38 * m2 - .22 * M['bosque'] + .12, 0, 1)[..., None]
    suelo = np.array([112, 154, 74.]) * (1 - mezcla) + np.array([176, 206, 108.]) * mezcla
    seco = suave(m2 * .5 + m1 * .5 + M['campo'] * .25, .5, .95)[..., None] * .35
    suelo = suelo * (1 - seco) + np.array([204, 200, 118.]) * seco
    p5, p99 = np.percentile(h, (5, 99.5))
    al = (h - p5) / (p99 - p5 + 1)
    roca = np.clip(nd.gaussian_filter(M['roca'], 5) * 1.3 + suave(al + (m2 - .5) * .3 + pend * .25, .82, 1.08), 0, 1) * (1 - .55 * nd.gaussian_filter(M['bosque'], 4))
    roca = np.clip(roca * (.6 + .8 * m3), 0, .95)[..., None]
    suelo = suelo * (1 - roca) + (np.array([128, 112, 104.]) * (1 - m2[..., None]) + np.array([176, 158, 136.]) * m2[..., None]) * roca
    suelo = suelo * ((.5 + .5 * sol) * (1 + .1 * hueco))[..., None]
    if nieve:
        blanco = suave(h + (m2 - .5) * 260 + (m3 - .5) * 90 - pend * 120, nieve, nieve + 60)[..., None]
        suelo = suelo * (1 - blanco) + np.array([244, 248, 253.]) * np.clip(.62 + .4 * sol, .7, 1.03)[..., None] * blanco
    campos = Image.fromarray(np.clip(suelo, 0, 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)

    # Por dónde van las carreteras, la ruta (más ancha) y el agua: ahí no se planta nada
    calz, d = capa()
    for an, q in vias:
        d.line(q, fill=255, width=int(an) + 8, joint='curve')
    for t in trazados:
        d.line([xy(*p) for p in t], fill=255, width=34, joint='curve')
    ocupado = np.maximum(np.asarray(calz), np.asarray(agua.filter(ImageFilter.MaxFilter(9)))) > 60
    suma = np.pad(np.cumsum(np.cumsum(ocupado, 0, dtype=np.int64), 1), ((1, 0), (1, 0)))

    def libre(x, y, w, h_):
        """¿Cabe un dibujo de w por h_ apoyado en (x, y)? Los del borde se cortan"""
        a, b, c, e = max(0, int(x - w / 2)), max(0, int(y - h_)), min(W, int(x + w / 2)), min(H, int(y + 3))
        return a < c and b < e and suma[e, c] - suma[b, c] - suma[e, a] + suma[b, a] == 0

    # Campos: parches con surcos, donde OpenStreetMap dice que hay cultivos
    puestos = []
    for _ in range(5000):
        x, y = rnd.uniform(0, W), rnd.uniform(0, H)
        if len(puestos) > 90 or M['campo'][int(y) // 2 % h2, int(x) // 2 % w2] < .7 or not libre(x, y + 40, 84, 80) or any(abs(x - a) < 98 and abs(y - b) < 86 for a, b in puestos):
            continue
        puestos.append((x, y))
        t = rnd.choice([(214, 170, 106), (206, 150, 98), (150, 186, 84), (172, 198, 96), (192, 196, 104), (122, 166, 76)])
        im = Image.new('RGB', (128, 128), t)
        dd = ImageDraw.Draw(im)
        for k in range(-128, 256, 13):
            dd.line([(k, 0), (k + 20, 128)], fill=tuple(int(v * .86) for v in t), width=5)
        im = im.rotate(rnd.choice([0, 90]), Image.BICUBIC)
        ms = Image.new('L', (128, 128))
        ImageDraw.Draw(ms).polygon([(64 + rnd.uniform(38, 48) * a, 64 + rnd.uniform(31, 41) * b) for a, b in ((-1, -1), (.2, -1.1), (1, -1), (1.05, .1), (1, 1), (-1, 1))], fill=215)
        ms = ms.rotate(rnd.uniform(-15, 15), Image.BICUBIC).filter(ImageFilter.GaussianBlur(4)).point(lambda v: min(215, max(0, (v - 70) * 3)))
        campos.paste(im, (int(x - 64), int(y - 64)), ms)

    # Pueblos primero; los árboles, donde quede sitio
    plantado, casas_ = [], []

    def cabe(x, y, sep):
        return all(abs(x - a) > sep * 1.15 or abs(y - b) > sep * .82 for a, b in casas_)
    # Los de más habitantes, y separados: si no, en los mapas grandes las casas tapan los bosques
    puestos_ = []
    for tipo, hab, x, y in sorted(lugares, key=lambda l: (l[0] == 'hamlet', -l[1])):
        if not (-20 < x < W + 20 and -20 < y < H + 40) or len(puestos_) >= 26 or any(math.hypot(x - a, y - b) < SEPARA for a, b in puestos_):
            continue
        puestos_.append((x, y))
        ciudad = tipo in ('city', 'town') or hab > 9000
        n = 22 if hab > 25000 else 12 if ciudad and hab > 4000 else 6 if tipo != 'hamlet' else 3
        radio = 170 if ciudad else 84 if tipo == 'village' else 44
        if general:
            n, radio = 12 if hab > 400000 else 7, 75
        hechas = 0
        for i in range(n * 60):
            r, a = radio * math.sqrt(rnd.random()) * (.45 + .75 * i / (n * 60)), rnd.uniform(0, 2 * math.pi)
            cx, cy = x + r * math.cos(a), y + r * math.sin(a) * .85
            clase = 'iglesia' if not hechas and tipo != 'hamlet' else 'bloque' if ciudad and rnd.random() < .45 else 'casa'
            # En las ciudades, mejor donde hay casas de verdad
            if ciudad and not general and i < n * 30 and not (0 <= cx < W and 0 <= cy < H and res[int(cy), int(cx)]):
                continue
            if libre(cx, cy, 34, 28 if clase == 'casa' else 40) and cabe(cx, cy, 36):
                casas_.append((cx, cy))
                plantado.append((cy, cx, clase))
                hechas += 1
                if hechas >= n:
                    break
    claros = ruido(rng, 34)
    paso = 25
    for j in range(H // paso + 3):
        for i in range(W // paso + 2):
            x, y = (i + rnd.uniform(-.42, .42)) * paso, (j + rnd.uniform(-.42, .42)) * paso
            a, b = min(h2 - 1, max(0, int(y) // 2)), min(w2 - 1, max(0, int(x) // 2))
            bos, mat = M['bosque'][a, b], M['matorral'][a, b]
            pr = .8 * bos * float(suave(claros[a, b], .2, .42)) + .1 * mat * (1 - bos) + .012
            if (nieve and h[a, b] > nieve - 60) or rnd.random() > pr:
                continue
            clase = 'redondo' if rnd.random() < (.2 if bos > .5 and al[a, b] > .25 else .5) else 'abeto'
            if libre(x, y, 34, 34 if clase == 'redondo' else 58) and cabe(x, y, 34):
                plantado.append((y, x, clase))
    plantado.sort()

    def compone(noche):
        r2 = random.Random(11)
        abetos = [((74, 158, 92), (34, 116, 88)), ((60, 142, 92), (24, 100, 86)), ((48, 124, 100), (20, 84, 88)), ((96, 170, 88), (48, 128, 82))]
        redondos = [((104, 164, 80), (62, 124, 66)), ((158, 182, 74), (112, 144, 54)), ((70, 148, 110), (34, 108, 90)), ((182, 188, 80), (138, 148, 56))]
        S = {'abeto': [abeto(r2.randint(50, 66), *t) for t in abetos for _ in range(4)], 'redondo': [redondo(r2.randint(32, 42), *t) for t in redondos for _ in range(3)],
             'casa': [casa(r2, r2.randint(32, 37), noche) for _ in range(9)], 'iglesia': [iglesia(38, noche)], 'bloque': [bloque(r2, r2.randint(28, 34), noche) for _ in range(14)]}
        im = campos.copy()
        sombra, ds = capa()
        elegidos = [(y, x, clase, r2.choice(S[clase])) for y, x, clase in plantado]
        for y, x, clase, s in elegidos:
            a, b = s.size
            if clase in ('abeto', 'redondo'):
                ds.ellipse([x - a * .3, y - a * .22, x + a * .95, y + a * .3], fill=120)
            else:
                ds.polygon([(x - a * .45, y - 2), (x + a * .45, y - b * .5), (x + a * .95, y - b * .1), (x + a * .7, y + 5), (x - a * .3, y + 5)], fill=130)
        im.paste((30, 52, 44), (0, 0), sombra.filter(ImageFilter.GaussianBlur(4)))
        luces = np.zeros((h2 // 2, w2 // 2))
        for y, x, clase, s in elegidos:
            im.paste(s, (int(x - s.width / 2), int(y - s.height)), s)
            if clase not in ('abeto', 'redondo') and 8 <= y < H and 0 <= x < W:
                luces[int(y - 8) // 4, int(x) // 4] += 1
        a = np.asarray(im).astype(float)
        if noche:
            g = a.mean(-1, keepdims=True)
            ventana = (a[..., :1] > 248) & (a[..., 2:] < 170) & (a[..., 1:2] > 205)
            hal = np.clip(np.asarray(Image.fromarray(nd.gaussian_filter(luces, 9).astype(np.float32)).resize((W, H), Image.BILINEAR))[..., None] / .0045, 0, 1.7)
            a = np.where(ventana, np.array([255, 226, 160.]), (a * .62 + g * .38) * np.array([.20, .28, .33]) + np.array([3, 7, 18]) + hal * np.array([44, 31, 14]) * (.35 + g / 255))
        # Agua, con la orilla algo más clara
        m = np.asarray(agua).astype(float)[..., None] / 255
        dentro = nd.gaussian_filter(m[..., 0], 7)[..., None]
        orilla, centro = ((32, 70, 146), (20, 48, 112)) if noche else ((126, 196, 236), (78, 158, 218))
        a = a * (1 - m) + (np.array(orilla) * (1 - dentro) + np.array(centro) * dentro) * m
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        som, ds = capa()
        cal, dc = capa()
        for an, q in sorted(vias, key=lambda v: v[0]):
            for dd, dy, w, v in ((ds, 2, an + 2, 120), (dc, 0, an, 255)):
                p2 = [(x + dy * .6, y + dy) for x, y in q]
                dd.line(p2, fill=v, width=round(w), joint='curve')
                for x, y in (p2[0], p2[-1]):
                    dd.ellipse([x - w / 2 + .5, y - w / 2 + .5, x + w / 2 - .5, y + w / 2 - .5], fill=v)
        im.paste((6, 10, 26) if noche else (74, 66, 48), (0, 0), som.filter(ImageFilter.GaussianBlur(2)))
        im.paste((118, 128, 172) if noche else (252, 246, 228), (0, 0), cal)
        return im.resize((ANCHO * SALIDA, ALTO * SALIDA), Image.LANCZOS)

    for nombre, noche in (('claro', False), ('oscuro', True)):
        dst = RAIZ / f'src/assets/rutas/{id_}-{nombre}.webp'
        im = compone(noche)
        for cal in range(82, 34, -6):  # que no pesen más que los otros
            im.save(dst, quality=cal, method=6)
            if dst.stat().st_size < (80_000 if noche else 145_000):
                break
        print(dst.name, dst.stat().st_size, 'bytes, calidad', cal)
    print(f'{id_}: altura {alt.min():.0f}-{alt.max():.0f} m, {len(plantado)} dibujos, {len(vias)} vías, {len(lugares)} pueblos')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pbf', required=True, type=Path)
    ap.add_argument('--datos', required=True, type=Path)
    ap.add_argument('mapas', nargs='+')
    arg = ap.parse_args()
    arg.datos.mkdir(parents=True, exist_ok=True)
    trazados = {r['id']: r['trazado'] for r in json.loads((RAIZ / 'src/data/rutas.json').read_text())['rutas']}
    for m in arg.mapas:
        if m in GENERALES:
            tamano(*GENERALES[m][:3])
            dibuja(m, [trazados[r] for r in GENERALES[m][3]], arg.pbf, arg.datos)
        else:
            tamano(*RUTA)
            dibuja(m, [trazados[m]], arg.pbf, arg.datos)


if __name__ == '__main__':
    main()
