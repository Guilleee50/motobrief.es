import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  MAX_DEVICES,
  createInvitation,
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

test('HTTP: /i/<código> pone la cookie y lleva a /beta; /api/beta/yo la reconoce', async (t) => {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { codigo } = createInvitation(db, 'Marta');

  const bad = await fetch(`${base}/i/${'x'.repeat(22)}`, { redirect: 'manual' });
  assert.equal(bad.status, 303);
  assert.equal(bad.headers.get('location'), '/invitacion-no-valida');
  assert.equal(bad.headers.get('set-cookie'), null);

  const res = await fetch(`${base}/i/${codigo}`, { redirect: 'manual' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/beta');
  const cookie = res.headers.get('set-cookie')!;
  assert.match(cookie, /^__Host-mb_beta=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(res.headers.get('cache-control'), 'no-store');

  const pair = cookie.split(';')[0];
  const yo = await fetch(`${base}/api/beta/yo`, { headers: { cookie: pair } });
  assert.equal(yo.status, 200);
  assert.deepEqual(await yo.json(), { numero: 1, nombre: 'Marta' });

  // Mismo navegador otra vez: a /beta sin cookie nueva
  const again = await fetch(`${base}/i/${codigo}`, { redirect: 'manual', headers: { cookie: pair } });
  assert.equal(again.headers.get('location'), '/beta');
  assert.equal(again.headers.get('set-cookie'), null);

  assert.equal((await fetch(`${base}/api/beta/yo`)).status, 401);
  assert.equal((await fetch(`${base}/api/beta/yo`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${base}/otra-cosa`)).status, 404);
  assert.equal((await fetch(`${base}/salud`)).status, 200);
});
