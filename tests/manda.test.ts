import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerAjustes } from '../src/lib/gasolineras.ts';
import { elegirCiudad, elegirTrayecto, MANDA_KEY, mandaCiudad } from '../src/lib/manda.ts';
import { rutaPorId } from '../src/lib/rutas.ts';
import { MOVE_KEYS } from '../src/lib/sitio.ts';
import { leerTrayecto } from '../src/lib/trayecto.ts';
import { zonaPropia } from '../src/lib/zone-choice.ts';
import { zoneById } from '../src/lib/zones.ts';

const T = { salida: 'badalona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };
function navegador(datos: Record<string, string> = {}) {
  return { datos, get: (k: string) => datos[k] ?? null, set: (k: string, v: string) => void (datos[k] = v) };
}
const lleno = () =>
  navegador({
    'motobrief-zona': 'badalona',
    'dm-trayecto': JSON.stringify(T),
    'dm-gasolina': JSON.stringify({ tipo: '98', donde: 'ruta:montseny' }),
    'mb-franja': JSON.stringify({ desde: '09:00', hasta: '14:00', zone: 'madrid' }),
    'dm-ruta': 'montseny',
  });

test('manda: sin elegir nada desde la 0.53.0, como antes', () => {
  assert.equal(mandaCiudad(lleno().get), false);
});

test('manda: elegir ciudad la pone en todas las herramientas y no toca el trayecto', () => {
  const n = lleno();
  elegirCiudad(n.get, n.set, zoneById('girona')!);
  assert.equal(mandaCiudad(n.get), true);
  assert.equal(zonaPropia(n.get)!.id, 'girona');
  assert.deepEqual(leerAjustes(n.get('dm-gasolina'), () => true), { tipo: '98', donde: 'zona:girona' });
  assert.deepEqual(JSON.parse(n.datos['mb-franja']), { desde: '09:00', hasta: '14:00', zone: 'girona' });
  assert.equal(rutaPorId(n.datos['dm-ruta']), undefined, 'Ruta del finde: la más cercana');
  assert.ok(n.datos['dm-ruta'], 'vacío no viajaría con la cuenta');
  assert.deepEqual(leerTrayecto(n.get).trayecto, T);
});

test('manda: volver al trayecto, y Lluvia habla de su salida', () => {
  const n = lleno();
  elegirCiudad(n.get, n.set, zoneById('girona')!);
  elegirTrayecto(n.get, n.set, T);
  assert.equal(mandaCiudad(n.get), false);
  assert.equal(zonaPropia(n.get)!.id, 'badalona');
  assert.equal(leerAjustes(n.get('dm-gasolina'), () => true).donde, 'trayecto');
});

test('manda: sin nada guardado no inventa franja ni ruta', () => {
  const n = navegador();
  elegirCiudad(n.get, n.set, zoneById('sevilla')!);
  assert.deepEqual(Object.keys(n.datos).sort(), ['dm-gasolina', MANDA_KEY, 'dm-zona-sol', 'motobrief-zona'].sort());
});

test('manda: va con la cuenta, y ningún botón de ciudad lleva a otra página', () => {
  assert.ok((MOVE_KEYS as readonly string[]).includes(MANDA_KEY));
  assert.doesNotMatch(readFileSync(new URL('../src/scripts/ciudad-cabecera.ts', import.meta.url), 'utf8'), /\/trayecto\?volver/);
});
