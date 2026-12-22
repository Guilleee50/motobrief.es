import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aplicar, cambios, CUENTA_MARCA, detectar, hayCuenta, leerEstado, type Estado } from '../src/lib/cuenta.ts';

/** Un dispositivo con su localStorage */
function movil(datos: Record<string, string> = {}) {
  return { datos, get: (k: string) => datos[k] ?? null, set: (k: string, v: string) => void (datos[k] = v) };
}
const vacio: Estado = { base: {}, pendiente: {} };

test('primera vez: manda la cuenta, y lo que solo está aquí queda pendiente de subir', () => {
  const m = movil({ 'dm-ropa': 'friolero', 'dm-ruta': 'prades', 'mb-instalar': 'x' });
  const { estado, cambiados } = aplicar(null, { 'dm-ropa': 'normal', 'motobrief-zona': 'sabadell' }, m.get, m.set, 1000);
  assert.deepEqual(m.datos, { 'dm-ropa': 'normal', 'dm-ruta': 'prades', 'mb-instalar': 'x', 'motobrief-zona': 'sabadell' });
  assert.deepEqual(cambiados.sort(), ['dm-ropa', 'motobrief-zona']);
  assert.deepEqual(estado.pendiente, { 'dm-ruta': { valor: 'prades', desde: 1000 } }, 'solo los ajustes conocidos');
});

test('un cambio de aquí conserva su hora hasta que se envía', () => {
  const m = movil({ 'dm-ropa': 'friolero' });
  let e = detectar(vacio, m.get, 1000);
  e = detectar(e, m.get, 9000);
  assert.deepEqual(cambios(e, 11_000), { 'dm-ropa': { valor: 'friolero', hace: 10_000 } });
  m.set('dm-ropa', 'caluroso');
  assert.equal(detectar(e, m.get, 20_000).pendiente['dm-ropa'].desde, 20_000, 'otro cambio, otra hora');
  assert.deepEqual(cambios(e, 0)['dm-ropa'].hace, 0, 'el reloj hacia atrás no da negativos');
});

test('trae los cambios de otro dispositivo sin pisar lo que se acaba de cambiar aquí', () => {
  const m = movil({ 'dm-ropa': 'normal', 'dm-ruta': 'prades' });
  const enviado: Estado = { base: { 'dm-ropa': 'normal', 'dm-ruta': 'prades' }, pendiente: {} };
  m.set('dm-ruta', 'garraf'); // mientras llega la respuesta
  const { estado, cambiados } = aplicar(enviado, { 'dm-ropa': 'friolero', 'dm-ruta': 'montseny' }, m.get, m.set, 5000);
  assert.deepEqual(cambiados, ['dm-ropa']);
  assert.equal(m.datos['dm-ruta'], 'garraf');
  assert.deepEqual(estado.pendiente, { 'dm-ruta': { valor: 'garraf', desde: 5000 } });
});

test('si gana lo de otro dispositivo, aquí se adopta y no se vuelve a enviar', () => {
  const m = movil({ 'dm-ropa': 'friolero' });
  const enviado = detectar({ base: { 'dm-ropa': 'normal' }, pendiente: {} }, m.get, 1000);
  const { estado } = aplicar(enviado, { 'dm-ropa': 'caluroso' }, m.get, m.set, 2000);
  assert.equal(m.datos['dm-ropa'], 'caluroso');
  assert.deepEqual(estado, { base: { 'dm-ropa': 'caluroso' }, pendiente: {} });
});

test('un navegador que se ha vaciado no borra nada de la cuenta: lo recupera', () => {
  const m = movil();
  const e = detectar({ base: { 'dm-ropa': 'normal' }, pendiente: {} }, m.get, 1);
  assert.deepEqual(e.pendiente, {});
  aplicar(e, { 'dm-ropa': 'normal' }, m.get, m.set, 2);
  assert.equal(m.datos['dm-ropa'], 'normal');
});

test('lo que llega mal se ignora', () => {
  const m = movil();
  aplicar(null, { 'dm-ropa': 3, 'dm-ruta': 'x'.repeat(501), otra: 'y' }, m.get, m.set, 1);
  aplicar(null, 'hola', m.get, m.set, 1);
  assert.deepEqual(m.datos, {});
  for (const malo of [null, 'x', '[]', '{}', '{"base":1,"pendiente":{}}']) assert.equal(leerEstado(malo), null, String(malo));
});

test('sin la marca de cuenta no se sincroniza', () => {
  assert.equal(hayCuenta(''), false);
  assert.equal(hayCuenta(`otra=1; ${CUENTA_MARCA}=`), false);
  assert.equal(hayCuenta(`otra=1; ${CUENTA_MARCA}=1`), true);
});

test('los ajustes que guarda cada página están en la lista que se sincroniza', () => {
  const sitio = readFileSync(new URL('../src/lib/sitio.ts', import.meta.url), 'utf8');
  for (const [archivo, clave] of [['trayecto', 'dm-trayecto'], ['ropa', 'dm-ropa'], ['rutas', 'dm-ruta'], ['gasolineras', 'dm-gasolina']]) {
    assert.ok(readFileSync(new URL(`../src/lib/${archivo}.ts`, import.meta.url), 'utf8').includes(`'${clave}'`), clave);
    assert.ok(sitio.includes(`'${clave}',`), `${clave} no está en MOVE_KEYS`);
  }
});
