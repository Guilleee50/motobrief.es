import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HourData } from '../src/lib/forecast.ts';
import { assess } from '../src/lib/rules.ts';
import { selectView } from '../src/lib/view.ts';

/** Horas seguidas desde el día y hora indicados, todas secas salvo las de `rainAt` */
function hours(startDay: string, count: number, rainAt: string[] = [], windAt: string[] = []): HourData[] {
  const start = new Date(`${startDay}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const time = new Date(start.getTime() + i * 3_600_000).toISOString().slice(0, 16);
    return { time, rainMm: rainAt.includes(time) ? 1 : 0, rainProb: 0, gustKmh: windAt.includes(time) ? 55 : 10 };
  });
}

test('selectView: hoy desde ahora, mañana de 6 a 23 h y nada de pasado mañana', () => {
  // Como Open-Meteo con past_days=1 y forecast_days=3: ayer + 3 días
  const statuses = assess(hours('2026-11-27', 24 * 4));
  const view = selectView(statuses, '2026-11-28T14:00');

  assert.equal(view.current.time, '2026-11-28T14:00');
  assert.equal(view.today.day, '2026-11-28');
  assert.equal(view.today.hours.length, 10); // 14..23
  assert.equal(view.tomorrow?.day, '2026-11-29');
  assert.equal(view.tomorrow?.hours.length, 18); // 6..23
  assert.equal(view.tomorrow?.hours[0].time, '2026-11-29T06:00');
  assert.equal(view.upcoming, undefined);
});

test('selectView: el suelo mojado de justo después de medianoche usa la lluvia de ayer', () => {
  const statuses = assess(hours('2026-11-27', 24 * 4, ['2026-11-27T23:00']));
  const view = selectView(statuses, '2026-11-28T00:00');
  assert.equal(view.current.wetRoad, true);
});

test('selectView: próximo aviso', () => {
  const statuses = assess(hours('2026-11-27', 24 * 4, ['2026-11-29T08:00']));
  const view = selectView(statuses, '2026-11-28T20:00');
  assert.deepEqual(view.upcoming, { level: 'rain', from: '2026-11-29T08:00', to: '2026-11-29T09:00' });
});

test('selectView: próximo aviso de viento', () => {
  const statuses = assess(hours('2026-11-27', 24 * 4, [], ['2026-11-28T17:00', '2026-11-28T18:00']));
  const view = selectView(statuses, '2026-11-28T14:00');
  assert.deepEqual(view.upcomingWind, { level: 'gusts', from: '2026-11-28T17:00', to: '2026-11-28T19:00', maxGust: 55 });
  assert.equal(view.upcoming, undefined);
});

test('selectView: error si la previsión no incluye la hora actual', () => {
  assert.throws(() => selectView(assess(hours('2026-11-27', 24)), '2026-12-01T10:00'));
});
