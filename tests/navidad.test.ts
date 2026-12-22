import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { esNavidad, fechaDeHoy, FAVICON_NAVIDAD, hoyEnMadrid } from '../src/lib/navidad.ts';

test('navidad: del 13 de diciembre al 6 de enero, ambos incluidos', () => {
  for (const f of ['2026-12-13', '2026-12-24', '2026-12-31', '2027-01-01', '2027-01-06']) assert.ok(esNavidad(f), f);
  for (const f of ['2026-12-12', '2027-01-07', '2026-06-15', '2026-11-30', '']) assert.ok(!esNavidad(f), f);
});

test('navidad: la fecha es la de Madrid, no la UTC', () => {
  // 12 dic a las 23:30 UTC ya es 13 dic en Madrid (UTC+1); 6 ene a las 23:30 UTC ya es 7
  assert.equal(hoyEnMadrid(new Date('2026-12-12T23:30:00Z')), '2026-12-13');
  assert.equal(hoyEnMadrid(new Date('2027-01-06T23:30:00Z')), '2027-01-07');
});

test('navidad: ?fecha= para probar; si no vale, hoy', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  assert.equal(fechaDeHoy('?fecha=2026-12-24', ahora), '2026-12-24');
  assert.equal(fechaDeHoy('?fecha=24-12-2026', ahora), '2026-12-10');
  assert.equal(fechaDeHoy('', ahora), '2026-12-10');
});

test('navidad: el favicon con gorro existe', () => {
  assert.ok(existsSync(new URL(`../public${FAVICON_NAVIDAD.split('?')[0]}`, import.meta.url)));
});
