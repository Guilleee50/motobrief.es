import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb } from '../api/db.ts';
import { handler } from '../api/server.ts';
import { cambiarQuedada, crearQuedada, limpiarQuedadas, MAX_DIA, verQuedada } from '../api/quedadas.ts';
import { nowInZone } from '../src/lib/commute.ts';
import {
  caminoQuedada,
  CODIGO_RE,
  conMia,
  cuando,
  horario,
  horasDe,
  leerDatos,
  leerMias,
  leerQuedada,
  MAX_GUARDADO,
  MAX_MIAS,
  previsionQuedada,
  proxima,
  sumarDias,
  textoCambio,
  textoCompartir,
  titulo,
  type Mia,
  type Quedada,
} from '../src/lib/quedadas.ts';
import type { HoraRuta } from '../src/lib/rutas.ts';
import type { HourStatus } from '../src/lib/rules.ts';

const HOY = '2026-12-23'; // miércoles
const base = { ruta: 'montseny', dia: '2026-12-26', salida: '09:30', vuelta: '14:00' };

test('quedadas: solo se acepta una ruta conocida, un día de hoy a 60 y la vuelta después de la salida', () => {
  assert.deepEqual(leerDatos(base, HOY), base);
  assert.deepEqual(leerDatos({ ...base, dia: HOY }, HOY), { ...base, dia: HOY }, 'hoy vale');
  assert.ok(leerDatos({ ...base, dia: sumarDias(HOY, 60) }, HOY));
  for (const malo of [
    { ...base, ruta: 'luna' },
    { ...base, ruta: '<script>' },
    { ...base, dia: '2026-12-22' },
    { ...base, dia: sumarDias(HOY, 61) },
    { ...base, dia: '2027-02-30' },
    { ...base, dia: '26/12/2026' },
    { ...base, salida: '9:30' },
    { ...base, salida: '24:00' },
    { ...base, vuelta: '09:30' },
    { ...base, vuelta: '09:59' },
    { ...base, salida: 930 },
    { ruta: 'montseny', dia: '2026-12-26' },
    null,
    'montseny',
  ]) {
    assert.equal(leerDatos(malo, HOY), null, JSON.stringify(malo));
  }
  assert.ok(leerDatos({ ...base, vuelta: '10:00' }, HOY), 'media hora justa vale');
  // Lo que sobre se ignora: ni nombres ni texto libre llegan a la base de datos
  assert.deepEqual(leerDatos({ ...base, nombre: 'Hola', nota: 'https://malo' }, HOY), base);
});

test('quedadas: textos', () => {
  assert.equal(cuando(HOY, HOY), 'hoy');
  assert.equal(cuando('2026-12-24', HOY), 'mañana');
  assert.equal(cuando('2026-12-26', HOY), 'sábado 26');
  assert.equal(cuando('2027-01-10', HOY), 'domingo 10 de enero');
  assert.equal(titulo(base, HOY), 'Montseny, sábado 26');
  assert.equal(horario(base), 'Salida a las 9:30, vuelta a las 14:00');
  assert.equal(horario({ salida: '01:00', vuelta: '03:00' }), 'Salida a la 1:00, vuelta a las 3:00');
  const q: Quedada = { codigo: 'ABCDEFGHJK', ...base, cancelada: false, antes: null, cambiada: null };
  assert.equal(textoCambio(q, HOY), null);
  assert.equal(textoCambio({ ...q, antes: { ...base, dia: '2026-12-25', salida: '10:00' } }, HOY), 'Antes era viernes 25, de 10:00 a 14:00.');
  assert.equal(textoCambio({ ...q, antes: { ...base, ruta: 'garraf' } }, HOY), 'Antes era en Garraf.');
  assert.equal(
    textoCompartir(q, HOY, 'https://diademoto.com/q/ABCDEFGHJK'),
    'Quedada en moto: Montseny (95 km), sábado 26 de diciembre. Salida a las 9:30, vuelta a las 14:00. Mira la previsión: https://diademoto.com/q/ABCDEFGHJK',
  );
});

