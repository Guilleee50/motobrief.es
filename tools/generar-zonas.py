#!/usr/bin/env python3
"""Las ciudades de toda España (0.43.0): escribe src/lib/zonas-espana.ts.

Uso (solo para rehacer la lista; el resultado va en el repo):
    python3 tools/generar-zonas.py [--datos DIR]
Después: node tools/generar-nginx.ts (la consulta de cada zona en deploy/nginx.conf).

- Qué ciudades: las capitales de provincia, Ceuta, Melilla y los municipios de más de 50.000 habitantes
  según el Padrón del INE (pobmun.zip, CC BY 4.0). Las 17 zonas de Barcelona y alrededores no salen aquí:
  están en src/lib/zones.ts, con las coordenadas y los `id` de siempre.
- Dónde: el punto del casco urbano según CartoCiudad (IGN, CC BY 4.0), con dos decimales. El Nomenclátor del
  IGN sería lo mismo, pero su descarga no admite programas.
- Modelo: si AROME HD (Météo-France) da datos ahí; se pregunta a Open-Meteo ciudad por ciudad.

Los `id` son direcciones publicadas (diademoto.com/<id>) y están guardados en los navegadores: si al
repetirlo cambia o falta alguno, el script avisa y no escribe nada.
"""
import argparse
import io
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DST = RAIZ / 'src/lib/zonas-espana.ts'
INE = 'https://www.ine.es/pob_xls/pobmun.zip'
CARTO = 'https://www.cartociudad.es/geocoder/api/geocoder'
METEO = 'https://api.open-meteo.com/v1/forecast'
AROME = 'meteofrance_arome_france_hd'
MINIMO = 50_000

# Provincia: nombre en castellano y código INE de su capital
PROVINCIAS = {
    '01': ('Álava', '059'), '02': ('Albacete', '003'), '03': ('Alicante', '014'), '04': ('Almería', '013'), '05': ('Ávila', '019'),
    '06': ('Badajoz', '015'), '07': ('Baleares', '040'), '08': ('Barcelona', '019'), '09': ('Burgos', '059'), '10': ('Cáceres', '037'),
    '11': ('Cádiz', '012'), '12': ('Castellón', '040'), '13': ('Ciudad Real', '034'), '14': ('Córdoba', '021'), '15': ('A Coruña', '030'),
    '16': ('Cuenca', '078'), '17': ('Girona', '079'), '18': ('Granada', '087'), '19': ('Guadalajara', '130'), '20': ('Gipuzkoa', '069'),
    '21': ('Huelva', '041'), '22': ('Huesca', '125'), '23': ('Jaén', '050'), '24': ('León', '089'), '25': ('Lleida', '120'),
    '26': ('La Rioja', '089'), '27': ('Lugo', '028'), '28': ('Madrid', '079'), '29': ('Málaga', '067'), '30': ('Murcia', '030'),
    '31': ('Navarra', '201'), '32': ('Ourense', '054'), '33': ('Asturias', '044'), '34': ('Palencia', '120'), '35': ('Las Palmas', '016'),
    '36': ('Pontevedra', '038'), '37': ('Salamanca', '274'), '38': ('Santa Cruz de Tenerife', '038'), '39': ('Cantabria', '075'),
    '40': ('Segovia', '194'), '41': ('Sevilla', '091'), '42': ('Soria', '173'), '43': ('Tarragona', '148'), '44': ('Teruel', '216'),
    '45': ('Toledo', '168'), '46': ('Valencia', '250'), '47': ('Valladolid', '186'), '48': ('Bizkaia', '020'), '49': ('Zamora', '275'),
    '50': ('Zaragoza', '297'), '51': ('Ceuta', '001'), '52': ('Melilla', '001'),
}
CANARIAS = ('35', '38')

