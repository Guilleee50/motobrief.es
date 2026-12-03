import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  commuteView,
  headline,
  nextDay,
  nowInZone,
  parseCommute,
  tripHours,
  tripStatus,
  tripText,
  windText,
  type Commute,
} from '../src/lib/commute.ts';
import type { HourStatus } from '../src/lib/rules.ts';

/** Horas de hoy y mañana (3 y 4 de diciembre), secas y en calma salvo lo que se cambie */
function hours(changes: Record<string, Partial<HourStatus>> = {}): HourStatus[] {
  const out: HourStatus[] = [];
  for (const day of ['2026-12-03', '2026-12-04']) {
    for (let h = 0; h < 24; h++) {
      const time = `${day}T${String(h).padStart(2, '0')}:00`;
      out.push({ time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, ...changes[time] });
    }
  }
  return out;
}
const commute: Commute = { ida: '08:45', vuelta: '18:00', minutes: 30 };

test('tripHours: las horas que toca el trayecto, también pasada la medianoche', () => {
  assert.deepEqual(tripHours('2026-12-03', '08:45', 30), ['2026-12-03T08:00', '2026-12-03T09:00']);
  assert.deepEqual(tripHours('2026-12-03', '08:00', 60), ['2026-12-03T08:00'], 'termina justo a las 9: no toca las 9');
  assert.deepEqual(tripHours('2026-12-03', '08:00', 15), ['2026-12-03T08:00']);
  assert.deepEqual(tripHours('2026-12-03', '23:45', 30), ['2026-12-03T23:00', '2026-12-04T00:00']);
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
});

test('tripStatus: lo peor de las horas del trayecto', () => {
  const byTime = new Map(
    hours({
      '2026-12-03T08:00': { level: 'maybe', rainProb: 40 },
      '2026-12-03T09:00': { level: 'rain', rainMm: 0.8, rainProb: 70, wind: 'gusts', gustKmh: 55 },
    }).map((h) => [h.time, h]),
  );
  assert.deepEqual(tripStatus(byTime, ['2026-12-03T08:00', '2026-12-03T09:00']), {
    level: 'rain',
    wetRoad: false,
    rainMm: 0.8,
    maxProb: 70,
    wind: 'gusts',
    maxGust: 55,
  });
  assert.equal(tripStatus(byTime, ['2026-12-05T08:00']), null, 'fuera de la previsión');
});

test('commuteView: hoy solo lo que queda; mañana entero', () => {
  // A las 10:00 la ida de hoy (8:45 a 9:15) ya ha pasado
  const view = commuteView(hours(), '2026-12-03T10:00', commute);
  assert.deepEqual(
    view.map((d) => [d.title, d.trips.map((t) => `${t.kind} ${t.when}`)]),
    [
      ['Hoy', ['vuelta 18:00 a 18:30']],
      ['Mañana', ['ida 8:45 a 9:15', 'vuelta 18:00 a 18:30']],
    ],
  );
  // Un trayecto en curso todavía sale
  assert.equal(commuteView(hours(), '2026-12-03T09:00', commute)[0].trips.length, 2);
  // Por la noche, hoy ya no queda nada
  assert.deepEqual(commuteView(hours(), '2026-12-03T22:00', commute).map((d) => d.title), ['Mañana']);
});

test('commuteView: si la vuelta es antes que la ida (turno de noche), va primero', () => {
  const night: Commute = { ida: '21:00', vuelta: '06:30', minutes: 30 };
  const [today] = commuteView(hours(), '2026-12-03T05:00', night);
  assert.deepEqual(today.trips.map((t) => t.kind), ['vuelta', 'ida']);
});

test('headline y textos', () => {
  const view = commuteView(
    hours({
      '2026-12-04T18:00': { level: 'rain', rainMm: 1.2, rainProb: 90 },
      '2026-12-04T08:00': { wetRoad: true },
    }),
    '2026-12-03T07:00',
    commute,
  );
  assert.equal(view[0].headline, 'No te mojas');
  assert.equal(view[1].headline, 'Te mojas a la vuelta');
  const [ida, vuelta] = view[1].trips;
  assert.deepEqual(tripText(ida.status!), { label: 'Suelo mojado', detail: '' });
  assert.deepEqual(tripText(vuelta.status!), { label: 'Llueve', detail: '1,2 mm' });

  const maybe = { level: 'maybe', wetRoad: false, rainMm: 0, maxProb: 45, wind: 'strong', maxGust: 70.4 } as const;
  assert.deepEqual(tripText(maybe), { label: 'Puede llover', detail: '45 %' });
  assert.equal(windText(maybe), 'Rachas fuertes de 70 km/h');
  assert.equal(
    headline([
      { kind: 'ida', when: '', status: maybe },
      { kind: 'vuelta', when: '', status: maybe },
    ]),
    'Puede que te mojes a la ida y a la vuelta',
  );
  assert.equal(headline([{ kind: 'ida', when: '', status: null }]), 'Sin previsión todavía');
});

test('parseCommute: solo lo que tiene buena pinta', () => {
  assert.deepEqual(parseCommute({ ida: '07:30', vuelta: '19:15', minutes: 45 }), { ida: '07:30', vuelta: '19:15', minutes: 45 });
  for (const bad of [null, 'x', {}, { ida: '7:30', vuelta: '19:15', minutes: 30 }, { ida: '07:30', vuelta: '25:00', minutes: 30 }, { ida: '07:30', vuelta: '19:15', minutes: 20 }]) {
    assert.equal(parseCommute(bad), null, JSON.stringify(bad));
  }
});

test('nowInZone: hora de Madrid con minutos', () => {
  assert.equal(nowInZone('Europe/Madrid', new Date('2026-12-03T07:45:00Z')), '2026-12-03T08:45');
  assert.equal(nowInZone('Europe/Madrid', new Date('2026-07-01T22:10:00Z')), '2026-07-02T00:10');
});
