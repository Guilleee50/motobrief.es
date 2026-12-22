import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/lib/mantenimiento.ts';
import { MAX_MOTO } from '../src/lib/sitio.ts';

const HOY = '2026-12-22';
const moto = (km = 12_000, itv: string | null = '2027-08-10', cadena = false) => m.motoNueva(HOY, km, itv, cadena);
const limpio = (s: string) => s.replaceAll('\u00a0', ' ');
const estado = (x: m.Moto, id: m.IdTarea, hoy = HOY) => {
  const e = m.estadoTarea(x, id, hoy)!;
  return [e.nivel, limpio(e.texto)];
};

test('kilómetros escritos a mano', () => {
  for (const [t, n] of [['12.500', 12500], ['12500 km', 12500], [' 12 500 ', 12500], ['0', 0]] as const) assert.equal(m.leerKm(t), n);
  for (const t of ['', 'x', '-5', '12,5', '1000000', '1e3']) assert.equal(m.leerKm(t), null, t);
});

test('sumar: meses con final de mes y bisiesto, y semanas', () => {
  assert.equal(m.sumar('2027-01-31', 1, 'meses'), '2027-02-28');
  assert.equal(m.sumar('2027-01-31', 13, 'meses'), '2028-02-29');
  assert.equal(m.sumar('2026-12-22', 24, 'meses'), '2028-12-22');
  assert.equal(m.sumar('2026-12-22', 2, 'semanas'), '2027-01-05');
  assert.equal(m.sumar('2026-03-28', 1, 'semanas'), '2026-04-04', 'cambio de hora');
});

test('fechas: solo las que existen', () => {
  assert.ok(m.esFecha('2028-02-29'));
  for (const f of ['2027-02-29', '2027-13-01', '', null, '22/12/2026', '0027-01-01']) assert.equal(m.esFecha(f), false, String(f));
});

test('aceite: por kilómetros o por tiempo, lo que llegue antes', () => {
  const x = m.anotarHecho(moto(), 'aceite', '2026-06-01', 9000);
  assert.deepEqual(estado(x, 'aceite'), ['bien', 'Quedan 3.000 km o toca el 1 de junio de 2027, lo que llegue antes']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 14_600), 'aceite'), ['pronto', 'Quedan 400 km o toca el 1 de junio de 2027, lo que llegue antes']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 15_300), 'aceite'), ['toca', 'Te has pasado 300 km']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 15_000), 'aceite'), ['toca', 'Toca ya']);
  assert.deepEqual(estado(m.anotarHecho(moto(), 'aceite', '2025-12-01', 11_000), 'aceite'), ['toca', 'Tocaba el 1 de diciembre']);
});

test('cuenta la última vez, aunque se apunte antes o después', () => {
  let x = m.anotarHecho(moto(), 'aceite', '2026-10-01', 11_000);
  x = m.anotarHecho(x, 'aceite', '2025-10-01', 5000);
  assert.deepEqual(x.historial.map((h) => h[1]), ['2026-10-01', '2025-10-01']);
  assert.match(estado(x, 'aceite')[1], /^Quedan 5\.000 km/);
});

test('presión: cada dos semanas, y avisa poco antes', () => {
  const x = m.anotarHecho(moto(), 'presion', HOY, null);
  assert.deepEqual(estado(x, 'presion'), ['bien', 'Toca en 14 días']);
  assert.deepEqual(estado(x, 'presion', '2027-01-03'), ['pronto', 'Toca en 2 días']);
  assert.deepEqual(estado(x, 'presion', '2027-01-04'), ['pronto', 'Toca mañana']);
  assert.deepEqual(estado(x, 'presion', '2027-01-05'), ['toca', 'Toca hoy']);
});

