/**
 * Fondos de los mapas de «Ruta del finde»: src/assets/rutas/<ruta>.webp y general.webp.
 *
 * Mapa base topográfico sin nombres del Institut Cartogràfic i Geològic de Catalunya (CC BY 4.0, se
 * cita en la página), una petición por mapa y con el mismo encuadre que el SVG de encima (lib/mapa.ts).
 * Se ejecuta a mano al cambiar una ruta (después de generar-rutas.py), desde la raíz del repo:
 *   docker run --rm -u 1000:1000 -e HOME=/tmp -v "$PWD":/app -w /app node:24-alpine node tools/generar-mapas.ts
 */
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { GENERAL, limites, marco, RUTA, type LatLon } from '../src/lib/mapa.ts';

const WMS = 'https://geoserveis.icgc.cat/servei/catalunya/mapa-base/wms';
/** Píxeles por unidad del SVG */
const ESCALA = 2.5;
const { rutas } = JSON.parse(readFileSync('src/data/rutas.json', 'utf8')) as { rutas: { id: string; trazado: LatLon[] }[] };

async function mapa(nombre: string, ps: LatLon[], t: typeof GENERAL | typeof RUTA) {
  const q = new URLSearchParams({
    service: 'WMS', request: 'GetMap', version: '1.1.1', layers: 'topografic-mut', styles: '', srs: 'EPSG:4326', format: 'image/png',
    bbox: limites(marco(ps, t.ancho, t.alto, t.margen)).map((x) => x.toFixed(6)).join(','),
    width: String(t.ancho * ESCALA), height: String(t.alto * ESCALA),
  });
  const res = await fetch(`${WMS}?${q}`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/png')) throw new Error(`${nombre}: ${res.status}`);
  const { size } = await sharp(await res.arrayBuffer()).webp({ quality: 62, effort: 6 }).toFile(`src/assets/rutas/${nombre}.webp`);
  console.log(nombre, Math.round(size / 1024), 'KB');
}

await mapa('general', rutas.flatMap((r) => r.trazado), GENERAL);
for (const r of rutas) await mapa(r.id, r.trazado, RUTA);
