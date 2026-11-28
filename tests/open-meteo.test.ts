import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromOpenMeteo, openMeteoPath } from '../src/lib/sources/open-meteo.ts';

test('fromOpenMeteo: traduce la respuesta al formato propio', () => {
  const raw = {
    hourly: {
      time: ['2026-11-28T09:00', '2026-11-28T10:00'],
      precipitation: [0.4, null],
      precipitation_probability: [70, null],
    },
  };
  assert.deepEqual(fromOpenMeteo(raw, 'barcelona'), {
    zoneId: 'barcelona',
    hours: [
      { time: '2026-11-28T09:00', rainMm: 0.4, rainProb: 70 },
      { time: '2026-11-28T10:00', rainMm: 0, rainProb: null },
    ],
  });
});

test('fromOpenMeteo: rechaza respuestas incompletas', () => {
  assert.throws(() => fromOpenMeteo(null, 'barcelona'));
  assert.throws(() => fromOpenMeteo({ error: true, reason: 'x' }, 'barcelona'));
  assert.throws(() =>
    fromOpenMeteo({ hourly: { time: ['a', 'b'], precipitation: [0], precipitation_probability: [0, 0] } }, 'barcelona'),
  );
});

test('fromOpenMeteo: los datos de ejemplo son válidos', () => {
  const sample = JSON.parse(readFileSync(new URL('./fixtures/open-meteo-bcn.json', import.meta.url), 'utf8'));
  assert.ok(fromOpenMeteo(sample, 'barcelona').hours.length > 24);
});

test('openMeteoPath: consulta fija con lluvia, ayer y tres días', () => {
  const path = openMeteoPath({ id: 'x', name: 'X', lat: 41.39, lon: 2.17, timezone: 'Europe/Madrid' });
  const url = new URL(path, 'https://api.open-meteo.com');
  assert.equal(url.pathname, '/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '41.39');
  assert.equal(url.searchParams.get('hourly'), 'precipitation,precipitation_probability');
  assert.equal(url.searchParams.get('timezone'), 'Europe/Madrid');
  assert.equal(url.searchParams.get('past_days'), '1');
  assert.equal(url.searchParams.get('forecast_days'), '3');
});
