import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromOpenMeteo, openMeteoPath } from '../src/lib/sources/open-meteo.ts';

test('fromOpenMeteo: traduce la respuesta al formato propio (la lluvia de las 10:00 es de 9 a 10 h)', () => {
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
      { time: '2026-11-28T08:00', rainMm: 0.4, rainProb: 70 },
      { time: '2026-11-28T09:00', rainMm: 0, rainProb: null },
    ],
  });
});

test('fromOpenMeteo: la primera hora de un día pasa al día anterior', () => {
  const raw = { hourly: { time: ['2026-12-01T00:00'], precipitation: [1.2], precipitation_probability: [80] } };
  assert.equal(fromOpenMeteo(raw, 'barcelona').hours[0].time, '2026-11-30T23:00');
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
  const hours = fromOpenMeteo(sample, 'barcelona').hours;
  assert.ok(hours.length > 24);
  // En la muestra, Open-Meteo marca 1,2 mm a las 18:00: llueve de 17 a 18 h
  assert.deepEqual(hours.find((h) => h.rainMm === 1.2), { time: '2026-11-28T17:00', rainMm: 1.2, rainProb: 80 });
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
