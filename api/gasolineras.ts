/**
 * Precios de las gasolineras (contenedor motobrief-gasolineras, desde la 0.33.0; toda España, 0.46.0).
 *
 * Cada 30 min descarga del Ministerio los precios de toda España (12 MB, una petición), los resume por
 * provincias (src/lib/gasolineras.ts; la mayor, unos 80 KB) y los tiene en memoria para nginx en
 * /gasolineras/NN (NN: la provincia, con el código del INE; puerto 8081, solo en la red interna). No guarda
 * nada, no usa la base de datos y de quien visita solo sabe qué provincia pide. Lo único que sale a
 * Internet: ORIGEN. También atiende /carretera (carretera.ts), que recibe una posición y la olvida.
 *
 * /gasolineras a secas da Cataluña entera, como hasta la 0.45.0: para las páginas viejas que sigan abiertas o
 * guardadas en algún móvil.
 *
 * Si el Ministerio falla o manda algo raro, se siguen dando los precios de antes, con su hora. También si solo
 * falla una provincia.
 */
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { carretera } from './carretera.ts';
import { conVecinas, juntar, resumir, type Fila, type Respuesta } from '../src/lib/gasolineras.ts';

/** La dirección de antes (sedeaplicaciones.minetur.gob.es) da 503 (2026-12-22) */
export const ORIGEN = 'https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/';
export const CATALUNA = ['08', '17', '25', '43'];
/** Hay unas 11.000 en 52 provincias: con muchas menos, la descarga ha venido a medias */
export const MINIMO = 8000;
export const PROVINCIAS = 52;
/** Si una provincia pierde de golpe más de esta parte, no es que hayan cerrado: se quedan los precios de antes */
const CAIDA = 0.4;
const CADA_MS = 30 * 60_000;
const REINTENTO_MS = 5 * 60_000;
/** Sin precios nuevos durante este tiempo, el contenedor sale como enfermo (y avisa) */
const VIEJO_MS = 3 * 60 * 60_000;

export type PorProvincia = Map<string, Respuesta>;

export async function descargar(antes: PorProvincia = new Map(), pedir: typeof fetch = fetch, ahora = Date.now()): Promise<{ porProvincia: PorProvincia; viejas: string[] }> {
  const res = await pedir(ORIGEN, {
    headers: { Accept: 'application/json', 'User-Agent': 'diademoto.com' },
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const nuevas = resumir(await res.json());
  const total = [...nuevas.values()].reduce((n, f) => n + f.length, 0);
  if (total < MINIMO) throw new Error(`Solo han llegado ${total} gasolineras`);
  if (!antes.size && nuevas.size < PROVINCIAS) console.error(`Solo han llegado ${nuevas.size} provincias`);
  const porProvincia: PorProvincia = new Map();
  const viejas: string[] = [];
  for (const p of new Set([...antes.keys(), ...nuevas.keys()])) {
    const previa = antes.get(p);
    const filas: Fila[] = nuevas.get(p) ?? [];
    if (previa && filas.length < previa.estaciones.length * (1 - CAIDA)) {
      porProvincia.set(p, previa);
      viejas.push(p);
    } else porProvincia.set(p, { actualizado: ahora, estaciones: filas });
  }
  return { porProvincia, viejas };
}

/** Lo que se sirve: cada provincia (con las de al lado que tocan una de sus ciudades) y, en '', Cataluña */
export function respuestas(porProvincia: PorProvincia): Map<string, Respuesta> {
  const filas = new Map([...porProvincia].map(([p, r]) => [p, r.estaciones]));
  const res = new Map([...porProvincia].map(([p, r]): [string, Respuesta] => [p, { actualizado: r.actualizado, estaciones: conVecinas(filas, p) }]));
  const cat = CATALUNA.flatMap((p) => porProvincia.get(p) ?? []);
  if (cat.length) res.set('', juntar(cat));
  return res;
}

if (import.meta.main) {
  let porProvincia: PorProvincia = new Map();
  let cuerpos = new Map<string, { json: Buffer; gzip: Buffer }>();
  let ultima = Date.now(); // al arrancar, el mismo margen
  let espera: NodeJS.Timeout;
  const vuelta = async () => {
    let bien = false;
    try {
      const r = await descargar(porProvincia);
      porProvincia = r.porProvincia;
      cuerpos = new Map(
        [...respuestas(porProvincia)].map(([p, x]) => {
          const json = Buffer.from(JSON.stringify(x));
          return [p, { json, gzip: gzipSync(json) }];
        }),
      );
      ultima = Date.now();
      bien = true;
      const total = [...porProvincia.values()].reduce((n, x) => n + x.estaciones.length, 0);
      console.log(`${total} gasolineras en ${porProvincia.size} provincias`);
      if (r.viejas.length) console.error('Con los precios de antes, por venir a medias:', r.viejas.join(', '));
    } catch (err) {
      console.error('Descarga fallida:', (err as Error).message);
    }
    espera = setTimeout(vuelta, bien ? CADA_MS : REINTENTO_MS);
  };
  const server = createServer((req, res) => {
    const pide = req.method === 'GET' ? req.url?.match(/^\/gasolineras(?:\/(\d\d))?$/) : null;
    if (pide) {
      const cuerpo = cuerpos.get(pide[1] ?? '');
      if (!cuerpo) {
        res.writeHead(cuerpos.size ? 404 : 503); // no existe, o aún no hay precios
        return res.end();
      }
      const zip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(zip ? cuerpo.gzip : cuerpo.json);
    }
    if (req.method === 'POST' && req.url === '/carretera') {
      carretera(req, res).catch(() => res.destroy()); // se ha cortado a medias
      return;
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
