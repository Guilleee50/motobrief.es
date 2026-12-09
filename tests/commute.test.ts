import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  byZone,
  coldTripText,
  commuteView,
  headline,
  nextDay,
  nowInZone,
  parseSpan,
  partRange,
  spanHeadline,
  spanView,
  spanWindText,
  parseCommute,
  tripHours,
  tripStatus,
  tripStatusIn,
  tripText,
  tripZones,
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
const commute: Commute = { ida: '08:45', vuelta: '18:00', minutes: 30, from: 'barcelona', to: 'barcelona' };
/** Previsión por zona: por defecto todo en Barcelona */
const zonesOf = (byId: Record<string, HourStatus[]>) => byZone(new Map(Object.entries(byId)));
const viewOf = (hs: HourStatus[], now: string, c: Commute) => commuteView(zonesOf({ barcelona: hs }), now, c);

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
    minTemp: null,
    cold: false,
  });
  assert.equal(tripStatus(byTime, ['2026-12-05T08:00']), null, 'fuera de la previsión');
});

test('commuteView: hoy solo lo que queda; mañana entero', () => {
  // A las 10:00 la ida de hoy (8:45 a 9:15) ya ha pasado
  const view = viewOf(hours(), '2026-12-03T10:00', commute);
  assert.deepEqual(
    view.map((d) => [d.title, d.trips.map((t) => `${t.kind} ${t.when}`)]),
    [
      ['Hoy', ['vuelta 18:00 a 18:30']],
      ['Mañana', ['ida 8:45 a 9:15', 'vuelta 18:00 a 18:30']],
    ],
  );
  // Un trayecto en curso todavía sale
  assert.equal(viewOf(hours(), '2026-12-03T09:00', commute)[0].trips.length, 2);
  // Por la noche, hoy ya no queda nada
  assert.deepEqual(viewOf(hours(), '2026-12-03T22:00', commute).map((d) => d.title), ['Mañana']);
});

test('commuteView: si la vuelta es antes que la ida (turno de noche), va primero', () => {
  const night: Commute = { ida: '21:00', vuelta: '06:30', minutes: 30, from: 'barcelona', to: 'barcelona' };
  const [today] = viewOf(hours(), '2026-12-03T05:00', night);
  assert.deepEqual(today.trips.map((t) => t.kind), ['vuelta', 'ida']);
});

