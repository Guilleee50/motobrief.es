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
