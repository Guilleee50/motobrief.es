import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SW = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGEN = 'https://diademoto.com';
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Instala public/sw.js con una red y una caché de mentira; devuelve las rutas que quedan guardadas */
async function instalar(red: Record<string, { cuerpo: string; ms: number }>, antes: string[] = []): Promise<string[]> {
  const guardado = new Map<string, Response>(antes.map((r) => [r, new Response('viejo')]));
  const ruta = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, ORIGEN).pathname;
  const cache = {
    match: async (r: string) => guardado.get(ruta(r))?.clone(),
    put: async (r: string, res: Response) => void guardado.set(ruta(r), res.clone()),
    delete: async (r: { url: string }) => guardado.delete(ruta(r)),
    keys: async () => [...guardado.keys()].map((p) => ({ url: ORIGEN + p })),
  };
  const oyentes: Record<string, (e: unknown) => void> = {};
  runInNewContext(SW, {
    self: { location: { origin: ORIGEN }, addEventListener: (t: string, f: (e: unknown) => void) => (oyentes[t] = f), skipWaiting: () => {} },
    caches: { open: async () => cache, match: cache.match },
    fetch: async (r: string) => {
      const f = red[ruta(r)];
      await pausa(f?.ms ?? 0);
      return f ? new Response(f.cuerpo) : new Response('', { status: 404 });
    },
    Response, Headers, URL, Map, Set, Promise, Date, setTimeout, console,
  });
  let fin: Promise<unknown> = Promise.resolve();
  oyentes.install({ waitUntil: (p: Promise<unknown>) => (fin = p) });
  await fin;
  return [...guardado.keys()].sort();
}

test('service worker: guardar una página no borra los archivos de otra que está a medias', async () => {
  // La portada tarda en los extras (favicon): mientras, /lluvia termina y hace limpieza
  for (const [portada, lluvia] of [[0, 30], [30, 0], [0, 0]]) {
    const rutas = await instalar({
      '/': { cuerpo: '<script src="/_astro/portada.a.js"></script><link href="/_astro/comun.c.css">', ms: portada },
      '/lluvia': { cuerpo: '<script src="/_astro/lluvia.b.js"></script><link href="/_astro/comun.c.css">', ms: lluvia },
      '/_astro/portada.a.js': { cuerpo: 'const u="/_astro/sol.d.webp"', ms: 5 },
      '/_astro/lluvia.b.js': { cuerpo: '', ms: 15 },
      '/_astro/comun.c.css': { cuerpo: '', ms: 1 },
      '/_astro/sol.d.webp': { cuerpo: 'x', ms: 5 },
      '/favicon.svg': { cuerpo: '<svg/>', ms: 20 },
    });
    assert.deepEqual(
      rutas,
      ['/', '/_astro/comun.c.css', '/_astro/lluvia.b.js', '/_astro/portada.a.js', '/_astro/sol.d.webp', '/favicon.svg', '/lluvia'],
      `portada a los ${portada} ms y /lluvia a los ${lluvia} ms`,
    );
  }
});

test('service worker: al actualizar, borra lo de la versión anterior y conserva las previsiones', async () => {
  const rutas = await instalar(
    {
      '/': { cuerpo: '<script src="/_astro/portada.a.js"></script>', ms: 0 },
      '/lluvia': { cuerpo: '<script src="/_astro/lluvia.b.js"></script>', ms: 5 },
      '/_astro/portada.a.js': { cuerpo: '', ms: 1 },
      '/_astro/lluvia.b.js': { cuerpo: '', ms: 1 },
    },
    ['/favoritas.js', '/favoritas.css', '/_astro/portada.vieja.js', '/favicon.svg', '/api/lluvia', '/api/lluvia/sabadell', '/api/gasolineras/41', '/caminos/41.json'],
  );
  assert.deepEqual(rutas, ['/', '/_astro/lluvia.b.js', '/_astro/portada.a.js', '/api/gasolineras/41', '/api/lluvia', '/api/lluvia/sabadell', '/caminos/41.json', '/favicon.svg', '/lluvia']);
});

test('service worker: los mapas de Ruta del finde no se bajan al instalar; los ya vistos se conservan y los viejos se borran', async () => {
  const rutas = await instalar(
    {
      '/ruta-del-finde': { cuerpo: '<source srcset="/_astro/montseny-oscuro.a-1.webp"><img src="/_astro/montseny-claro.b_2.webp"><img src="/_astro/sol.d.webp">', ms: 0 },
      '/_astro/montseny-oscuro.a-1.webp': { cuerpo: 'x', ms: 1 },
      '/_astro/montseny-claro.b_2.webp': { cuerpo: 'x', ms: 1 },
      '/_astro/sol.d.webp': { cuerpo: 'x', ms: 1 },
    },
    ['/_astro/montseny-claro.b_2.webp', '/_astro/garraf-claro.viejo.webp'],
  );
  assert.deepEqual(rutas, ['/_astro/montseny-claro.b_2.webp', '/_astro/sol.d.webp', '/ruta-del-finde']);
});