test('cadena: si no se lleva, no sale; solo por kilómetros, hacen falta los de la última vez', () => {
  assert.equal(m.estadoTarea(moto(), 'cadena', HOY), null);
  assert.equal(estado(moto(1, null, true), 'cadena')[0], 'sin-datos');
  assert.deepEqual(estado(m.anotarHecho(moto(1, null, true), 'cadena', HOY, null), 'cadena'), ['sin-datos', 'Faltan los kilómetros de la última vez']);
});

test('ITV', () => {
  const e = (itv: string | null) => [m.estadoItv(moto(1, itv), HOY).nivel, m.estadoItv(moto(1, itv), HOY).texto];
  assert.deepEqual(e('2027-08-10'), ['bien', 'Vale hasta el 10 de agosto de 2027']);
  assert.deepEqual(e('2027-01-10'), ['pronto', 'Caduca en 19 días']);
  assert.deepEqual(e(HOY), ['toca', 'Caduca hoy']);
  assert.deepEqual(e('2026-11-02'), ['toca', 'Caducó el 2 de noviembre']);
  assert.equal(e(null)[0], 'sin-datos');
  const x = m.anotarItv(moto(), HOY, '2028-12-22');
  assert.equal(x.itv, '2028-12-22');
  assert.deepEqual(x.historial, [['itv', HOY, null]]);
});

test('ritmo: con dos semanas de lecturas estima los kilómetros de hoy y lo dice', () => {
  let x = m.motoNueva('2026-11-01', 10_000, null, false);
  assert.equal(m.ritmo(x), null);
  assert.deepEqual(m.kmHoy(x, HOY), { km: 10_000, estimados: false });
  x = m.anotarKm(x, '2026-11-08', 10_140);
  assert.equal(m.ritmo(x), null, 'una semana es poco');
  x = m.anotarKm(x, '2026-12-01', 10_600);
  assert.equal(m.ritmo(x), 20);
  assert.deepEqual(m.kmHoy(x, HOY), { km: 11_020, estimados: true });
  assert.deepEqual(m.kmHoy(x, '2028-12-01'), { km: 13_000, estimados: true }, 'no estima más de 120 días');
  x = m.anotarHecho(x, 'aceite', '2026-11-01', 10_000);
  assert.match(estado(x, 'aceite')[1], /^Quedan unos 5\.000 km/);
});

test('un número mal puesto se corrige escribiendo el bueno; lo de una tarea nunca borra lecturas', () => {
  let x = m.anotarKm(m.motoNueva('2026-11-01', 10_000, null, false), '2026-12-01', 106_000);
  assert.deepEqual(m.anotarHecho(x, 'aceite', '2026-12-10', 10_700).lecturas, x.lecturas);
  x = m.anotarKm(x, '2026-12-02', 10_600);
  assert.deepEqual(x.lecturas, [['2026-11-01', 10_000], ['2026-12-02', 10_600]]);
  assert.deepEqual(m.anotarKm(x, '2026-12-02', 10_500).lecturas.at(-1), ['2026-12-02', 10_500], 'el mismo día');
  assert.deepEqual(m.anotarHecho(x, 'aceite', '2026-12-20', 10_900).lecturas.at(-1), ['2026-12-20', 10_900]);
});

test('respuesta de arriba', () => {
  const r = (x: m.Moto) => m.respuesta(m.estados(x, HOY));
  assert.equal(r(moto(1, null)).titular, 'Falta lo último');
  assert.deepEqual(r(moto()), { titular: 'Nada pendiente', detalle: 'Falta apuntar el aceite, la revisión y la presión.' });
  let x = m.anotarHecho(m.anotarHecho(m.anotarHecho(moto(), 'aceite', HOY, 12_000), 'revision', HOY, 12_000), 'presion', HOY, null);
  assert.equal(r(x).titular, 'Todo al día');
  x = { ...x, itv: '2027-01-02' };
  assert.deepEqual(r(x), { titular: 'Pronto, la ITV', detalle: 'Caduca en 11 días.' });
  x = m.anotarKm(x, HOY, 18_100);
  assert.deepEqual([r(x).titular, limpio(r(x).detalle)], ['Toca el aceite', 'Te has pasado 100 km. Pronto, la ITV.']);
  x = { ...x, itv: '2026-01-02' };
  assert.deepEqual(r(x), { titular: 'Tocan 2 cosas', detalle: 'La ITV y el aceite.' });
});