# Nombre que se enseña (en castellano) y otros por los que se busca. El resto, el del INE
NOMBRES = {
    '01059': ('Vitoria', 'Vitoria-Gasteiz'), '03009': ('Alcoy', 'Alcoi'), '03014': ('Alicante', 'Alacant'), '03065': ('Elche', 'Elx'),
    '03122': ('San Vicente del Raspeig', 'Sant Vicent del Raspeig'), '07040': ('Palma', 'Palma de Mallorca'),
    '12040': ('Castellón', 'Castellón de la Plana, Castelló de la Plana'), '20069': ('San Sebastián', 'Donostia'),
    '31201': ('Pamplona', 'Iruña'), '46220': ('Sagunto', 'Sagunt'), '46250': ('Valencia', 'València'),
    '15030': ('A Coruña', 'La Coruña'), '32054': ('Ourense', 'Orense'), '17079': ('Girona', 'Gerona'), '25120': ('Lleida', 'Lérida'),
    '35019': ('San Bartolomé de Tirajana', 'Maspalomas, Playa del Inglés'), '35022': ('Santa Lucía de Tirajana', 'Vecindario'),
    '07026': ('Ibiza', 'Eivissa'), '12135': ('Vila-real', 'Villarreal'), '46244': ('Torrent', 'Torrente'),
    '38023': ('San Cristóbal de La Laguna', 'La Laguna'),
    '38006': ('Arona', 'Los Cristianos'), '38017': ('Granadilla de Abona', 'San Isidro, El Médano'),
}
# Municipios con casi toda su gente lejos del casco, que está en la montaña: el núcleo grande
NUCLEOS = {'35019': 'Maspalomas', '35022': 'Vecindario', '38006': 'Los Cristianos', '38017': 'San Isidro, Granadilla de Abona'}

quita_tildes = lambda s: unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode()
slug = lambda n: re.sub(r'[^a-z]+', '-', quita_tildes(n.lower())).strip('-')


def pide(url: str, archivo: Path, binario=False):
    if not archivo.exists():
        req = urllib.request.Request(url, headers={'User-Agent': 'diademoto.com'})
        with urllib.request.urlopen(req, timeout=60) as r:
            archivo.write_bytes(r.read())
    datos = archivo.read_bytes()
    if binario:
        return datos
    t = datos.decode()
    return json.loads(t[t.index('(') + 1:t.rindex(')')] if t.startswith('callback') else t)


