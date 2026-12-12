import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIN_TRAYECTO,
  TRAYECTO_KEY,
  VIEJO,
  guardarTrayecto,
  leerTrayecto,
  parseTrayecto,
  quitarTrayecto,
  trayectoInicial,
} from '../src/lib/trayecto.ts';
import { parseCommute } from '../src/lib/commute.ts';
import { MOVE_KEYS } from '../src/lib/sitio.ts';

/** localStorage de mentira */
function almacen(inicial: Record<string, string> = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    datos,
    get: (k: string) => datos.get(k) ?? null,
    set: (k: string, v: string) => void datos.set(k, v),
  };
}

const T = { salida: 'badalona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };

test('trayecto: sin nada guardado no hay trayecto (no se inventa)', () => {
  assert.deepEqual(leerTrayecto(almacen().get), { trayecto: null, migrado: false });
});

test('trayecto: la zona de la lluvia sola no crea un trayecto', () => {
  assert.deepEqual(leerTrayecto(almacen({ 'motobrief-zona': 'sabadell' }).get), { trayecto: null, migrado: false });
});

test('trayecto: migra lo de Ida y vuelta con sus zonas y días', () => {
  const a = almacen({
    [VIEJO.trayectos]: JSON.stringify({ ida: '07:45', vuelta: '17:15', minutes: 45, from: 'sabadell', to: 'barcelona' }),
    [VIEJO.dias]: '1111110',
  });
  assert.deepEqual(leerTrayecto(a.get), {
    trayecto: { salida: 'sabadell', llegada: 'barcelona', ida: '07:45', vuelta: '17:15', minutos: 45, dias: '1111110' },
    migrado: true,
  });
});

test('trayecto: lo guardado antes de la 0.13.0 (sin zonas) se lee como Barcelona, y sin días, L-V', () => {
  const a = almacen({ [VIEJO.trayectos]: JSON.stringify({ ida: '08:00', vuelta: '18:00', minutes: 30 }) });
  const { trayecto, migrado } = leerTrayecto(a.get);
  assert.equal(migrado, true);
  assert.deepEqual(trayecto, { salida: 'barcelona', llegada: 'barcelona', ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100' });
});

test('trayecto: días viejos que no valen (ninguno marcado) → L-V', () => {
  const a = almacen({
    [VIEJO.trayectos]: JSON.stringify({ ida: '08:00', vuelta: '18:00', minutes: 30 }),
    [VIEJO.dias]: '0000000',
  });
  assert.equal(leerTrayecto(a.get).trayecto?.dias, '1111100');
});

test('trayecto: lo viejo roto no migra nada', () => {
  for (const roto of ['{', 'null', '[]', JSON.stringify({ ida: '25:00', vuelta: '18:00', minutes: 30 }), JSON.stringify({ ida: '08:00', vuelta: '18:00', minutes: 30, from: 'marte' })]) {
    assert.deepEqual(leerTrayecto(almacen({ [VIEJO.trayectos]: roto }).get), { trayecto: null, migrado: false }, roto);
  }
});

test('trayecto: guardar escribe el nuevo y el viejo (Ida y vuelta y versiones anteriores lo leen igual)', () => {
  const a = almacen();
  guardarTrayecto(a.set, T);
  assert.deepEqual(JSON.parse(a.get(TRAYECTO_KEY)!), T);
  assert.deepEqual(parseCommute(JSON.parse(a.get(VIEJO.trayectos)!)), { ida: '08:00', vuelta: '18:30', minutes: 30, from: 'badalona', to: 'barcelona' });
  assert.equal(a.get(VIEJO.dias), '1111100');
  // Y se lee de la clave nueva, sin migrar
  assert.deepEqual(leerTrayecto(a.get), { trayecto: T, migrado: false });
});

test('trayecto: la clave nueva manda sobre lo viejo', () => {
  const a = almacen({
    [TRAYECTO_KEY]: JSON.stringify(T),
    [VIEJO.trayectos]: JSON.stringify({ ida: '06:00', vuelta: '15:00', minutes: 15 }),
  });
  assert.deepEqual(leerTrayecto(a.get).trayecto, T);
});

test('trayecto: quitarlo no lo vuelve a migrar de lo viejo', () => {
  const a = almacen();
  guardarTrayecto(a.set, T);
  quitarTrayecto(a.set);
  assert.equal(a.get(TRAYECTO_KEY), SIN_TRAYECTO);
  assert.ok(a.get(VIEJO.trayectos), 'lo viejo sigue ahí (no se borra nada)');
  assert.deepEqual(leerTrayecto(a.get), { trayecto: null, migrado: false });
});

test('trayecto: lo nuevo roto no se arregla con lo viejo ni revienta', () => {
  for (const roto of ['{', '"x"', JSON.stringify({ ...T, minutos: 20 }), JSON.stringify({ ...T, dias: '0000000' }), JSON.stringify({ ...T, salida: 'marte' })]) {
    const a = almacen({ [TRAYECTO_KEY]: roto, [VIEJO.trayectos]: JSON.stringify({ ida: '08:00', vuelta: '18:00', minutes: 30 }) });
    assert.deepEqual(leerTrayecto(a.get), { trayecto: null, migrado: false }, roto);
  }
  assert.equal(parseTrayecto(null), null);
});

test('trayecto: el formulario vacío empieza en la zona de la lluvia', () => {
  assert.equal(trayectoInicial('sabadell').salida, 'sabadell');
  assert.equal(trayectoInicial('sabadell').llegada, 'sabadell');
  assert.equal(trayectoInicial(null).salida, 'barcelona');
  assert.equal(trayectoInicial('marte').salida, 'barcelona');
  assert.ok(parseTrayecto(trayectoInicial(null)), 'es un trayecto válido');
});

test('trayecto: se lleva en la mudanza desde motobrief.es', () => {
  assert.ok((MOVE_KEYS as readonly string[]).includes(TRAYECTO_KEY));
});