test('headline y textos', () => {
  const view = viewOf(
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
  // Lo guardado antes de la 0.13.0, sin zonas: Barcelona
  assert.deepEqual(parseCommute({ ida: '07:30', vuelta: '19:15', minutes: 45 }), {
    ida: '07:30', vuelta: '19:15', minutes: 45, from: 'barcelona', to: 'barcelona',
  });
  assert.deepEqual(parseCommute({ ida: '07:30', vuelta: '19:15', minutes: 45, from: 'sabadell', to: 'barcelona' }), {
    ida: '07:30', vuelta: '19:15', minutes: 45, from: 'sabadell', to: 'barcelona',
  });
  for (const bad of [
    null, 'x', {},
    { ida: '7:30', vuelta: '19:15', minutes: 30 },
    { ida: '07:30', vuelta: '25:00', minutes: 30 },
    { ida: '07:30', vuelta: '19:15', minutes: 20 },
    { ida: '07:30', vuelta: '19:15', minutes: 30, from: 'no-existe' },
    { ida: '07:30', vuelta: '19:15', minutes: 30, to: 42 },
  ]) {
    assert.equal(parseCommute(bad), null, JSON.stringify(bad));
  }
});

test('nowInZone: hora de Madrid con minutos', () => {
  assert.equal(nowInZone('Europe/Madrid', new Date('2026-12-03T07:45:00Z')), '2026-12-03T08:45');
  assert.equal(nowInZone('Europe/Madrid', new Date('2026-07-01T22:10:00Z')), '2026-07-02T00:10');
});

test('franja: tramos, frase y viento', () => {
  const statuses = hours({
    '2026-12-04T12:00': { level: 'rain', rainMm: 0.5, rainProb: 80 },
    '2026-12-04T13:00': { level: 'rain', rainMm: 1, rainProb: 90, wind: 'gusts', gustKmh: 52 },
    '2026-12-04T14:00': { wetRoad: true },
  });
  const [hoy, manana] = spanView(statuses, '2026-12-03T07:10', { desde: '08:00', hasta: '16:00' });
  assert.equal(hoy.when, '8:00 a 16:00');
  assert.equal(hoy.headline, 'No llueve');
  assert.equal(hoy.parts.length, 1);
  assert.equal(manana.headline, 'Llueve de 12 a 14 h');
  assert.deepEqual(manana.parts.map((p) => `${partRange(p)} ${tripText(p).label}`), [
    '8 a 12 h Seco',
    '12 a 14 h Llueve',
    '14 a 15 h Suelo mojado',
    '15 a 16 h Seco',
  ]);
  assert.deepEqual(manana.winds.map(spanWindText), ['Rachas de hasta 52 km/h, de 13 a 14 h']);
});

test('franja: hoy desde ahora, ya terminada y pasada la medianoche', () => {
  const span = { desde: '08:00', hasta: '16:00' };
  assert.equal(spanView(hours(), '2026-12-03T10:20', span)[0].when, '10:20 a 16:00');
  assert.deepEqual(spanView(hours(), '2026-12-03T17:00', span).map((d) => d.title), ['Mañana']);
  // 22:00 a 2:00 de mañana: la previsión de prueba acaba el 4 a las 24 h
  const night = spanView(hours(), '2026-12-03T12:00', { desde: '22:00', hasta: '02:00' });
  assert.equal(night[0].when, '22:00 a 2:00');
  assert.equal(night[0].incomplete, false);
  assert.equal(night[1].incomplete, true);
  assert.equal(night[1].headline, 'No llueve (de momento)');
  assert.equal(spanHeadline([], true), 'Sin previsión todavía');
});

test('parseSpan', () => {
  assert.deepEqual(parseSpan({ desde: '08:00', hasta: '16:00' }), { desde: '08:00', hasta: '16:00', zone: 'barcelona' });
  assert.deepEqual(parseSpan({ desde: '08:00', hasta: '16:00', zone: 'mataro' }), { desde: '08:00', hasta: '16:00', zone: 'mataro' });
  assert.equal(parseSpan({ desde: '08:00', hasta: '16:00', zone: 'madrid' }), null);
  assert.equal(parseSpan({ desde: '08:00', hasta: '08:00' }), null);
  assert.equal(parseSpan({ desde: '8:00', hasta: '16:00' }), null);
});

test('zonas: la ida va de la salida a la llegada; la vuelta, al revés; una sola si es la misma', () => {
  assert.deepEqual(tripZones({ from: 'sabadell', to: 'barcelona' }, 'ida'), ['sabadell', 'barcelona']);
  assert.deepEqual(tripZones({ from: 'sabadell', to: 'barcelona' }, 'vuelta'), ['barcelona', 'sabadell']);
  assert.deepEqual(tripZones({ from: 'barcelona', to: 'barcelona' }, 'ida'), ['barcelona']);
});

test('zonas: lo peor de las dos, y dónde si solo está en una', () => {
  const route: Commute = { ...commute, from: 'sabadell', to: 'barcelona' };
  const zones = zonesOf({
    barcelona: hours({ '2026-12-04T18:00': { level: 'maybe', rainProb: 50, wind: 'gusts', gustKmh: 52 } }),
    sabadell: hours({ '2026-12-04T18:00': { level: 'rain', rainMm: 1.4, rainProb: 70 }, '2026-12-04T08:00': { wetRoad: true } }),
  });
  // A las 22 h de hoy ya no queda ningún trayecto: solo mañana
  const [manana] = commuteView(zones, '2026-12-03T22:00', route);
  assert.equal(manana.title, 'Mañana');
  const [ida, vuelta] = manana.trips;
  // Ida 8:45: suelo mojado solo en Sabadell
  assert.equal(ida.status!.wetRoad, true);
  assert.equal(ida.status!.where, 'Sabadell');
  assert.deepEqual(tripText(ida.status!), { label: 'Suelo mojado en Sabadell', detail: '' });
  // Vuelta 18:00: llueve en Sabadell (1,4 mm) y puede llover en Barcelona -> lluvia, en Sabadell; la racha, de Barcelona
  assert.equal(vuelta.status!.level, 'rain');
  assert.equal(vuelta.status!.rainMm, 1.4);
  assert.equal(vuelta.status!.where, 'Sabadell');
  assert.equal(vuelta.status!.maxGust, 52);
  assert.equal(manana.headline, 'Te mojas a la vuelta');
  assert.deepEqual(tripText(vuelta.status!), { label: 'Llueve en Sabadell', detail: '1,4 mm' });

  // Igual en las dos: sin «en ...»
  const both = zonesOf({
    barcelona: hours({ '2026-12-04T08:00': { level: 'rain', rainMm: 0.4 } }),
    sabadell: hours({ '2026-12-04T08:00': { level: 'rain', rainMm: 0.9 } }),
  });
  const s = tripStatusIn(both, ['sabadell', 'barcelona'], ['2026-12-04T08:00']);
  assert.equal(s!.where, undefined);
  assert.equal(s!.rainMm, 0.9, 'la zona en la que más llueve');
  // Seco en las dos: sin «en ...»
  assert.equal(tripStatusIn(zonesOf({ barcelona: hours(), sabadell: hours() }), ['sabadell', 'barcelona'], ['2026-12-04T08:00'])!.where, undefined);
  // Falta la previsión de una zona: no se sabe
  assert.equal(tripStatusIn(zonesOf({ barcelona: hours() }), ['sabadell', 'barcelona'], ['2026-12-04T08:00']), null);
});

test('frío en el trayecto: la más baja de sus horas y de sus zonas', () => {
  const zones = zonesOf({
    barcelona: hours({ '2026-12-03T08:00': { tempC: 6 } }),
    sabadell: hours({ '2026-12-03T08:00': { tempC: 2.4, cold: true }, '2026-12-03T09:00': { tempC: 1.2, cold: true } }),
  });
  const s = tripStatusIn(zones, ['sabadell', 'barcelona'], ['2026-12-03T08:00', '2026-12-03T09:00']);
  assert.equal(s?.minTemp, 1.2);
  assert.equal(s?.cold, true);
  assert.equal(coldTripText(s!), 'Frío (1 °C): puede haber hielo');
  const bcn = tripStatusIn(zones, ['barcelona'], ['2026-12-03T08:00']);
  assert.equal(bcn?.cold, false);
  assert.equal(coldTripText(bcn!), null);
});
