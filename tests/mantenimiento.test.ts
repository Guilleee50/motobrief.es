import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/lib/mantenimiento.ts';
import { GUIAS } from '../src/lib/guias-moto.ts';
import { MAX_MOTO } from '../src/lib/sitio.ts';

const HOY = '2026-12-22';
const moto = (km = 12_000, itv: string | null = '2027-08-10', cadena = false) => m.motoNueva('a1', 'Mi moto', HOY, km, itv, cadena);
const limpio = (s: string) => s.replaceAll('\u00a0', ' ');
const estado = (x: m.Moto, id: string, hoy = HOY) => {
  const e = m.estadoTarea(x, x.tareas.find((t) => t.id === id)!, hoy);
  return [e.nivel, limpio(e.texto)];
};
const hecho = (x: m.Moto, id: string, fecha: string, km: number | null) => m.anotarHecho(x, m.hecho(id, fecha, km));
const vence = (x: m.Moto, itv: string) => m.ponerVence(x, 'itv', itv);
const vuelta = (...x: m.Moto[]) => m.leerMotos(m.guardar(x));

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
  const x = hecho(moto(), 'aceite', '2026-06-01', 9000);
  assert.deepEqual(estado(x, 'aceite'), ['bien', 'Quedan 3.000 km o toca el 1 de junio de 2027, lo que llegue antes']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 14_600), 'aceite'), ['pronto', 'Quedan 400 km o toca el 1 de junio de 2027, lo que llegue antes']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 15_300), 'aceite'), ['toca', 'Te has pasado 300 km']);
  assert.deepEqual(estado(m.anotarKm(x, HOY, 15_000), 'aceite'), ['toca', 'Toca ya']);
  assert.deepEqual(estado(hecho(moto(), 'aceite', '2025-12-01', 11_000), 'aceite'), ['toca', 'Tocaba el 1 de diciembre']);
});

test('cuenta la última vez, aunque se apunte antes o después', () => {
  let x = hecho(moto(), 'aceite', '2026-10-01', 11_000);
  x = hecho(x, 'aceite', '2025-10-01', 5000);
  assert.deepEqual(x.historial.map((h) => h[1]), ['2026-10-01', '2025-10-01']);
  assert.match(estado(x, 'aceite')[1], /^Quedan 5\.000 km/);
});

test('presión: cada dos semanas, y avisa poco antes', () => {
  const x = hecho(moto(), 'presion', HOY, null);
  assert.deepEqual(estado(x, 'presion'), ['bien', 'Toca en 14 días']);
  assert.deepEqual(estado(x, 'presion', '2027-01-03'), ['pronto', 'Toca en 2 días']);
  assert.deepEqual(estado(x, 'presion', '2027-01-04'), ['pronto', 'Toca mañana']);
  assert.deepEqual(estado(x, 'presion', '2027-01-05'), ['toca', 'Toca hoy']);
});

test('cadena: si no se lleva, no sale; solo por kilómetros, hacen falta los de la última vez', () => {
  assert.ok(!m.estados(moto(), HOY).some((e) => e.id === 'cadena'));
  assert.equal(estado(moto(1, null, true), 'cadena')[0], 'sin-datos');
  assert.deepEqual(estado(hecho(moto(1, null, true), 'cadena', HOY, null), 'cadena'), ['sin-datos', 'Faltan los kilómetros de la última vez']);
});

test('ITV', () => {
  const e = (itv: string | null) => estado(moto(1, itv), 'itv');
  assert.deepEqual(e('2027-08-10'), ['bien', 'Vale hasta el 10 de agosto de 2027']);
  assert.deepEqual(e('2027-01-10'), ['pronto', 'Caduca en 19 días']);
  assert.deepEqual(e(HOY), ['toca', 'Caduca hoy']);
  assert.deepEqual(e('2026-11-02'), ['toca', 'Caducó el 2 de noviembre']);
  assert.equal(e(null)[0], 'sin-datos');
  const x = m.anotarHecho(moto(), m.hecho('itv', HOY, null), '2028-12-22');
  assert.deepEqual(estado(x, 'itv'), ['bien', 'Vale hasta el 22 de diciembre de 2028']);
  assert.deepEqual(x.historial, [['itv', HOY, null]]);
});