test('quedadas: lo que llega de la API o del navegador, sin fiarse', () => {
  const q = { codigo: 'ABCDEFGHJK', ...base, cancelada: false, antes: null, cambiada: null };
  assert.deepEqual(leerQuedada(q), q);
  assert.deepEqual(leerQuedada({ ...q, dia: '2020-01-01' })?.dia, '2020-01-01', 'una pasada se puede leer (de lo guardado)');
  assert.equal(leerQuedada({ ...q, codigo: 'abcdefghjk' }), null);
  assert.equal(leerQuedada({ ...q, codigo: 'ABCDEFGHJI' }), null, 'la I no está en el alfabeto');
  assert.equal(leerQuedada({ ...q, ruta: 'x' }), null);
  assert.equal(leerQuedada({ ...q, antes: { ruta: 'x' } }), null);
});

const mia = (codigo: string, dia: string, salida = '09:00', clave?: string): Mia => ({
  codigo,
  ...(clave ? { clave } : {}),
  q: { codigo, ...base, dia, salida, cancelada: false, antes: null, cambiada: null },
});

test('quedadas: lo guardado cabe en lo que sincroniza la cuenta', async () => {
  const { maximo, MOVE_KEYS } = await import('../src/lib/sitio.ts');
  assert.ok((MOVE_KEYS as readonly string[]).includes('dm-quedadas'));
  assert.equal(maximo('dm-quedadas'), MAX_GUARDADO);
});

test('quedadas: tus quedadas, ordenadas, sin las pasadas y sin perder la clave', () => {
  const clave = 'k'.repeat(43);
  let xs = conMia([], mia('BBBBBBBBBB', '2026-12-27'), HOY);
  xs = conMia(xs, mia('AAAAAAAAAA', '2026-12-26', '09:00', clave), HOY);
  xs = conMia(xs, mia('CCCCCCCCCC', '2026-12-20'), HOY);
  assert.deepEqual(xs.map((m) => m.codigo), ['AAAAAAAAAA', 'BBBBBBBBBB'], 'la del 20 ya pasó');
  // Al volver a abrirla (sin clave, p. ej. desde el enlace) se queda la clave
  xs = conMia(xs, mia('AAAAAAAAAA', '2026-12-28'), HOY);
  assert.deepEqual(xs.map((m) => [m.codigo, m.clave]), [['BBBBBBBBBB', undefined], ['AAAAAAAAAA', clave]]);
  assert.deepEqual(leerMias(JSON.stringify(xs)), xs);
  assert.deepEqual(leerMias('{"x":1}'), []);
  assert.deepEqual(leerMias('no es json'), []);
  assert.deepEqual(leerMias(JSON.stringify([{ codigo: 'AAAAAAAAAA', clave: 'corta', q: xs[1].q }]))[0].clave, undefined);

  let muchas: Mia[] = [];
  for (let i = 0; i < 30; i++) muchas = conMia(muchas, mia(`${'D'.repeat(8)}${'23456789ABCDEFGHJKMNPQRSTVWXYZ'[i]}2`, sumarDias(HOY, i), '09:00', clave), HOY);
  assert.equal(muchas.length, MAX_MIAS, 'se quedan las más próximas');
  assert.ok(JSON.stringify(muchas).length <= MAX_GUARDADO, 'y caben en lo que se sincroniza');
});

test('quedadas: la próxima para la portada (no las canceladas ni las ya acabadas)', () => {
  const xs = [mia('AAAAAAAAAA', HOY, '08:00'), mia('BBBBBBBBBB', '2026-12-26')];
  assert.equal(proxima(xs, `${HOY}T10:00`)?.codigo, 'AAAAAAAAAA', 'vuelve a las 14:00: aún cuenta');
  assert.equal(proxima(xs, `${HOY}T15:00`)?.codigo, 'BBBBBBBBBB');
  xs[1].q.cancelada = true;
  assert.equal(proxima(xs, `${HOY}T15:00`), null);
});

