import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readout, tempScale } from '../src/lib/charts.ts';

test('gráfico de temperatura: escala del día, con la línea de frío dentro si hace casi frío', () => {
  assert.deepEqual(tempScale([9.4, 14.2, 12]), { lo: 9, hi: 15 });
  // Cerca de 3 °C: la escala baja hasta 2 para que se vea la línea de frío
  assert.deepEqual(tempScale([4.6, 8, 11.3]), { lo: 2, hi: 12 });
  assert.deepEqual(tempScale([-1.2, 6]), { lo: -2, hi: 6 });
  // Un día casi plano no se exagera
  assert.deepEqual(tempScale([12.1, 12.8]), { lo: 12, hi: 16 });
});

test('gráfico: lo que dice al tocar una hora', () => {
  assert.equal(readout({ time: '2026-12-10T08:00', rainProb: 40, tempC: 2.6 }), '8 h · 40 % de lluvia · 3 °C');
  assert.equal(readout({ time: '2026-12-10T00:00', rainProb: null, tempC: null }), '0 h · sin probabilidad');
});
