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