function hora(time: string, extra: Partial<HoraRuta> = {}): HoraRuta {
  return { time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC: 8, cold: false, tempMax: 12, ...extra };
}
const dia = (d: string, cambia: Record<number, Partial<HoraRuta>> = {}) =>
  Array.from({ length: 24 }, (_, h) => hora(`${d}T${String(h).padStart(2, '0')}:00`, cambia[h]));

test('quedadas: la previsión de la ruta a las horas de la quedada', () => {
  assert.deepEqual(horasDe(base), ['09:00', '10:00', '11:00', '12:00', '13:00']);
  const seco = previsionQuedada(base, dia('2026-12-26'), `${HOY}T12:00`);
  assert.equal(seco.tipo, 'ok');
  if (seco.tipo !== 'ok') return;
  assert.equal(seco.nota, 'buena');
  assert.equal(seco.motivo, 'Seco y sin rachas.');
  assert.equal(seco.temperaturas, 'De 8° a 12°');
  assert.equal(seco.horas.length, 5);
  assert.equal(seco.orientativo, true, 'a 3 días, orientativo');
  assert.equal(seco.deNoche, false);

  // Llueve a las 15, cuando ya han vuelto: no cuenta. A las 12, sí
  const tarde = previsionQuedada(base, dia('2026-12-26', { 15: { level: 'rain', rainMm: 2 } }), `${HOY}T12:00`);
  assert.equal(tarde.tipo === 'ok' && tarde.nota, 'buena');
  const lluvia = previsionQuedada(base, dia('2026-12-26', { 12: { level: 'rain', rainMm: 2 } }), `${HOY}T12:00`);
  assert.ok(lluvia.tipo === 'ok' && lluvia.nota === 'mala' && lluvia.horas[3].texto === 'Llueve');
  const rachas = previsionQuedada(base, dia('2026-12-26', { 10: { wind: 'gusts', gustKmh: 50 } }), `${HOY}T12:00`);
  assert.ok(rachas.tipo === 'ok' && rachas.nota === 'regular');

  // Vuelta a las 19:00 en diciembre: de noche
  const noche = previsionQuedada({ ...base, vuelta: '19:00' }, dia('2026-12-26'), `${HOY}T12:00`);
  assert.ok(noche.tipo === 'ok' && noche.deNoche && /^17:/.test(noche.puesta));

  assert.deepEqual(previsionQuedada({ ...base, dia: '2027-01-02' }, [], `${HOY}T12:00`), { tipo: 'pronto', sale: '2026-12-29' });
  assert.deepEqual(previsionQuedada(base, dia('2026-12-25'), `${HOY}T12:00`), { tipo: 'sin-datos' });
  assert.deepEqual(previsionQuedada({ ...base, dia: HOY }, dia(HOY), `${HOY}T14:00`), { tipo: 'pasada' });
  assert.equal(previsionQuedada({ ...base, dia: HOY }, dia(HOY), `${HOY}T13:59`).tipo, 'ok', 'hasta la vuelta, sigue');
});

test('quedadas: tu camino hasta la salida, con la previsión de tu zona', () => {
  const porHora = new Map<string, HourStatus>(dia('2026-12-24', { 8: { level: 'rain', rainMm: 1.2 } }).map((h) => [h.time, h]));
  const q = { ...base, dia: '2026-12-24' };
  const llueve = caminoQuedada(q, porHora, 60, HOY);
  assert.deepEqual(llueve, { tipo: 'ok', label: 'Llueve', detail: '1,2 mm', extra: [], desde: '8:30' });
  assert.deepEqual(caminoQuedada({ ...q, salida: '10:00' }, porHora, 30, HOY), { tipo: 'ok', label: 'Seco', detail: '', extra: [], desde: '9:30' });
  assert.deepEqual(caminoQuedada({ ...base, dia: '2026-12-25' }, porHora, 60, HOY), { tipo: 'sin-datos' });
  assert.deepEqual(caminoQuedada({ ...base, dia: '2026-12-28' }, porHora, 60, HOY), { tipo: 'pronto', sale: '2026-12-26' });
});

