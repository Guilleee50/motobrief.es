import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filasFranja, filasTrayectos } from '../src/lib/ida-vuelta.ts';
import type { CommuteDay, SpanDay, TripStatus } from '../src/lib/commute.ts';

const seco: TripStatus = { level: 'dry', wetRoad: false, rainMm: 0, maxProb: 5, wind: 'calm', maxGust: 20, minTemp: 10, cold: false };

test('trayectos: lluvia con su dato, rachas y frío aparte, y sin previsión en gris', () => {
  const dia: CommuteDay = {
    title: 'Hoy',
    day: '2026-12-21',
    headline: 'Te mojas a la vuelta',
    trips: [
      { kind: 'ida', when: '8:00 a 8:30', status: { ...seco, wind: 'gusts', maxGust: 54.6, cold: true, minTemp: 1 } },
      { kind: 'vuelta', when: '18:00 a 18:30', status: { ...seco, level: 'rain', rainMm: 1.5, where: 'Sabadell' } },
    ],
  };
  assert.deepEqual(
    filasTrayectos(dia).map((f) => [f.tono, f.icono, f.titulo, f.horas, f.extra]),
    [
      ['seco', 'sol', 'Seco', 'Ida, 8:00 a 8:30', undefined],
      ['rachas', 'rachas', 'Rachas de 55 km/h', 'Ida', undefined],
      ['frio', 'helada', 'Frío (1 °C): puede haber hielo', 'Ida', undefined],
      ['lluvia', 'gota', 'Llueve en Sabadell', 'Vuelta, 18:00 a 18:30', '1,5 mm'],
    ],
  );
  const sinDatos = filasTrayectos({ ...dia, trips: [{ kind: 'vuelta', when: '18:00 a 18:30', status: null }] });
  assert.equal(sinDatos[0].apagada, true);
  assert.equal(sinDatos[0].titulo, 'La previsión aún no llega a esta hora');
});

test('franja: tramos con su color y las rachas con el texto de Lluvia', () => {
  const tramo = (from: string, to: string, level: 'dry' | 'maybe' | 'rain', wetRoad = false) => ({ from, to, level, wetRoad, rainMm: 0, maxProb: level === 'maybe' ? 60 : 0 });
  const dia = {
    title: 'Mañana',
    day: '2026-12-22',
    when: '8:00 a 16:00',
    parts: [tramo('2026-12-22T08:00', '2026-12-22T12:00', 'dry'), tramo('2026-12-22T12:00', '2026-12-22T14:00', 'maybe'), tramo('2026-12-22T14:00', '2026-12-22T16:00', 'dry', true)],
    winds: [{ from: '2026-12-22T13:00', to: '2026-12-22T14:00', level: 'strong', maxGust: 71.2 }],
    colds: [],
    incomplete: false,
    headline: 'Puede llover de 12 a 14 h',
  } as unknown as SpanDay;
  assert.deepEqual(
    filasFranja(dia).map((f) => [f.tono, f.titulo, f.horas, f.extra]),
    [
      ['seco', 'Seco', '8 a 12 h', undefined],
      ['puede', 'Puede llover', '12 a 14 h', '60 %'],
      ['mojado', 'Suelo mojado', '14 a 16 h', undefined],
      ['fuertes', 'Rachas fuertes de hasta 71 km/h', '13 a 14 h', undefined],
    ],
  );
});
