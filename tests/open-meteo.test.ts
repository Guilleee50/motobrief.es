import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromOpenMeteo, openMeteoPath } from '../src/lib/sources/open-meteo.ts';
import { zoneById } from '../src/lib/zones.ts';

/** Respuesta con los dos modelos, como la devuelve Open-Meteo */
function response(
  time: string[],
  hd: (number | null)[] | undefined,
  mm: (number | null)[],
  prob: (number | null)[],
  gust: (number | null)[] | null = time.map(() => 10), // null: la respuesta no trae rachas
  hdGust: (number | null)[] = time.map(() => null),
) {
  const hourly: Record<string, unknown> = {
    time,
    precipitation_best_match: mm,
    precipitation_probability_best_match: prob,
    precipitation_probability_meteofrance_arome_france_hd: time.map(() => null),
    wind_gusts_10m_meteofrance_arome_france_hd: hdGust,
  };
  if (gust) hourly.wind_gusts_10m_best_match = gust;
  if (hd) hourly.precipitation_meteofrance_arome_france_hd = hd;
  return { hourly };
}

test('fromOpenMeteo: mm de AROME HD, probabilidad del modelo por defecto (la lluvia de las 10:00 es de 9 a 10 h)', () => {
  const raw = response(['2026-11-28T09:00', '2026-11-28T10:00'], [0.4, 0], [0, 1.5], [70, null]);
  assert.deepEqual(fromOpenMeteo(raw, 'barcelona'), {
    zoneId: 'barcelona',
    hours: [
      { time: '2026-11-28T08:00', rainMm: 0.4, rainProb: 70, gustKmh: 10, tempC: null, cloudy: null },
      { time: '2026-11-28T09:00', rainMm: 0, rainProb: null, gustKmh: 10, tempC: null, cloudy: null },
    ],
  });
});

test('fromOpenMeteo: donde AROME HD no llega, mm del modelo por defecto', () => {
  const raw = response(['2026-11-29T22:00', '2026-11-29T23:00'], [0.3, null], [0, 2.1], [10, 80]);
  assert.deepEqual(
    fromOpenMeteo(raw, 'barcelona').hours.map((h) => h.rainMm),
    [0.3, 2.1],
  );
});

test('fromOpenMeteo: si falta AROME HD entero, todo con el modelo por defecto', () => {
  const raw = response(['2026-11-28T09:00'], undefined, [0.8], [50]);
  assert.equal(fromOpenMeteo(raw, 'barcelona').hours[0].rainMm, 0.8);
});

test('fromOpenMeteo: rachas de AROME HD; donde no llega, del modelo por defecto', () => {
  const raw = response(['2026-11-29T22:00', '2026-11-29T23:00'], [0, 0], [0, 0], [0, 0], [40, 47], [55.1, null]);
  assert.deepEqual(
    fromOpenMeteo(raw, 'barcelona').hours.map((h) => h.gustKmh),
    [55.1, 47],
  );
});

test('fromOpenMeteo: rachas de la hora anterior a la marca; sin rachas de ningún modelo, null', () => {
  const raw = response(['2026-11-28T15:00', '2026-11-28T16:00'], [0, 0], [0, 0], [0, 0], [52.8, null]);
  assert.deepEqual(
    fromOpenMeteo(raw, 'barcelona').hours.map((h) => [h.time, h.gustKmh]),
    [['2026-11-28T14:00', 52.8], ['2026-11-28T15:00', null]],
  );
  const noGusts = response(['2026-11-28T15:00'], [0], [0], [0], null);
  assert.equal(fromOpenMeteo(noGusts, 'barcelona').hours[0].gustKmh, null);
});

test('fromOpenMeteo: la primera hora de un día pasa al día anterior', () => {
  const raw = response(['2026-12-01T00:00'], [1.2], [0], [80]);
  assert.equal(fromOpenMeteo(raw, 'barcelona').hours[0].time, '2026-11-30T23:00');
});

test('fromOpenMeteo: rechaza respuestas incompletas', () => {
  assert.throws(() => fromOpenMeteo(null, 'barcelona'));
  assert.throws(() => fromOpenMeteo({ error: true, reason: 'x' }, 'barcelona'));
  // Sin el modelo por defecto (falta la probabilidad)
  assert.throws(() => fromOpenMeteo({ hourly: { time: ['a'], precipitation_meteofrance_arome_france_hd: [0] } }, 'barcelona'));
  assert.throws(() => fromOpenMeteo({ hourly: { time: ['a'], precipitation: [0] } }, 'sevilla'), 'un solo modelo, sin probabilidad');
  // Longitudes distintas
  assert.throws(() => fromOpenMeteo(response(['a', 'b'], [0, 0], [0], [0, 0]), 'barcelona'));
});

