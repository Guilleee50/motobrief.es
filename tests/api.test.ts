import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import {
  MAX_DEVICES,
  PAIR_MINUTES,
  AppAlreadyLinked,
  appLinked,
  createInvitation,
  freeApp,
  createPairing,
  parseCode,
  listInvitations,
  openDb,
  redeem,
  revoke,
  testerForSession,
} from '../api/db.ts';
import { COOKIE, handler, readCookie } from '../api/server.ts';

test('invitación: hasta MAX_DEVICES navegadores, y el mismo navegador no gasta otro', () => {
  const db = openDb(':memory:');
  const { numero, codigo } = createInvitation(db, '  Marta ');
  assert.equal(numero, 1);

  const first = redeem(db, codigo, undefined);
  assert.ok(first.ok && first.token);
  assert.deepEqual(testerForSession(db, first.token), { numero: 1, nombre: 'Marta' });

  // Volver a abrir el enlace desde el mismo navegador: sin sesión nueva
  const again = redeem(db, codigo, first.token);
  assert.ok(again.ok && again.token === null);

  for (let i = 1; i < MAX_DEVICES; i++) assert.ok(redeem(db, codigo, undefined).ok);
  assert.deepEqual(redeem(db, codigo, undefined), { ok: false }, 'agotada');
  assert.equal(listInvitations(db)[0].dispositivos, MAX_DEVICES);
});

test('códigos y sesiones inválidos o revocados no entran', () => {
  const db = openDb(':memory:');
  const { numero, codigo } = createInvitation(db, 'Àlex');
  assert.deepEqual(redeem(db, 'x'.repeat(22), undefined), { ok: false });
  assert.deepEqual(redeem(db, '../../etc/passwd', undefined), { ok: false });
  assert.equal(testerForSession(db, 'no-es-un-token'), null);

  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  assert.ok(revoke(db, numero));
  assert.equal(testerForSession(db, r.token), null, 'la sesión cae al revocar');
  assert.deepEqual(redeem(db, codigo, undefined), { ok: false });
  assert.equal(revoke(db, numero), false, 'revocar dos veces');
});

test('no se guardan códigos ni sesiones en claro', () => {
  const db = openDb(':memory:');
  const { codigo } = createInvitation(db, 'Marta');
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  const dump = JSON.stringify([
    db.prepare('SELECT * FROM invitaciones').all(),
    db.prepare('SELECT * FROM sesiones').all(),
  ]);
  assert.ok(!dump.includes(codigo) && !dump.includes(r.token));
});

test('nombres: solo el nombre de pila', () => {
  const db = openDb(':memory:');
  for (const ok of ['Marta', 'José Luis', 'Núria', "D'Arcy", 'Anne-Sophie']) createInvitation(db, ok);
  for (const bad of ['', '   ', '<script>', 'marta@gmail.com', '12', 'x'.repeat(31)]) {
    assert.throws(() => createInvitation(db, bad), /Nombre no válido/, bad);
  }
});

test('readCookie', () => {
  assert.equal(readCookie('a=1; __Host-mb_beta=abc; b=2', COOKIE), 'abc');
  assert.equal(readCookie(undefined, COOKIE), undefined);
  assert.equal(readCookie('x__Host-mb_beta=abc', COOKIE), undefined);
});

test('parseCode: enlace entero, código de invitación o código para la app', () => {
  const inv = 'HS42UjYRdCeAhy-lImDtqg';
  assert.deepEqual(parseCode(inv), { kind: 'invitacion', codigo: inv });
  assert.deepEqual(parseCode(` https://motobrief.es/i/${inv} `), { kind: 'invitacion', codigo: inv });
  assert.deepEqual(parseCode('k7p4-qx2m'), { kind: 'app', codigo: 'K7P4QX2M' });
  assert.deepEqual(parseCode('K7P4 QX2M'), { kind: 'app', codigo: 'K7P4QX2M' });
  for (const bad of ['', 'hola', 'K7P4-QX2', 'O0I1-LUUU', 'x'.repeat(23)]) assert.equal(parseCode(bad), null, bad);
});

test('código para la app: un solo uso, gasta un dispositivo y caduca', (t) => {
  const db = openDb(':memory:');
  const { numero, codigo } = createInvitation(db, 'Marta');
  const safari = redeem(db, codigo, undefined);
  assert.ok(safari.ok && safari.token);

  // Caducado sin usar: no entra, y se puede pedir otro
  const old = createPairing(db, numero);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (PAIR_MINUTES + 1) * 60_000 });
  assert.deepEqual(redeem(db, old.codigo, undefined), { ok: false });
  t.mock.timers.reset();

  const pair = createPairing(db, numero);
  assert.match(pair.codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const app = redeem(db, pair.codigo.toLowerCase(), undefined);
  assert.ok(app.ok && app.token, 'la app entra con el código');
  assert.deepEqual(testerForSession(db, app.token), { numero, nombre: 'Marta' });
  assert.deepEqual(redeem(db, pair.codigo, undefined), { ok: false }, 'un solo uso');
  assert.equal(listInvitations(db)[0].dispositivos, 2);
});

