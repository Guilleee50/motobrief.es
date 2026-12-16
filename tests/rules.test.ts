import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, coldSpells, degrees, nextHour, rainLevel, spells, THRESHOLDS, windLevel, windSpells } from '../src/lib/rules.ts';
import type { HourData } from '../src/lib/forecast.ts';

const h = (hour: number, rainMm = 0, rainProb: number | null = 0, gustKmh: number | null = 10): HourData => ({
  time: `2026-11-28T${String(hour).padStart(2, '0')}:00`,
  rainMm,
  rainProb,
  gustKmh,
});

test('rainLevel: seco, puede llover y lluvia según los umbrales', () => {
  assert.equal(rainLevel(h(9, 0, 0)), 'dry');
  assert.equal(rainLevel(h(9, 0, THRESHOLDS.maybeProb - 1)), 'dry');
  assert.equal(rainLevel(h(9, 0, THRESHOLDS.maybeProb)), 'maybe');
  assert.equal(rainLevel(h(9, 0, THRESHOLDS.rainProb)), 'rain');
  assert.equal(rainLevel(h(9, THRESHOLDS.rainMm, 0)), 'rain');
  assert.equal(rainLevel(h(9, 0.1, null)), 'dry');
});

test('rainLevel: umbrales medidos con Meteocat (tools/umbrales-probabilidad.py)', () => {
  // Sin mm previstos, 60-80 % solo llovió el 15-20 % de las horas: es "puede llover", no lluvia
  assert.equal(rainLevel(h(9, 0, 80)), 'maybe');
  assert.equal(rainLevel(h(9, 0, 90)), 'rain');
  // 30-40 %: llovió en el 15 % de las horas, no merece aviso
  assert.equal(rainLevel(h(9, 0, 35)), 'dry');
  assert.equal(rainLevel(h(9, 0, 40)), 'maybe');
  // Con mm previstos, llueve aunque la probabilidad sea baja
  assert.equal(rainLevel(h(9, 0.5, 20)), 'rain');
});

test('assess: suelo mojado durante las horas siguientes a la lluvia, y no más', () => {
  const hours = [h(6, 1), h(7), h(8), h(9), h(10)];
  const wet = assess(hours).map((s) => s.wetRoad);
  // 6 llueve (no es "mojado", es lluvia); 7-9 dentro de la ventana; 10 ya fuera
  assert.deepEqual(wet, [false, true, true, true, false]);
  assert.equal(THRESHOLDS.wetRoadHours, 3);
});

test('assess: la llovizna por debajo del umbral no marca el suelo mojado', () => {
  const wet = assess([h(6, 0.1), h(7)]).map((s) => s.wetRoad);
  assert.deepEqual(wet, [false, false]);
});

test('spells: agrupa horas seguidas del mismo nivel', () => {
  const result = spells(assess([h(17), h(18, 1), h(19, 2), h(20, 0, 40), h(21), h(22, 0.5)]));
  assert.deepEqual(result, [
    { level: 'rain', from: '2026-11-28T18:00', to: '2026-11-28T20:00' },
    { level: 'maybe', from: '2026-11-28T20:00', to: '2026-11-28T21:00' },
    { level: 'rain', from: '2026-11-28T22:00', to: '2026-11-28T23:00' },
  ]);
});

test('windLevel: sin aviso, rachas y rachas fuertes según los umbrales', () => {
  assert.equal(windLevel(h(9, 0, 0, THRESHOLDS.gustKmh - 1)), 'calm');
  assert.equal(windLevel(h(9, 0, 0, THRESHOLDS.gustKmh)), 'gusts');
  assert.equal(windLevel(h(9, 0, 0, THRESHOLDS.strongGustKmh)), 'strong');
  assert.equal(windLevel(h(9, 0, 0, null)), 'calm');
  assert.deepEqual([THRESHOLDS.gustKmh, THRESHOLDS.strongGustKmh], [50, 65]);
});

test('windSpells: tramos seguidos con la racha máxima; un tramo con rachas fuertes es fuerte', () => {
  const result = windSpells(assess([h(13, 0, 0, 30), h(14, 0, 0, 52), h(15, 0, 0, 68), h(16, 0, 0, 55), h(17, 0, 0, 20), h(19, 0, 0, 51)]));
  assert.deepEqual(result, [
    { level: 'strong', from: '2026-11-28T14:00', to: '2026-11-28T17:00', maxGust: 68 },
    { level: 'gusts', from: '2026-11-28T19:00', to: '2026-11-28T20:00', maxGust: 51 },
  ]);
});

test('assess: el viento no cambia el nivel de lluvia', () => {
  const [s] = assess([h(9, 0, 0, 70)]);
  assert.equal(s.level, 'dry');
  assert.equal(s.wind, 'strong');
});

test('nextHour: cambia de día y de mes', () => {
  assert.equal(nextHour('2026-11-30T23:00'), '2026-12-01T00:00');
});

test('frío: desde 3 °C o menos (tools/comparar-hielo.py), en tramos con la más baja', () => {
  assert.equal(THRESHOLDS.coldC, 3);
  const temps = [5, 3.4, 3, 0.6, -1.2, 2.9, 4, null];
  const statuses = assess(temps.map((t, i) => ({ ...h(i + 4), tempC: t })));
  assert.deepEqual(statuses.map((s) => s.cold), [false, false, true, true, true, true, false, false]);
  assert.deepEqual(coldSpells(statuses), [{ from: '2026-11-28T06:00', to: '2026-11-28T10:00', minTemp: -1.2 }]);
  // Sin temperatura (fuente antigua en caché), sin aviso
  assert.equal(assess([h(6)])[0].cold, false);
  assert.equal(assess([h(6)])[0].tempC, null);
  assert.deepEqual([degrees(-1.2), degrees(-0.3), degrees(2.6)], ['-1 °C', '0 °C', '3 °C']);
});

test('las nubes pasan tal cual y no cambian ningún aviso', () => {
  const [sin, con] = [false, true].map((cloudy) => assess([{ ...h(10), cloudy }])[0]);
  assert.deepEqual({ ...con, cloudy: false }, sin);
  assert.equal(con.cloudy, true);
  assert.equal(assess([h(10)])[0].cloudy, null);
});