test('fromOpenMeteo: los datos de ejemplo son válidos', () => {
  const sample = JSON.parse(readFileSync(new URL('./fixtures/open-meteo-bcn.json', import.meta.url), 'utf8'));
  const hours = fromOpenMeteo(sample, 'barcelona').hours;
  assert.ok(hours.length > 24);
  // En la muestra, Open-Meteo marca 1,2 mm a las 18:00: llueve de 17 a 18 h
  assert.deepEqual(hours.find((h) => h.rainMm === 1.2), { time: '2026-11-28T17:00', rainMm: 1.2, rainProb: 80, gustKmh: 16, tempC: null, cloudy: null });
  // Y la racha de 68,4 km/h que marca a las 16:00 es de 15 a 16 h
  assert.equal(hours.find((h) => h.gustKmh === 68.4)?.time, '2026-11-29T15:00');
});

test('openMeteoPath: consulta fija con lluvia, dos modelos, ayer y tres días', () => {
  const path = openMeteoPath(zoneById('barcelona')!);
  const url = new URL(path, 'https://api.open-meteo.com');
  assert.equal(url.pathname, '/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '41.39');
  assert.equal(url.searchParams.get('hourly'), 'precipitation,precipitation_probability,wind_gusts_10m,temperature_2m,weather_code');
  assert.equal(url.searchParams.get('models'), 'best_match,meteofrance_arome_france_hd');
  assert.equal(url.searchParams.get('timezone'), 'Europe/Madrid');
  assert.equal(url.searchParams.get('past_days'), '1');
  assert.equal(url.searchParams.get('forecast_days'), '3');
});

test('openMeteoPath: donde no llega AROME HD, solo el modelo por defecto; en Canarias, su hora', () => {
  const q = (id: string) => new URL(openMeteoPath(zoneById(id)!), 'https://api.open-meteo.com').searchParams;
  assert.equal(q('sevilla').get('models'), 'best_match');
  assert.equal(q('sevilla').get('timezone'), 'Europe/Madrid');
  assert.equal(q('las-palmas-de-gran-canaria').get('timezone'), 'Atlantic/Canary');
  assert.equal(q('bilbao').get('models'), 'best_match,meteofrance_arome_france_hd');
});

test('fromOpenMeteo: con un solo modelo, los nombres van sin sufijo (Sevilla, Canarias)', () => {
  const hourly = {
    time: ['2026-12-24T09:00', '2026-12-24T10:00'],
    precipitation: [0, 1.5],
    precipitation_probability: [10, 95],
    wind_gusts_10m: [30, 47],
    temperature_2m: [9, 11],
    weather_code: [61, 61],
  };
  assert.deepEqual(fromOpenMeteo({ hourly }, 'sevilla').hours[1], { time: '2026-12-24T09:00', rainMm: 1.5, rainProb: 95, gustKmh: 47, tempC: 9, cloudy: true });
});

test('fromOpenMeteo: temperatura de AROME HD (si no, best_match), la más baja de las dos marcas de la hora', () => {
  const raw = response(['2026-12-10T06:00', '2026-12-10T07:00', '2026-12-10T08:00'], [0, 0, 0], [0, 0, 0], [0, 0, 0]) as {
    hourly: Record<string, unknown>;
  };
  raw.hourly.temperature_2m_meteofrance_arome_france_hd = [2.4, 1.6, null];
  raw.hourly.temperature_2m_best_match = [4, 3, 5.2];
  // De 5 a 6 h solo se sabe la de las 6:00; de 6 a 7 h, min(2,4; 1,6); de 7 a 8 h, min(1,6; 5,2 de best_match)
  assert.deepEqual(
    fromOpenMeteo(raw, 'barcelona').hours.map((h) => [h.time, h.tempC]),
    [['2026-12-10T05:00', 2.4], ['2026-12-10T06:00', 1.6], ['2026-12-10T07:00', 1.6]],
  );
});

test('fromOpenMeteo: nublado desde «parcialmente nublado» (código 2), con el cielo del principio de la hora', () => {
  const codigos = [0, 1, 2, 3, 45, 61, 95, null, 0];
  const time = codigos.map((_, i) => `2026-12-10T${String(i + 8).padStart(2, '0')}:00`);
  const ceros = time.map(() => 0);
  const raw = response(time, ceros, ceros, ceros) as { hourly: Record<string, unknown> };
  raw.hourly.weather_code_best_match = codigos;
  raw.hourly.weather_code_meteofrance_arome_france_hd = time.map(() => null);
  assert.deepEqual(
    fromOpenMeteo(raw, 'barcelona').hours.map((h) => [h.time.slice(11, 13), h.cloudy]),
    // De la primera (7 a 8 h) no se sabe cómo empieza
    [['07', null], ['08', false], ['09', false], ['10', true], ['11', true], ['12', true], ['13', true], ['14', true], ['15', null]],
  );
});

test('fromOpenMeteo: sin nubes (copia guardada de antes de la 0.22.0), todo lo demás igual', () => {
  const h = fromOpenMeteo(response(['2026-12-10T08:00'], [0.4], [0], [70]), 'barcelona').hours[0];
  assert.deepEqual([h.rainMm, h.rainProb, h.cloudy], [0.4, 70, null]);
});