test('ritmo: con dos semanas de lecturas estima los kilómetros de hoy y lo dice', () => {
  let x = m.motoNueva('a', 'x', '2026-11-01', 10_000, null, false);
  assert.equal(m.ritmo(x), null);
  assert.deepEqual(m.kmHoy(x, HOY), { km: 10_000, estimados: false });
  x = m.anotarKm(x, '2026-11-08', 10_140);
  assert.equal(m.ritmo(x), null, 'una semana es poco');
  x = m.anotarKm(x, '2026-12-01', 10_600);
  assert.equal(m.ritmo(x), 20);
  assert.deepEqual(m.kmHoy(x, HOY), { km: 11_020, estimados: true });
  assert.deepEqual(m.kmHoy(x, '2028-12-01'), { km: 13_000, estimados: true }, 'no estima más de 120 días');
  x = hecho(x, 'aceite', '2026-11-01', 10_000);
  assert.match(estado(x, 'aceite')[1], /^Quedan unos 5\.000 km/);
});

test('un número mal puesto se corrige escribiendo el bueno; lo de una tarea nunca borra lecturas', () => {
  let x = m.anotarKm(m.motoNueva('a', 'x', '2026-11-01', 10_000, null, false), '2026-12-01', 106_000);
  assert.deepEqual(hecho(x, 'aceite', '2026-12-10', 10_700).lecturas, x.lecturas);
  x = m.anotarKm(x, '2026-12-02', 10_600);
  assert.deepEqual(x.lecturas, [['2026-11-01', 10_000], ['2026-12-02', 10_600]]);
  assert.deepEqual(m.anotarKm(x, '2026-12-02', 10_500).lecturas.at(-1), ['2026-12-02', 10_500], 'el mismo día');
  assert.deepEqual(hecho(x, 'aceite', '2026-12-20', 10_900).lecturas.at(-1), ['2026-12-20', 10_900]);
});

test('respuesta de arriba', () => {
  const r = (x: m.Moto) => m.respuesta(m.estados(x, HOY));
  assert.equal(r(moto(1, null)).titular, 'Falta lo último');
  assert.deepEqual(r(moto()), { titular: 'Nada pendiente', detalle: 'Falta apuntar el aceite, la revisión y la presión.' });
  let x = hecho(hecho(hecho(moto(), 'aceite', HOY, 12_000), 'revision', HOY, 12_000), 'presion', HOY, null);
  assert.equal(r(x).titular, 'Todo al día');
  x = vence(x, '2027-01-02');
  assert.deepEqual(r(x), { titular: 'Pronto, la ITV', detalle: 'Caduca en 11 días.' });
  x = m.anotarKm(x, HOY, 18_100);
  assert.deepEqual([r(x).titular, limpio(r(x).detalle)], ['Toca el aceite', 'Te has pasado 100 km. Pronto, la ITV.']);
  x = vence(x, '2026-01-02');
  assert.deepEqual(r(x), { titular: 'Tocan 2 cosas', detalle: 'La ITV y el aceite.' });
});

test('guardar y leer: lo mismo; roto o quitado, nada', () => {
  let x = m.anotarHecho(moto(12_000, null, true), m.hecho('itv', HOY, null, 'Badalona', 41.5), '2028-12-22');
  x = m.anadirPropia(m.anadirDeSerie(hecho(x, 'aceite', HOY, 12_000), 'seguro'), 'Reglaje de válvulas', 24_000, null);
  assert.deepEqual(vuelta(x, { ...moto(), id: 'b2' }), [x, { ...moto(), id: 'b2' }]);
  assert.equal(m.guardar([]), m.SIN_MOTO);
  const con = (y: object) => JSON.stringify({ motos: [{ ...x, ...y }] });
  assert.equal(m.leerMotos(con({})).length, 1);
  for (const malo of [null, '', m.SIN_MOTO, '{}', '[]', 'x', con({ lecturas: [] }), con({ nombre: '' }), con({ id: 'A b' }), con({ tareas: [...x.tareas, x.tareas[0]] }),
    con({ historial: [['otra', HOY, 1]] }), con({ tareas: x.tareas.map((t) => ({ ...t, vence: '2027-02-30' })) }), con({ tareas: x.tareas.map((t) => ({ ...t, km: null, tiempo: null })) })]) {
    assert.deepEqual(m.leerMotos(malo), [], String(malo));
  }
});

