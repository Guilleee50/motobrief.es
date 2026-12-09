import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HourData } from '../src/lib/forecast.ts';
import { assess, segments } from '../src/lib/rules.ts';
import { verdict } from '../src/lib/verdict.ts';
import { selectView } from '../src/lib/view.ts';

/** Tres días secos desde el 28 de noviembre; `changes` cambia horas sueltas ("28T18") */
function verdictAt(now: string, changes: Record<string, Partial<HourData>> = {}) {
  const start = Date.parse('2026-11-28T00:00:00Z');
  const hours: HourData[] = Array.from({ length: 72 }, (_, i) => {
    const time = new Date(start + i * 3_600_000).toISOString().slice(0, 16);
    return { time, rainMm: 0, rainProb: 0, gustKmh: 10, ...changes[time.slice(8, 13)] };
  });
  return verdict(selectView(assess(hours), `2026-11-${now}:00`));
}
const rain = { rainMm: 1, rainProb: 80 };
const maybe = { rainProb: 40 };

test('seco: sin lluvia hoy ni mañana', () => {
  assert.equal(verdictAt('28T10').headline, 'Seco hoy y mañana');
});

test('seco: la lluvia de pasado mañana no cuenta', () => {
  assert.equal(verdictAt('28T10', { '30T09': rain }).headline, 'Seco hoy y mañana');
});

test('seco hasta que puede llover, y la lluvia de después', () => {
  const v = verdictAt('28T17', { '28T18': maybe, '28T19': rain, '28T20': rain });
  assert.equal(v.level, 'dry');
  assert.equal(v.headline, 'Seco hasta las 18 h');
  assert.equal(v.detail, 'Puede llover de 18 a 19 h, y lluvia de 19 a 21 h. Lleva el traje de agua.');
});

test('seco hasta mañana, y el artículo de la 1', () => {
  assert.equal(verdictAt('28T17', { '29T14': maybe }).headline, 'Seco hasta mañana a las 14 h');
  assert.equal(verdictAt('28T17', { '29T14': maybe }).detail, 'Mañana puede llover de 14 a 15 h.');
  assert.equal(verdictAt('28T17', { '29T01': rain }).headline, 'Seco hasta mañana a la 1 h');
  assert.equal(verdictAt('28T00', { '28T01': rain }).headline, 'Seco hasta la 1 h');
});

test('lluvia: hasta cuándo y qué queda después', () => {
  const v = verdictAt('28T19', { '28T19': rain, '28T20': rain });
  assert.equal(v.level, 'rain');
  assert.equal(v.headline, 'Lluvia hasta las 21 h');
  assert.match(v.detail, /Después, el suelo sigue mojado\.$/);
  assert.match(verdictAt('28T19', { '28T19': rain, '28T20': maybe }).detail, /Después aún puede llover y el suelo sigue mojado\.$/);
});

test('lluvia que acaba a medianoche o de madrugada', () => {
  assert.equal(verdictAt('28T23', { '28T23': rain }).headline, 'Lluvia hasta las 24 h');
  assert.equal(verdictAt('28T23', { '28T23': rain, '29T00': rain }).headline, 'Lluvia hasta mañana a la 1 h');
});

test('puede llover y suelo mojado', () => {
  const v = verdictAt('28T18', { '28T18': maybe });
  assert.equal(v.headline, 'Puede llover');
  assert.equal(v.detail, 'Probabilidad del 40 % esta hora. Lleva el traje de agua por si acaso.');
  const wet = verdictAt('28T18', { '28T17': rain });
  assert.equal(wet.level, 'dry');
  assert.equal(wet.headline, 'Suelo mojado');
});

test('viento: ahora (con consejo), más tarde y mañana', () => {
  const now = verdictAt('28T10', { '28T10': { gustKmh: 55 }, '28T11': { gustKmh: 68 } });
  assert.equal(now.wind, 'Rachas fuertes de hasta 68 km/h hasta las 12 h');
  assert.match(now.windAdvice ?? '', /piénsate si salir/);
  const later = verdictAt('28T10', { '28T15': { gustKmh: 55 } });
  assert.equal(later.wind, 'Rachas de hasta 55 km/h de 15 a 16 h');
  assert.equal(later.windAdvice, undefined);
  assert.equal(verdictAt('28T10', { '29T15': { gustKmh: 55 } }).wind, 'Rachas de hasta 55 km/h mañana de 15 a 16 h');
});

test('segments: une horas iguales y suma la lluvia', () => {
  const h = (hour: number, rainMm: number, rainProb: number): HourData => ({ time: `2026-11-28T${hour}:00`, rainMm, rainProb, gustKmh: 10 });
  const segs = segments(assess([h(17, 0, 5), h(18, 1, 70), h(19, 2, 90), h(20, 0, 10)]));
  assert.deepEqual(segs.map((s) => [s.level, s.wetRoad, s.from.slice(11, 13), s.to.slice(11, 13), s.rainMm, s.maxProb]), [
    ['dry', false, '17', '18', 0, 5],
    ['rain', false, '18', '20', 3, 90],
    ['dry', true, '20', '21', 0, 10],
  ]);
});

test('frío: ahora, con consejo; si viene luego, cuándo', () => {
  const cold = { tempC: 1.4 };
  const now = verdictAt('29T07', { '29T06': cold, '29T07': { tempC: 0.6 }, '29T08': cold });
  assert.equal(now.headline, 'Seco hoy y mañana', 'el frío no cambia la respuesta de lluvia');
  assert.equal(now.cold, 'Frío, hasta 1 °C hasta las 9 h');
  assert.ok(now.coldAdvice?.includes('hielo'));

  const later = verdictAt('28T20', { '29T06': cold, '29T07': { tempC: -0.6 }, '29T08': cold });
  assert.equal(later.cold, 'Frío, hasta -1 °C, mañana de 6 a 9 h: puede haber hielo');
  assert.equal(later.coldAdvice, undefined);

  assert.equal(verdictAt('28T10').cold, undefined, 'sin frío, nada');
});
