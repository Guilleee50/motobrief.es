import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_PATH } from '../src/lib/api.ts';
import { OPEN_METEO_ORIGIN, openMeteoPath } from '../src/lib/sources/open-meteo.ts';
import { DEFAULT_ZONE } from '../src/lib/zones.ts';

const nginx = readFileSync(new URL('../deploy/nginx.conf', import.meta.url), 'utf8');

test('nginx: /api/lluvia hace la misma consulta a Open-Meteo que el código', () => {
  const host = new URL(OPEN_METEO_ORIGIN).host;
  assert.ok(nginx.includes(`location = ${API_PATH} {`), `falta "location = ${API_PATH}" en deploy/nginx.conf`);
  assert.ok(nginx.includes(`set $openmeteo ${host};`));
  assert.ok(
    nginx.includes(`proxy_pass https://$openmeteo${openMeteoPath(DEFAULT_ZONE)};`),
    'la consulta de deploy/nginx.conf no coincide con openMeteoPath(): actualízala',
  );
});

test('nginx: www.motobrief.es redirige al dominio principal', () => {
  assert.ok(/server_name www\.motobrief\.es;\s+server_tokens off;\s+return 301 https:\/\/motobrief\.es\$request_uri;/.test(nginx));
  assert.ok(nginx.includes('listen 8080 default_server;'), 'el server principal debe ser el default_server');
});

test('nginx: el manifest se sirve como application/manifest+json', () => {
  assert.ok(/location = \/manifest\.webmanifest \{\s+default_type application\/manifest\+json;/.test(nginx));
});

test('nginx: /beta solo con sesión de probador, y a la API solo le llegan sus rutas', () => {
  const beta = nginx.match(/location \/beta \{([^}]*)\}/);
  assert.ok(beta, 'falta "location /beta" (prefijo: cubre también /beta/ y /beta/index.html)');
  assert.ok(beta[1].includes('auth_request /_beta_auth;'));
  assert.ok(beta[1].includes('error_page 401 = @solo_invitados;'));
  assert.ok(beta[1].includes('error_page 500 502 503 504 =503 @no_disponible;'), 'API caída: página propia');
  // Lo que se sirve en lugar de /beta no se puede quedar en la caché del navegador como /beta
  for (const name of ['solo_invitados', 'no_disponible']) {
    const block = nginx.match(new RegExp(`location @${name} \\{([^}]*)\\}`));
    assert.ok(block?.[1].includes('add_header Cache-Control "no-store" always;'), `@${name} sin no-store`);
  }
  assert.ok(/location = \/_beta_auth \{\s+internal;/.test(nginx), '/_beta_auth tiene que ser internal');
  // Las únicas locations que llegan a la API
  const toApi = nginx
    .split(/\n\s*location /)
    .slice(1)
    .filter((block) => block.includes('proxy_pass http://$api'))
    .map((block) => block.slice(0, block.indexOf('{')).trim());
  assert.deepEqual(toApi, [
    '= /api/beta/aceptar',
    '= /api/beta/app',
    '= /api/beta/yo',
    '= /api/beta/avisos',
    '= /api/beta/avisos/quitar',
    '= /api/beta/avisos/prueba',
    '= /_beta_auth',
  ]);
  // El enlace de invitación es una página estática: abrirlo (o su vista previa) no llega a la API
  assert.ok(/location \^~ \/i\/ \{[^}]*try_files \/invitacion\/index\.html =404;/.test(nginx));
});

test('nginx: el service worker se sirve sin caché', () => {
  assert.ok(/location = \/sw\.js \{\s+add_header Cache-Control "no-cache";/.test(nginx));
});
