import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buscarZonas, cercanas, detalle, LEJOS_KM, masCercana, sugerencias } from '../src/lib/buscador.ts';
import { cabeTrayecto, parseCommute, parseSpan } from '../src/lib/commute.ts';
import { validZone } from '../src/lib/resumen.ts';
import { parseTrayecto, trayectoInicial } from '../src/lib/trayecto.ts';
import { ZONAS_AREA, ZONES, zoneById } from '../src/lib/zones.ts';

const ids = (t: string, n?: number) => buscarZonas(t, n).map((z) => z.id);

test('buscador: sin mirar mayúsculas ni tildes, y por el principio de cualquier palabra', () => {
  assert.equal(ids('málaga')[0], 'malaga');
  assert.equal(ids('MALAGA')[0], 'malaga');
  assert.equal(ids('  a coruña ')[0], 'a-coruna');
  assert.equal(ids('hospitalet')[0], 'hospitalet');
  assert.equal(ids('ejido')[0], 'el-ejido');
  assert.deepEqual(ids('alaga'), [], 'por el medio de una palabra, no');
  assert.deepEqual(ids(''), []);
  assert.deepEqual(ids('.*'), []);
  for (const z of ZONES) assert.ok(ids(z.name).includes(z.id), z.name);
});

test('buscador: también por sus otros nombres', () => {
  for (const [t, id] of [['donostia', 'san-sebastian'], ['Iruña', 'pamplona'], ['alacant', 'alicante'], ['elx', 'elche'], ['gasteiz', 'vitoria'], ['eivissa', 'ibiza'], ['maspalomas', 'san-bartolome-de-tirajana'], ['la laguna', 'san-cristobal-de-la-laguna'], ['gerona', 'girona']]) {
    assert.equal(ids(t)[0], id, t);
  }
});

test('buscador: por provincia, primero las más grandes y las que se llaman así', () => {
  assert.deepEqual(ids('madrid', 3), ['madrid', 'las-rozas-de-madrid', 'mostoles']);
  assert.ok(ids('bizkaia').includes('bilbao'));
  assert.deepEqual(ids('alcala madrid'), ['alcala-de-henares']);
  assert.ok(ids('a').length <= 8);
  assert.equal(detalle(zoneById('madrid')!), '');
  assert.equal(detalle(zoneById('getafe')!), 'Madrid');
});

test('buscador: la más cercana a un punto, y si está lejos se sabe', () => {
  for (const z of ZONES) assert.equal(masCercana(z).zone.id, z.id);
  assert.equal(masCercana({ lat: 37.4, lon: -6 }).zone.id, 'sevilla');
  const paris = masCercana({ lat: 48.86, lon: 2.35 });
  assert.ok(paris.km > LEJOS_KM);
  assert.equal(cercanas(zoneById('ceuta')!, 1)[0].id, 'algeciras');
  assert.ok(!cercanas(zoneById('sevilla')!).some((z) => z.id === 'sevilla'));
  assert.equal(sugerencias(null)[0].id, 'madrid');
});

test('trayecto, franja, avisos y resumen: en cualquier ciudad (0.44.0)', () => {
  const t = { ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };
  const c = { ida: '08:00', vuelta: '18:30', minutes: 30 };
  for (const { id } of ZONES) {
    assert.ok(parseTrayecto({ ...t, salida: id, llegada: id }), id);
    assert.ok(parseCommute({ ...c, from: id, to: id }), id);
    assert.ok(parseSpan({ desde: '08:00', hasta: '16:00', zone: id }), id);
    assert.ok(validZone(id), id);
    assert.equal(trayectoInicial(id).salida, id);
  }
  for (const id of ['marte', '', 'toString']) {
    assert.equal(parseTrayecto({ ...t, salida: id, llegada: 'sevilla' }), null);
    assert.equal(parseTrayecto({ ...t, salida: 'sevilla', llegada: id }), null);
    assert.equal(parseCommute({ ...c, from: 'sevilla', to: id }), null);
    assert.equal(parseSpan({ desde: '08:00', hasta: '16:00', zone: id }), null);
    assert.equal(validZone(id), false);
  }
});

test('trayecto: hasta 100 km, y así ninguno mezcla dos horas', () => {
  const c = { ida: '08:00', vuelta: '18:30', minutes: 30 };
  assert.ok(parseCommute({ ...c, from: 'getafe', to: 'madrid' }));
  assert.equal(parseCommute({ ...c, from: 'madrid', to: 'valencia' }), null);
  assert.equal(parseTrayecto({ salida: 'madrid', llegada: 'valencia', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' }), null);
  for (const a of ZONES) {
    for (const b of ZONES) if (cabeTrayecto(a.id, b.id)) assert.equal(a.timezone, b.timezone, `${a.id} - ${b.id}`);
  }
  // Los que ya se podían poner antes de la 0.44.0 siguen valiendo
  for (const a of ZONAS_AREA) for (const b of ZONAS_AREA) assert.ok(cabeTrayecto(a.id, b.id), `${a.id} - ${b.id}`);
});