test('tareas de serie: se añaden y se quitan, y al volver están como estaban', () => {
  assert.equal(new Set(m.CATALOGO.map((c) => c.id)).size, m.CATALOGO.length);
  let x = m.anadirDeSerie(moto(), 'frenos');
  assert.equal(m.anadirDeSerie(x, 'frenos'), x);
  assert.ok(!m.porAnadir(x).some((c) => c.id === 'frenos'));
  x = { ...x, tareas: x.tareas.map((t) => (t.id === 'frenos' ? { ...t, tiempo: 12 } : t)) };
  x = hecho(x, 'frenos', HOY, null);
  assert.deepEqual(estado(x, 'frenos'), ['bien', 'Toca el 22 de diciembre de 2027']);
  x = m.quitarTarea(x, 'frenos');
  assert.ok(!m.estados(x, HOY).some((e) => e.id === 'frenos') && m.porAnadir(x).some((c) => c.id === 'frenos'));
  x = m.anadirDeSerie(vuelta(x)[0], 'frenos');
  assert.deepEqual(estado(x, 'frenos'), ['bien', 'Toca el 22 de diciembre de 2027']);
  for (const c of m.CATALOGO) x = m.anadirDeSerie(x, c.id);
  assert.deepEqual(m.porAnadir(x), []);
  assert.deepEqual(vuelta(x), [x]);
  assert.match(m.respuesta(m.estados(x, HOY)).detalle, /, .*, .* y \d+ más\.$/);
});

test('tareas propias: sin repetir id, y el historial conserva su nombre', () => {
  let x = m.anadirPropia(m.anadirPropia(moto(), 'Válvulas', 24_000, null), 'Horquilla', null, 24);
  x = hecho(x, 'p1', HOY, 12_000);
  assert.deepEqual(estado(x, 'p1'), ['bien', 'Quedan 24.000 km']);
  x = m.quitarTarea(m.quitarTarea(x, 'p1'), 'p2');
  assert.deepEqual(x.tareas.filter((t) => t.nombre).map((t) => [t.id, t.fuera]), [['p1', true]]);
  assert.equal(m.anadirPropia(x, 'Otra', 1, null).tareas.at(-1)!.id, 'p2');
  assert.deepEqual(vuelta(x), [x]);
  x = m.borrarHecho(x, x.historial[0]);
  assert.deepEqual([x.historial, x.tareas.filter((t) => t.nombre)], [[], []]);
  const toca = m.anotarKm(hecho(m.anadirPropia(moto(1), 'Válvulas', 10, null), 'p1', HOY, 1), HOY, 50);
  assert.equal(m.respuesta(m.estados(toca, HOY)).titular, 'Toca «Válvulas»');
});

test('seguro, impuesto y bujías: cada uno con sus palabras', () => {
  let x = m.anadirDeSerie(m.anadirDeSerie(moto(), 'seguro'), 'impuesto');
  assert.equal(estado(x, 'seguro')[0], 'sin-datos');
  x = m.ponerVence(m.ponerVence(x, 'seguro', '2026-12-20'), 'impuesto', '2027-05-31');
  assert.deepEqual([estado(x, 'seguro'), estado(x, 'impuesto')], [['toca', 'Venció el 20 de diciembre'], ['bien', 'Se paga antes del 31 de mayo de 2027']]);
  const b = m.anotarKm(hecho(m.anadirDeSerie(moto(1), 'bujias'), 'bujias', HOY, 1), HOY, 20_000);
  assert.equal(m.respuesta(m.estados(b, HOY)).titular, 'Tocan las bujías');
});

