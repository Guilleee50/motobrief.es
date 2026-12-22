import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, createECDH } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { horaMotoValida, mensajeMoto, pendientes, type Avisado } from '../src/lib/avisos-moto.ts';
import { anotarHecho, guardar, motoNueva, ponerVence, type Moto } from '../src/lib/mantenimiento.ts';
import { tick } from '../api/avisos.ts';
import { createInvitation, guardarMotoAvisos, listMotoAvisos, openDb, pedirPruebaMoto, redeem, revoke } from '../api/db.ts';
import { abrirSesion, borrarCuenta, cerrarSesion, crearCuenta, sesionDe, sincronizar } from '../api/cuentas.ts';
import { COOKIE, handler } from '../api/server.ts';
import { CUENTA_COOKIE } from '../src/lib/cuenta.ts';

const conItv = (vence: string, nombre = 'Vespa'): Moto => motoNueva('a1', nombre, '2026-12-01', 10_000, vence, true);
const titulos = (m: Moto[], hoy: string, avisado: Avisado = {}) => pendientes(m, hoy, avisado).lista.map((p) => `${p.estado.id} ${p.hito}`);

/** Día a día: qué se avisa y cuándo */
function calendario(m: Moto, desde: string, cuantos: number): string[] {
  let avisado: Avisado = {};
  const out: string[] = [];
  for (let i = 0; i < cuantos; i++) {
    const hoy = new Date(Date.parse(`${desde}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    const p = pendientes([m], hoy, avisado);
    avisado = p.avisado;
    out.push(...p.lista.map((x) => `${hoy} ${x.estado.id} ${x.hito}`));
  }
  return out;
}

test('ITV: 30 días antes, 7 y el mismo día, una vez cada uno', () => {
  assert.deepEqual(calendario(conItv('2027-03-01'), '2026-12-20', 100), ['2027-01-30 itv 30', '2027-02-22 itv 7', '2027-03-01 itv 0']);
});

test('ITV: activados tarde, avisa de lo que hay y no de lo que ya pasó; renovada, vuelve a empezar', () => {
  assert.deepEqual(calendario(conItv('2027-01-10'), '2026-12-22', 30), ['2026-12-22 itv 30', '2027-01-03 itv 7', '2027-01-10 itv 0']);
  const m = conItv('2026-12-01');
  const { avisado } = pendientes([m], '2026-12-22', {});
  assert.deepEqual(titulos([m], '2026-12-23', avisado), []);
  assert.deepEqual(titulos([ponerVence(m, 'itv', '2027-01-05')], '2026-12-23', avisado), ['itv 30']);
  assert.deepEqual(titulos([motoNueva('a', 'x', '2026-12-01', 1, null, true)], '2026-12-22'), [], 'sin fechas, nada');
});

test('lo que se repite cada poco, solo el día que toca', () => {
  const m = anotarHecho(conItv('2030-01-01'), ['presion', '2026-12-01', null]);
  assert.deepEqual(calendario(m, '2026-12-01', 40), ['2026-12-15 presion 0']);
});

test('por kilómetros: con la fecha que sale del ritmo, y sin repetir aunque la cuenta baile', () => {
  let m = motoNueva('a1', 'x', '2026-11-01', 10_000, null, true);
  m = anotarHecho(m, ['aceite', '2026-11-01', 10_000]);
  m = { ...m, lecturas: [['2026-11-01', 10_000], ['2026-12-01', 11_500]] }; // 50 al día: 6.000 km son 120 días
  assert.deepEqual(calendario(m, '2026-12-01', 100), ['2027-02-22 aceite 7', '2027-03-01 aceite 0']);
  // Se apunta una lectura más baja de lo estimado: vuelve a faltar, pero de ese hito ya se avisó
  const { avisado } = pendientes([m], '2027-02-22', {});
  const menos = { ...m, lecturas: [...m.lecturas, ['2027-02-23', 15_000] as [string, number]] };
  assert.deepEqual(titulos([menos], '2027-02-24', avisado), []);
});

test('por kilómetros sin ritmo: solo cuando queda poco', () => {
  let m = motoNueva('a1', 'x', '2026-12-20', 15_400, null, true);
  m = anotarHecho(m, ['aceite', '2026-12-01', 10_000]);
  m = { ...m, lecturas: [['2026-12-20', 15_400]] };
  assert.deepEqual(titulos([m], '2026-12-20'), []);
  assert.deepEqual(titulos([{ ...m, lecturas: [['2026-12-20', 15_600]] }], '2026-12-20'), ['aceite 7']);
  assert.deepEqual(titulos([{ ...m, lecturas: [['2026-12-20', 16_100]] }], '2026-12-20'), ['aceite 0']);
});

test('mensaje: una sola notificación', () => {
  const una = pendientes([conItv('2026-12-29')], '2026-12-22', {}).lista;
  assert.deepEqual(mensajeMoto(una, false), { title: 'Pronto, la ITV', body: 'Caduca en 7 días.' });
  assert.deepEqual(mensajeMoto(una, true), { title: 'Pronto, la ITV', body: 'Vespa: caduca en 7 días.' });
  const hoy = pendientes([conItv('2026-12-22')], '2026-12-22', {}).lista;
  assert.deepEqual(mensajeMoto(hoy, false), { title: 'Toca la ITV', body: 'Caduca hoy.' });
  let m = conItv('2026-12-29');
  for (const id of ['presion', 'aceite', 'revision']) m = anotarHecho(m, [id, '2025-01-01', null]);
  const msg = mensajeMoto(pendientes([m], '2026-12-22', {}).lista, false);
  assert.equal(msg.title, 'Mantenimiento: 4 cosas');
  assert.match(msg.body, /^Aceite: tocaba el .+ Y 1 más\.$/);
  assert.ok(!msg.body.includes('ITV'), 'lo que ya toca, primero');
});

test('hora', () => {
  for (const ok of ['06:00', '19:30', '22:00']) assert.ok(horaMotoValida(ok));
  for (const mal of ['05:30', '22:30', '9:00', '09:15', 9, null]) assert.ok(!horaMotoValida(mal));
});

function claves() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };
}
function montar() {
  const db = openDb(':memory:');
  const r = redeem(db, createInvitation(db, 'Marta').codigo, undefined);
  assert.ok(r.ok && r.token);
  const { token: cuentaToken } = crearCuenta(db, {
    usuario: 'u1', nombre: null, dispositivo: 'iPhone', llave: { id: 'k1', publica: new Uint8Array([1]), contador: 0, transportes: [] },
  } as never);
  const sesion = sesionDe(db, cuentaToken)!;
  const sub = { endpoint: 'https://web.push.apple.com/marta', ...claves() };
  return { db, token: r.token, cuentaToken, sesion, sub };
}

test('proceso: a su hora, una vez; si falla, al día siguiente; al salir de la cuenta, fuera', async () => {
  const { db, token, sesion, sub } = montar();
  sincronizar(db, sesion.cuenta, { 'dm-moto': { valor: guardar([conItv('2027-01-10')]), hace: 0 } } as never);
  guardarMotoAvisos(db, token, sesion.id, sub, '19:30');
  const sent: { title: string; url: string; tag: string }[] = [];
  let now = '2026-12-22T19:29';
  let result: 'ok' | 'error' | 'gone' = 'ok';
  const vuelta = () =>
    tick({
      db, privateJwk: '', loadForecast: async () => { throw new Error('no hace falta'); },
      send: async (_a: unknown, p: unknown) => (sent.push(p as never), result), now: () => now, log: () => {},
    } as never);
  await vuelta();
  assert.equal(sent.length, 0, 'aún no');
  now = '2026-12-22T19:30';
  result = 'error';
  await vuelta();
  await vuelta();
  assert.equal(sent.length, 1, 'aunque falle, una vez al día');
  now = '2026-12-23T19:31';
  result = 'ok';
  await vuelta();
  assert.equal(sent.length, 2);
  assert.deepEqual([sent[1].title, sent[1].url, sent[1].tag], ['Pronto, la ITV', '/beta/mantenimiento', 'moto-2026-12-23']);
  now = '2026-12-24T19:31';
  await vuelta();
  assert.equal(sent.length, 2, 'de ese hito ya se avisó');
  // Cambiar la hora no lo repite; la prueba llega aunque no haya nada
  guardarMotoAvisos(db, token, sesion.id, sub, '20:00');
  now = '2026-12-24T20:00';
  await vuelta();
  assert.equal(sent.length, 2);
  assert.ok(pedirPruebaMoto(db, token));
  await vuelta();
  await vuelta();
  assert.equal(sent.length, 3);
  assert.match((sent[2] as unknown as { body: string }).body, /a las 20:00/);
  result = 'gone';
  pedirPruebaMoto(db, token);
  await vuelta();
  assert.equal(listMotoAvisos(db).length, 0, 'la suscripción ya no existe');
});

test('se borran al salir de la cuenta, al borrarla y al retirar la invitación', () => {
  for (const fin of ['salir', 'borrar', 'revocar']) {
    const { db, token, sesion, sub } = montar();
    guardarMotoAvisos(db, token, sesion.id, sub, '09:00');
    assert.equal(listMotoAvisos(db).length, 1);
    abrirSesion(db, sesion.cuenta, 'Mac');
    if (fin === 'salir') cerrarSesion(db, sesion.cuenta, sesion.id);
    else if (fin === 'borrar') borrarCuenta(db, sesion.cuenta);
    else revoke(db, 1);
    assert.equal(listMotoAvisos(db).length, 0, fin);
  }
});

test('HTTP: hace falta ser probador y tener cuenta', async (t) => {
  const { db, token, cuentaToken, sub } = montar();
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/beta/mantenimiento`;
  const probador = `${COOKIE}=${token}`;
  const ambas = `${probador}; ${CUENTA_COOKIE}=${cuentaToken}`;
  const post = (ruta: string, body: unknown, cookie: string) =>
    fetch(url + ruta, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', cookie }, body: JSON.stringify(body) });
  const bien = { suscripcion: { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, hora: '19:30' };
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await post('', bien, `${CUENTA_COOKIE}=${cuentaToken}`)).status, 401);
  assert.equal((await post('', bien, probador)).status, 409);
  assert.equal((await post('', { ...bien, hora: '03:00' }, ambas)).status, 400);
  assert.equal((await post('', { ...bien, suscripcion: { ...bien.suscripcion, endpoint: 'https://evil.com/x' } }, ambas)).status, 400);
  assert.equal((await post('/prueba', {}, ambas)).status, 404);
  assert.deepEqual(await (await post('', bien, ambas)).json(), { aviso: { hora: '19:30' } });
  const ver = (await (await fetch(url, { headers: { cookie: ambas } })).json()) as { clave: string; cuenta: boolean; aviso: unknown };
  assert.ok(ver.clave);
  assert.deepEqual([ver.cuenta, ver.aviso], [true, { hora: '19:30' }]);
  assert.equal((await post('/prueba', {}, ambas)).status, 200);
  assert.equal((await post('/quitar', {}, ambas)).status, 200);
  assert.equal(listMotoAvisos(db).length, 0);
});