test('guardar y leer: lo mismo; roto o quitado, null', () => {
  const x = m.anotarItv(m.anotarHecho(moto(12_000, null, true), 'aceite', HOY, 12_000), HOY, '2028-12-22');
  assert.deepEqual(m.leerMoto(m.guardar(x)), x);
  for (const malo of [null, '', m.SIN_MOTO, '{}', '[]', 'x', JSON.stringify({ ...x, itv: '2027-02-30' }), JSON.stringify({ ...x, lecturas: [] }),
    JSON.stringify({ ...x, historial: [['otra', HOY, 1]] }), JSON.stringify({ ...x, cada: { ...x.cada, aceite: { km: null, tiempo: null } } })]) {
    assert.equal(m.leerMoto(malo), null, String(malo));
  }
});

test('presión escrita a mano: bar o psi, y nada imposible', () => {
  for (const [t, n] of [['2,5', 2.5], ['2.25 bar', 2.25], ['36', 2.48], ['42 psi', 2.9], [' 3 ', 3]] as const) assert.equal(m.leerPresion(t), n, t);
  for (const t of ['', 'x', '0,5', '7', '250', '-2', '2,5,1']) assert.equal(m.leerPresion(t), null, t);
  assert.equal(m.leerLitros('1,1 l'), 1.1);
  for (const t of ['', '0', '11', 'dos']) assert.equal(m.leerLitros(t), null, t);
});

test('ficha: cada dato, con su tarea; un dato roto no tira los demás ni la moto', () => {
  const ficha: m.Ficha = { solo: [2.5, 2.9], pasajero: [2.5, 3], aceite: '10W-40', litros: 1.1, cadena: '25-35 mm', delante: '110/70-17' };
  const x = { ...moto(), ficha };
  assert.deepEqual(m.leerMoto(m.guardar(x)), x);
  const d = (id: m.IdTarea | 'itv', f = ficha) => m.datosDe(id, f).map(limpio);
  assert.deepEqual(d('presion'), ['Solo: delante 2,5, detrás 2,9 bar', 'Con pasajero: delante 2,5, detrás 3 bar']);
  assert.deepEqual(d('presion', { solo: [2, 2.25] }), ['Delante 2, detrás 2,25 bar']);
  assert.deepEqual(d('aceite'), ['10W-40 · 1,1 litros']);
  assert.deepEqual(d('cadena'), ['Holgura: 25-35 mm']);
  assert.deepEqual([d('revision'), d('itv'), d('presion', {}), d('aceite', {})], [[], [], [], []]);
  const roto = JSON.stringify({ ...x, ficha: { ...ficha, solo: [2.5, 99], aceite: 'x'.repeat(25), litros: '1' } });
  assert.deepEqual(m.leerMoto(roto)!.ficha, { pasajero: [2.5, 3], cadena: '25-35 mm', delante: '110/70-17' });
  const { ficha: _, ...sin } = x;
  assert.deepEqual(m.leerMoto(JSON.stringify(sin))!.ficha, {}, 'guardada antes de la ficha');
});

test('el historial no crece sin fin y nunca pierde lo último de cada tarea', () => {
  let x = m.anotarHecho(moto(999_999), 'aceite', '2020-01-01', 1000);
  for (let i = 0; i < 200; i++) x = m.anotarHecho(x, 'presion', m.sumar('2020-02-01', i, 'semanas'), 999_999);
  const s = m.guardar(x);
  assert.ok(s.length <= MAX_MOTO, String(s.length));
  const y = m.leerMoto(s)!;
  assert.equal(y.historial.length, m.MAX_HISTORIAL);
  assert.deepEqual(y.historial.at(-1), ['aceite', '2020-01-01', 1000]);
});
