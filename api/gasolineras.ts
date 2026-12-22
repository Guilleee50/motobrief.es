/**
 * Precios de las gasolineras (contenedor motobrief-gasolineras, desde la 0.33.0).
 *
 * Cada 30 min descarga del Ministerio los precios de las cuatro provincias catalanas (1,6 MB), los
 * resume (src/lib/gasolineras.ts, unos 150 KB) y los tiene en memoria para nginx en /gasolineras
 * (puerto 8081, solo en la red interna). No guarda nada, no recibe nada del visitante y no usa la
 * base de datos. Lo único que sale a Internet: ORIGEN.
 *
 * Si el Ministerio falla o manda algo raro, se siguen dando los precios de antes, con su hora.
 */
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { resumir, type Fila, type Respuesta } from '../src/lib/gasolineras.ts';

/** La dirección de antes (sedeaplicaciones.minetur.gob.es) da 503 (2026-12-22) */
export const ORIGEN = 'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/';
export const PROVINCIAS = ['08', '17', '25', '43'];
/** Hay unas 1.400 en Cataluña: con muchas menos, la descarga ha venido a medias */
export const MINIMO = 900;
const CADA_MS = 30 * 60_000;
const REINTENTO_MS = 5 * 60_000;
/** Sin precios nuevos durante este tiempo, el contenedor sale como enfermo (y avisa) */
const VIEJO_MS = 3 * 60 * 60_000;

export async function descargar(pedir: typeof fetch = fetch, ahora = Date.now()): Promise<Respuesta> {
  const partes = await Promise.all(
    PROVINCIAS.map(async (p): Promise<Fila[]> => {
      const res = await pedir(ORIGEN + p, {
        headers: { Accept: 'application/json', 'User-Agent': 'diademoto.com' },
        redirect: 'error',
        signal: AbortSignal.timeout(40_000),
      });
      if (!res.ok) throw new Error(`Provincia ${p}: ${res.status}`);
      return resumir(await res.json());
    }),
  );
  const estaciones = partes.flat();
  if (estaciones.length < MINIMO) throw new Error(`Solo han llegado ${estaciones.length} gasolineras`);
  return { actualizado: ahora, estaciones };
}

if (import.meta.main) {
  let cuerpo: { json: Buffer; gzip: Buffer } | null = null;
  let ultima = Date.now(); // al arrancar, el mismo margen
  let espera: NodeJS.Timeout;
  const vuelta = async () => {
    let bien = false;
    try {
      const r = await descargar();
      const json = Buffer.from(JSON.stringify(r));
      cuerpo = { json, gzip: gzipSync(json) };
      ultima = r.actualizado;
      bien = true;
      console.log(`${r.estaciones.length} gasolineras, ${Math.round(cuerpo.gzip.length / 1024)} KB comprimidas`);
    } catch (err) {
      console.error('Descarga fallida:', (err as Error).message);
    }
    espera = setTimeout(vuelta, bien ? CADA_MS : REINTENTO_MS);
  };
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/gasolineras') {
      if (!cuerpo) {
        res.writeHead(503);
        return res.end();
      }
      const zip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(zip ? cuerpo.gzip : cuerpo.json);
    }
    if (req.method === 'GET' && req.url === '/salud') {
      res.writeHead(Date.now() - ultima < VIEJO_MS ? 200 : 503);
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(Number(process.env.PORT ?? 8081));
  vuelta();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      clearTimeout(espera);
      server.close();
      process.exit(0);
    });
  }
}
