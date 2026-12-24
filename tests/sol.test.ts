import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sol } from '../src/lib/sol.ts';
import { DEFAULT_ZONE, ZONES } from '../src/lib/zones.ts';

const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

// Referencia: salida y puesta que da Open-Meteo (daily=sunrise,sunset) para Barcelona, pedidas
// en UTC y pasadas a hora de Madrid: con timezone=Europe/Madrid, su API histórica no cambia la hora en verano
const REFERENCIA: [string, string, string][] = [
  ['2025-01-06', '08:17', '17:36'],
  ['2025-03-20', '06:54', '19:03'],
  ['2025-03-30', '07:37', '20:14'],
  ['2025-06-21', '06:17', '21:28'],
  ['2025-09-22', '07:38', '19:48'],
  ['2025-10-26', '07:15', '17:53'],
  ['2025-12-16', '08:11', '17:22'],
];

test('sol: salida y puesta en Barcelona, en hora de Madrid, como las de Open-Meteo (±2 min)', () => {
  for (const [dia, salida, puesta] of REFERENCIA) {
    const s = sol(dia, DEFAULT_ZONE);
    assert.ok(Math.abs(min(s.salida) - min(salida)) <= 2, `${dia}: sale a las ${s.salida}, no a las ${salida}`);
    assert.ok(Math.abs(min(s.puesta) - min(puesta)) <= 2, `${dia}: se pone a las ${s.puesta}, no a las ${puesta}`);
  }
});

test('sol: horas válidas en todas las zonas y todo el año', () => {
  for (const z of ZONES) {
    for (let mes = 1; mes <= 12; mes++) {
      const s = sol(`2027-${String(mes).padStart(2, '0')}-15`, z);
      assert.match(s.salida, /^0[6-9]:[0-5]\d$/, `${z.id}, mes ${mes}`);
      assert.match(s.puesta, /^(1[7-9]|2[0-2]):[0-5]\d$/, `${z.id}, mes ${mes}`);
    }
  }
});