// ── API ──

const hoyMadrid = () => nowInZone('Europe/Madrid').slice(0, 10);

test('API: crear, ver y cambiar con la clave; la clave no se guarda en claro', () => {
  const db = openDb(':memory:');
  const datos = { ...base, dia: sumarDias(hoyMadrid(), 2) };
  const { quedada, clave } = crearQuedada(db, datos);
  assert.match(quedada.codigo, CODIGO_RE);
  assert.match(clave, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(verQuedada(db, quedada.codigo), { ...quedada, cancelada: false, antes: null, cambiada: null });
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM quedadas').all()).includes(clave));

  assert.equal(cambiarQuedada(db, quedada.codigo, 'x'.repeat(43), { cancelada: true }), 'clave');
  assert.equal(cambiarQuedada(db, 'ZZZZZZZZZZ', clave, { cancelada: true }), 'no');
  const movida = cambiarQuedada(db, quedada.codigo, clave, { datos: { ...datos, salida: '10:00' } });
  assert.ok(typeof movida === 'object' && movida.salida === '10:00' && movida.antes?.salida === '09:30' && movida.cambiada);
  // Cambiar a lo mismo no borra el «antes»
  const igual = cambiarQuedada(db, quedada.codigo, clave, { datos: { ...datos, salida: '10:00' } });
  assert.ok(typeof igual === 'object' && igual.antes?.salida === '09:30');
  const cancelada = cambiarQuedada(db, quedada.codigo, clave, { cancelada: true });
  assert.ok(typeof cancelada === 'object' && cancelada.cancelada);
});

test('API: se borran las de días pasados', () => {
  const db = openDb(':memory:');
  const hoy = hoyMadrid();
  const a = crearQuedada(db, { ...base, dia: hoy }).quedada;
  const b = crearQuedada(db, { ...base, dia: sumarDias(hoy, 1) }).quedada;
  assert.equal(limpiarQuedadas(db, hoy), 0, 'la de hoy se queda');
  assert.equal(limpiarQuedadas(db, sumarDias(hoy, 1)), 1, 'al día siguiente, fuera');
  assert.equal(verQuedada(db, a.codigo), null);
  assert.ok(verQuedada(db, b.codigo));
});

async function web(t: TestContext) {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/quedadas`;
  const post = (ruta: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url + ruta, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '203.0.113.7', ...headers },
      body: JSON.stringify(body),
    });
  return { db, post, ver: (ruta: string) => fetch(url + ruta) };
}

test('HTTP: crear, verla cualquiera y cambiarla solo con la clave', async (t) => {
  const { post, ver } = await web(t);
  const datos = { ...base, dia: sumarDias(hoyMadrid(), 3) };
  assert.equal((await post('', { ...datos, ruta: 'luna' })).status, 400);
  assert.equal((await post('', datos, { 'sec-fetch-site': 'cross-site' })).status, 400, 'desde otra web, no');
  const r = await post('', datos);
  assert.equal(r.status, 200);
  const { quedada, clave } = (await r.json()) as { quedada: Quedada; clave: string };

  const vista = await ver(`/${quedada.codigo}`);
  assert.equal(vista.status, 200);
  assert.equal(vista.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await vista.json(), quedada);
  assert.equal((await ver('/ZZZZZZZZZZ')).status, 404);
  assert.equal((await ver('/abcdefghjk')).status, 404);
  assert.equal((await ver('/ABCDEFGHJK/x')).status, 404);

  assert.equal((await post(`/${quedada.codigo}`, { clave: 'x'.repeat(43), cancelada: true })).status, 403);
  assert.equal((await post(`/${quedada.codigo}`, { clave, ...datos, dia: '2020-01-01' })).status, 400);
  const cambio = await post(`/${quedada.codigo}`, { clave, ...datos, ruta: 'garraf' });
  assert.equal(cambio.status, 200);
  assert.equal(((await cambio.json()) as Quedada).antes?.ruta, 'montseny');
  const cancelar = await post(`/${quedada.codigo}`, { clave, cancelada: true });
  assert.equal(((await cancelar.json()) as Quedada).cancelada, true);
  const recuperar = await post(`/${quedada.codigo}`, { clave, cancelada: false });
  assert.equal(((await recuperar.json()) as Quedada).cancelada, false);
});

test('HTTP: topes de quedadas nuevas, por conexión y en total', async (t) => {
  const { db, post } = await web(t);
  const datos = { ...base, dia: sumarDias(hoyMadrid(), 1) };
  for (let i = 0; i < 20; i++) assert.equal((await post('', datos)).status, 200);
  assert.equal((await post('', datos)).status, 403, 'la 21 desde la misma conexión');
  assert.equal((await post('', datos, { 'cf-connecting-ip': '198.51.100.2' })).status, 200, 'otra conexión, sí');
  const n = db.prepare('SELECT count(*) AS n FROM quedadas').get() as { n: number };
  for (let i = n.n; i < MAX_DIA; i++) crearQuedada(db, datos);
  assert.equal((await post('', datos, { 'cf-connecting-ip': '198.51.100.3' })).status, 403, 'tope del día en total');
});

test('quedadas: en la lista, cuánto falta, si cambió sin verlo y la previsión en una línea', async () => {
  const { falta, cambiadaSinVer, lineaPrevision } = await import('../src/lib/quedadas.ts');
  assert.equal(falta({ ...base, dia: HOY }, `${HOY}T09:00`), 'en 30 min');
  assert.equal(falta({ ...base, dia: HOY }, `${HOY}T07:10`), 'en 2 h');
  assert.equal(falta({ ...base, dia: HOY }, `${HOY}T11:00`), 'en marcha');
  assert.equal(falta({ ...base, dia: HOY }, `${HOY}T14:00`), 'ya pasó');
  assert.equal(falta({ ...base, dia: '2026-12-24' }, `${HOY}T20:00`), 'mañana');
  assert.equal(falta(base, `${HOY}T20:00`), 'en 3 días');

  const q: Quedada = { codigo: 'AAAAAAAAAA', ...base, cancelada: false, antes: { ...base, salida: '10:00' }, cambiada: '2026-12-23T10:00:00.000Z' };
  assert.equal(cambiadaSinVer({ codigo: q.codigo, q, visto: null }), true, 'la viste antes del cambio');
  assert.equal(cambiadaSinVer({ codigo: q.codigo, q, visto: q.cambiada }), false, 'ya la viste cambiada');
  assert.equal(cambiadaSinVer({ codigo: q.codigo, q }), false, 'nunca abierta aquí (p. ej. de la cuenta): no se sabe');
  assert.equal(cambiadaSinVer({ codigo: q.codigo, q: { ...q, cancelada: true }, visto: null }), false, 'cancelada ya lo dice');

  // `visto` se guarda y no se pierde al actualizarla desde la lista (sin `visto`)
  let xs = conMia([], { codigo: q.codigo, q, visto: q.cambiada }, HOY);
  xs = conMia(xs, { codigo: q.codigo, q: { ...q, cambiada: '2026-12-23T11:00:00.000Z' } }, HOY);
  assert.equal(xs[0].visto, q.cambiada);
  assert.deepEqual(leerMias(JSON.stringify(xs)), xs);

  assert.deepEqual(lineaPrevision({ tipo: 'pronto', sale: '2026-12-26' }, HOY), { texto: 'La previsión sale el sábado 26', nota: null });
  assert.equal(lineaPrevision({ tipo: 'pasada' }, HOY), null);
});
