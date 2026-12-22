import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conexion, Tope } from '../api/topes.ts';

test('un tope por clave que se olvida a las 24 h', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const tope = new Tope(2);
  tope.apuntar('a');
  assert.equal(tope.lleno('a'), false);
  t.mock.timers.tick(3600_000);
  tope.apuntar('a');
  assert.ok(tope.lleno('a'));
  assert.equal(tope.lleno('b'), false);
  t.mock.timers.tick(23.5 * 3600_000);
  assert.equal(tope.lleno('a'), false);
  t.mock.timers.tick(24 * 3600_000);
  tope.apuntar('b');
  assert.equal(tope.size, 1, 'no se acumulan conexiones viejas');
});

test('la conexión: IPv4 entera; IPv6, su red', () => {
  assert.equal(conexion('203.0.113.7'), '203.0.113.7');
  assert.equal(conexion('2001:db8:0:1::5'), '2001:db8:0:1');
  assert.equal(conexion('2001:0DB8:0000:0001:a:b:c:d'), '2001:db8:0:1');
  assert.equal(conexion('2001:db8::1'), '2001:db8:0:0');
  assert.equal(conexion('::1'), '0:0:0:0');
  assert.equal(conexion(undefined), '');
});