test('precios y gasto por año', () => {
  for (const [t, n] of [['45', 45], ['45,50 €', 45.5], ['1.250', 1250], ['12.5', 12.5], ['1.250,75', 1250.75]] as const) assert.equal(m.leerEuros(t), n, t);
  for (const t of ['', '0', '-3', 'x', '1,234,5', '30000']) assert.equal(m.leerEuros(t), null, t);
  let x = moto();
  for (const [f, e] of [['2026-03-01', 45.5], ['2026-05-01', 0.1], ['2026-06-01', 0.2], ['2025-01-01', 1200], ['2024-01-01', null]] as const) x = m.anotarHecho(x, m.hecho('aceite', f, 1, '', e));
  assert.deepEqual(m.gastos(x), [['2026', 45.8], ['2025', 1200]]);
  assert.deepEqual([m.euros(45.8), m.euros(1200)].map(limpio), ['45,80 €', '1.200 €']);
});

test('guías: una por cada tarea que la pide, y ninguna suelta', () => {
  const pedidas = m.CATALOGO.map((c) => c.guia).filter(Boolean);
  assert.deepEqual(pedidas.toSorted(), GUIAS.map((g) => g.id).toSorted());
  for (const g of GUIAS) assert.ok(g.pasos.length >= 3 && g.ojo, g.id);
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
  assert.deepEqual(vuelta(x), [x]);
  const d = (id: string, f: m.Ficha = ficha) => m.datosDe(id, f).map(limpio);
  assert.deepEqual(d('presion'), ['Solo: delante 2,5, detrás 2,9 bar', 'Con pasajero: delante 2,5, detrás 3 bar']);
  assert.deepEqual(d('presion', { solo: [2, 2.25] }), ['Delante 2, detrás 2,25 bar']);
  assert.deepEqual(d('aceite'), ['10W-40 · 1,1 litros']);
  assert.deepEqual(d('cadena'), ['Holgura: 25-35 mm']);
  assert.deepEqual([d('revision'), d('itv'), d('presion', {}), d('aceite', {})], [[], [], [], []]);
  const roto = JSON.stringify({ motos: [{ ...x, ficha: { ...ficha, solo: [2.5, 99], aceite: 'x'.repeat(25), litros: '1' } }] });
  assert.deepEqual(m.leerMotos(roto)[0].ficha, { pasajero: [2.5, 3], cadena: '25-35 mm', delante: '110/70-17' });
  const { ficha: _, ...sin } = x;
  assert.deepEqual(m.leerMotos(JSON.stringify({ motos: [sin] }))[0].ficha, {});
});

test('el historial no crece sin fin y nunca pierde lo último de cada tarea', () => {
  let x = hecho(moto(999_999), 'aceite', '2020-01-01', 1000);
  for (let i = 0; i < 200; i++) x = hecho(x, 'presion', m.sumar('2020-02-01', i, 'semanas'), 999_999);
  const [y] = vuelta(x);
  assert.equal(y.historial.length, m.MAX_HISTORIAL);
  assert.deepEqual(y.historial.at(-1), ['aceite', '2020-01-01', 1000]);
});

test('lo peor que se puede guardar cabe, y no se pierde lo último de cada tarea', () => {
  let x = moto(999_999);
  for (const c of m.CATALOGO) x = m.anadirDeSerie(x, c.id);
  while (m.cabenPropias(x)) x = m.anadirPropia(x, 'ñ'.repeat(m.MAX_NOMBRE), 100_000, 120);
  for (const k of m.TEXTOS) x.ficha[k] = 'x'.repeat(m.MAX_TEXTO);
  for (let i = 0; i < 12; i++) x.lecturas.unshift(['2026-01-01', 100_000]);
  x = { ...x, lecturas: x.lecturas.slice(-12) };
  for (let i = 0; i < 3; i++) for (const t of x.tareas) x = m.anotarHecho(x, m.hecho(t.id, `202${i}-01-01`, 999_999, 'n'.repeat(m.MAX_NOTA), 12345.67));
  const s = m.guardar(['a', 'b', 'c', 'd'].map((id) => ({ ...x, id })));
  assert.ok(s.length <= MAX_MOTO, String(s.length));
  for (const y of m.leerMotos(s)) assert.equal(new Set(y.historial.filter((h) => h[1] === '2022-01-01').map((h) => h[0])).size, x.tareas.length);
  assert.equal(m.leerMotos(s).length, 4);
});
