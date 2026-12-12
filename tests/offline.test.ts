import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SAVED_HEADER, savedAt } from '../src/lib/api.ts';
import { atClock, offlineStatus } from '../src/lib/offline.ts';
import { ZONES, zoneApiPath } from '../src/lib/zones.ts';

const TZ = 'Europe/Madrid';
const at = (iso: string) => new Date(iso).getTime();

test('sin conexión: de cuándo es la previsión guardada', () => {
  const now = at('2026-12-10T10:00:00+01:00'); // jueves
  assert.equal(offlineStatus(at('2026-12-10T07:45:00+01:00'), now, TZ), 'Sin conexión · previsión de las 07:45');
  assert.equal(offlineStatus(at('2026-12-10T01:05:00+01:00'), now, TZ), 'Sin conexión · previsión de la 01:05');
  assert.equal(offlineStatus(at('2026-12-09T21:30:00+01:00'), now, TZ), 'Sin conexión · previsión de ayer a las 21:30');
  assert.equal(offlineStatus(at('2026-12-08T21:30:00+01:00'), now, TZ), 'Sin conexión · previsión del martes a las 21:30');
  // El día cuenta en Madrid, no en UTC: las 00:30 del jueves en Madrid son las 23:30 del miércoles en UTC
  assert.equal(offlineStatus(at('2026-12-10T00:30:00+01:00'), now, TZ), 'Sin conexión · previsión de las 00:30');
});

test('«a la 01:00», «a las 13:00»', () => {
  assert.equal(atClock('01:00'), 'a la 01:00');
  assert.equal(atClock('13:00'), 'a las 13:00');
  assert.equal(atClock('00:15'), 'a las 00:15');
});

test('previsión guardada: la cabecera que pone el service worker', () => {
  assert.equal(savedAt(new Headers()), null, 'recién llegada del servidor');
  assert.equal(savedAt(new Headers({ [SAVED_HEADER]: '1765353600000' })), 1765353600000);
  assert.equal(savedAt(new Headers({ [SAVED_HEADER]: 'x' })), null);
  assert.equal(savedAt(new Headers({ [SAVED_HEADER]: '' })), null);
});

test('service worker: misma cabecera, misma ruta de la API y nada de probadores', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes(`const SAVED_HEADER = '${SAVED_HEADER}';`), 'sw.js y api.ts deben usar la misma cabecera');
  assert.ok(sw.includes(`const API = '/api/lluvia';`));
  // La previsión de cada zona también se guarda (cada una con su ruta)
  const apiRe = new RegExp(sw.match(/const API_RE = \/(.*)\/;/)![1]);
  for (const z of ZONES) assert.ok(apiRe.test(zoneApiPath(z)), `sw.js no guardaría la previsión de ${z.id}`);
  assert.ok(!apiRe.test('/api/beta/yo'));
  // Solo guarda la portada, la previsión y /_astro/: nada de /beta, /i/ ni /api/beta
  assert.ok(!/['"]\/(beta|i\/|api\/beta)/.test(sw), 'sw.js no debe tocar rutas de probadores');
});

test('service worker: los extras que guarda existen en public/', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const extras = JSON.parse(sw.match(/const EXTRAS = (\[[^\]]*\]);/)![1].replaceAll("'", '"')) as string[];
  assert.ok(extras.includes('/favicon.svg'), 'el logo de la cabecera');
  assert.ok(extras.includes('/favoritas.js') && extras.includes('/favoritas.css'), 'lo que la portada lee antes de pintar');
  // En public/ o generado por una página de src/pages (favoritas.css.ts)
  for (const path of extras) {
    const existe = existsSync(new URL(`../public${path}`, import.meta.url)) || existsSync(new URL(`../src/pages${path}.ts`, import.meta.url));
    assert.ok(existe, `falta public${path}`);
  }
});