test('una sola app por invitación: el código nuevo anula el anterior y, usado uno, no hay más', () => {
  const db = openDb(':memory:');
  const { numero, codigo } = createInvitation(db, 'Marta');
  redeem(db, codigo, undefined);

  const first = createPairing(db, numero);
  const second = createPairing(db, numero);
  assert.deepEqual(redeem(db, first.codigo, undefined), { ok: false }, 'el primero ya no vale');
  assert.equal(appLinked(db, numero), false);
  assert.ok(redeem(db, second.codigo, undefined).ok);
  assert.equal(appLinked(db, numero), true);
  assert.throws(() => createPairing(db, numero), AppAlreadyLinked);

  // Cambio de móvil: se libera desde el servidor
  assert.ok(freeApp(db, numero));
  assert.equal(freeApp(db, numero), false);
  assert.ok(createPairing(db, numero).codigo);

  // Revocar la invitación anula también sus códigos para la app
  const pending = createPairing(db, numero);
  revoke(db, numero);
  assert.deepEqual(redeem(db, pending.codigo, undefined), { ok: false });
});

test('base de datos de la 0.7.0 (sin columna app): se actualiza al abrirla y conserva los datos', (t) => {
  const path = `/tmp/motobrief-migracion-${process.pid}.db`;
  t.after(() => import('node:fs').then((fs) => fs.rmSync(path, { force: true })));
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE invitaciones (numero INTEGER PRIMARY KEY, codigo_hash TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL, creada TEXT NOT NULL, revocada TEXT);
    INSERT INTO invitaciones VALUES (1, 'x', 'Guillermo', '2026-12-03T02:00:00Z', NULL);`);
  old.close();
  const db = openDb(path);
  assert.deepEqual(
    listInvitations(db).map((r) => [r.numero, r.nombre, r.app]),
    [[1, 'Guillermo', null]],
  );
  db.close();
  openDb(path).close(); // abrirla otra vez no falla
});

test('HTTP: aceptar por POST desde la propia web; abrir el enlace no gasta nada', async (t) => {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { codigo } = createInvitation(db, 'Marta');
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: JSON.stringify(body),
    });

  // La API ya no atiende GET /i/... (lo sirve nginx como página estática)
  assert.equal((await fetch(`${base}/i/${codigo}`)).status, 404);
  assert.equal(listInvitations(db)[0].dispositivos, 0);

  assert.equal((await post('/api/beta/aceptar', { codigo: 'x'.repeat(22) })).status, 404);
  assert.equal((await post('/api/beta/aceptar', { codigo }, { 'sec-fetch-site': 'cross-site' })).status, 400);
  const form = await fetch(`${base}/api/beta/aceptar`, { method: 'POST', body: `codigo=${codigo}` });
  assert.equal(form.status, 400, 'sin JSON no (un formulario de otra web)');
  assert.equal((await post('/api/beta/aceptar', ['x'])).status, 400);
  assert.equal(listInvitations(db)[0].dispositivos, 0);

  const res = await post('/api/beta/aceptar', { codigo: `https://motobrief.es/i/${codigo}` });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { numero: 1, nombre: 'Marta' });
  const cookie = res.headers.get('set-cookie')!;
  assert.match(cookie, /^__Host-mb_beta=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const pair = cookie.split(';')[0];

  const yo = await fetch(`${base}/api/beta/yo`, { headers: { cookie: pair } });
  assert.deepEqual(await yo.json(), { numero: 1, nombre: 'Marta', app: false });

  // Aceptar otra vez en el mismo navegador: sin cookie nueva
  const again = await post('/api/beta/aceptar', { codigo }, { cookie: pair });
  assert.equal(again.status, 200);
  assert.equal(again.headers.get('set-cookie'), null);

  // Código para la app: solo con sesión
  assert.equal((await post('/api/beta/app', {})).status, 401);
  const app = await post('/api/beta/app', {}, { cookie: pair });
  assert.equal(app.status, 200);
  const { codigo: appCode } = (await app.json()) as { codigo: string };
  const fromApp = await post('/api/beta/aceptar', { codigo: appCode });
  assert.equal(fromApp.status, 200);
  assert.ok(fromApp.headers.get('set-cookie'));
  assert.equal((await post('/api/beta/app', {}, { cookie: pair })).status, 409, 'ya tiene app');
  const yo2 = await fetch(`${base}/api/beta/yo`, { headers: { cookie: pair } });
  assert.equal(((await yo2.json()) as { app: boolean }).app, true);

  assert.equal((await fetch(`${base}/api/beta/yo`)).status, 401);
  assert.equal((await fetch(`${base}/api/beta/yo`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${base}/salud`)).status, 200);
});