def padron(d: Path):
    """(año, [(código, nombre, habitantes)]) del último año de pobmun.zip"""
    z = zipfile.ZipFile(io.BytesIO(pide(INE, d / 'pobmun.zip', True)))
    ultimo = max((n for n in z.namelist() if re.search(r'pobmun[0-8]\d\.xlsx$', n)), key=lambda n: n[-7:-5])
    x = zipfile.ZipFile(io.BytesIO(z.read(ultimo)))
    n = {'a': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    t = '{%s}' % n['a']
    textos = [''.join(e.text or '' for e in s.iter(t + 't')) for s in ET.fromstring(x.read('xl/sharedStrings.xml'))]
    res = []
    for fila in ET.fromstring(x.read('xl/worksheets/sheet1.xml')).iter(t + 'row'):
        v = []
        for c in fila:
            e = c.find('a:v', n)
            s = e.text if e is not None else ''
            v.append(textos[int(s)] if c.get('t') == 's' and s else s)
        if len(v) > 4 and re.fullmatch(r'\d{1,2}', v[0] or '') and re.fullmatch(r'\d{1,3}', v[2] or ''):
            res.append((v[0].zfill(2) + v[2].zfill(3), v[3].strip(), int(float(v[4]))))
    return 2000 + int(ultimo[-7:-5]), res


def al_derecho(n: str) -> str:
    """«Ejido, El» -> «El Ejido»"""
    a, _, b = n.partition(', ')
    return (b + a if b.endswith("'") else f'{b} {a}') if b else a


def donde(cod: str, nombre: str, d: Path):
    q = NUCLEOS.get(cod, nombre)
    url = f'{CARTO}/candidates?' + urllib.parse.urlencode({'q': q, 'limit': 25, 'no_process': 'callejero,portal,carretera,Codpost,expendeduria,toponimo'})
    c = [x for x in pide(url, d / f'c-{cod}.json') if x['muniCode'] == cod]
    c = [x for x in c if x['type'] == 'poblacion'] or [x for x in c if x['type'] == 'Municipio']
    if not c:
        sys.exit(f'{cod} {nombre}: CartoCiudad no lo encuentra')
    f = pide(f'{CARTO}/find?' + urllib.parse.urlencode({'q': c[0]['address'], 'type': c[0]['type'], 'id': c[0]['id']}), d / f'f-{cod}.json')
    return round(f['lat'], 2), round(f['lng'], 2)


def con_arome(zonas):
    """Si AROME HD da lluvia, rachas y temperatura en cada punto (de 40 en 40, una sola consulta)"""
    res = []
    for i in range(0, len(zonas), 40):
        c = zonas[i:i + 40]
        o = urllib.parse.urlencode({'latitude': ','.join(str(z['lat']) for z in c), 'longitude': ','.join(str(z['lon']) for z in c),
                                    'hourly': 'precipitation,wind_gusts_10m,temperature_2m', 'models': f'best_match,{AROME}', 'forecast_days': 2})
        with urllib.request.urlopen(f'{METEO}?{o}', timeout=60) as r:
            for x in json.loads(r.read()):
                h = x['hourly']
                res.append(all(sum(v is not None for v in h.get(f'{k}_{AROME}', [])) >= 24 for k in ('precipitation', 'wind_gusts_10m', 'temperature_2m')))
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--datos', default='/tmp/diademoto-zonas', type=Path)
    d = ap.parse_args().datos
    d.mkdir(parents=True, exist_ok=True)
    area = set(re.findall(r"ine: '(\d{5})'", (RAIZ / 'src/lib/zones.ts').read_text()))
    if len(area) != 17:
        sys.exit(f'{len(area)} zonas con código INE en zones.ts, no 17')
    anyo, municipios = padron(d)
    print('Zonas de zones.ts:', {c: p for c, _, p in municipios if c in area})
    zonas = []
    for cod, nombre, hab in municipios:
        if cod in area or not (hab > MINIMO or PROVINCIAS[cod[:2]][1] == cod[2:]):
            continue
        n, alias = NOMBRES.get(cod, (al_derecho(nombre), ''))
        zonas.append({'ine': cod, 'id': slug(n), 'name': n, 'alias': alias, 'hab': hab})
    with ThreadPoolExecutor(4) as t:
        for z, (lat, lon) in zip(zonas, t.map(lambda z: donde(z['ine'], z['name'], d), zonas)):
            z['lat'], z['lon'] = lat, lon
    for z, a in zip(zonas, con_arome(zonas)):
        z['arome'] = a
    antes = set(re.findall(r"^  \['([a-z-]+)'", DST.read_text(), re.M)) if DST.exists() else set()
    if faltan := antes - {z['id'] for z in zonas}:
        sys.exit(f'Ya no salen {sorted(faltan)}: sus direcciones están publicadas. Decide qué hacer con ellas')
    s = lambda t: "'" + t.replace("'", "\\'") + "'"
    lineas = [f"  [{s(z['id'])}, {s(z['name'])}, '{z['ine'][:2]}', {z['lat']}, {z['lon']}, {z['hab']}, {int(z['arome'])}{', ' + s(z['alias']) if z['alias'] else ''}]," for z in sorted(zonas, key=lambda z: z['id'])]
    provs = '\n'.join(f"  '{k}': {s(v[0])}," for k, v in PROVINCIAS.items())
    DST.write_text(f'''// Generado por tools/generar-zonas.py: no editar a mano.
// Población: INE, Padrón municipal a 1 de enero de {anyo}. Coordenadas: CartoCiudad, CC BY 4.0 ign.es.

/** Provincia por su código del INE */
export const PROVINCIAS: Record<string, string> = {{
{provs}
}};

/** id, nombre, provincia, lat, lon, habitantes, si llega AROME HD y otros nombres por los que se busca */
export type FilaZona = readonly [string, string, string, number, number, number, 0 | 1, string?];

export const ZONAS_ESPANA: readonly FilaZona[] = [
''' + '\n'.join(lineas) + '\n];\n')
    print(len(zonas), 'ciudades,', sum(not z['arome'] for z in zonas), 'sin AROME HD,', DST.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
