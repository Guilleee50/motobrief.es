import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  acceptMove,
  alertFor,
  appLinked,
  createInvitation,
  createMove,
  createPairing,
  listInvitations,
  openDb,
  redeem,
  revoke,
  saveAlert,
  saveSummary,
  summaryFor,
  testerForSession,
} from '../api/db.ts';
import { handler } from '../api/server.ts';
import { DOMAIN, OLD_DOMAIN, isOldDomain, moveData, readMoveData, moveUrl } from '../src/lib/sitio.ts';

const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'p', auth: 'a' };

function tester() {
  const db = openDb(':memory:');
  const { numero, codigo } = createInvitation(db, 'Marta');
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  return { db, numero, token: r.token };
}

test('mudanza: la sesión cambia de token con sus avisos y su resumen, sin gastar dispositivo', () => {
  const { db, numero, token } = tester();
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'barcelona', destino: 'sabadell' });
  saveSummary(db, token, sub, { hora: '07:30', zona: 'sabadell', dias: '1111100' });
  const app = createPairing(db, numero);
  assert.ok(redeem(db, app.codigo, undefined).ok);
  assert.equal(appLinked(db, numero), true);
  assert.equal(listInvitations(db)[0].dispositivos, 2);

  const move = createMove(db, token)!;
  assert.match(move.codigo, /^[A-Za-z0-9_-]{22}$/);
  const r = acceptMove(db, move.codigo, undefined);
  assert.ok(r.ok && r.token);
  assert.deepEqual(r.tester, { numero, nombre: 'Marta' });

  assert.equal(testerForSession(db, token), null, 'la cookie vieja deja de valer');
  assert.deepEqual(testerForSession(db, r.token), { numero, nombre: 'Marta' });
  assert.equal(alertFor(db, r.token)?.destino, 'sabadell');
  assert.equal(summaryFor(db, r.token)?.hora, '07:30');
  assert.equal(listInvitations(db)[0].dispositivos, 2, 'mismo número de dispositivos');
  assert.equal(appLinked(db, numero), false, 'puede vincular la app nueva');

  assert.deepEqual(acceptMove(db, move.codigo, undefined), { ok: false }, 'un solo uso');
});

test('mudanza: códigos que no valen', () => {
  const { db, numero, token } = tester();
  assert.equal(createMove(db, 'x'.repeat(43)), null, 'sin sesión, nada');
  assert.deepEqual(acceptMove(db, 'no-es-un-codigo', undefined), { ok: false });
  assert.deepEqual(acceptMove(db, 'x'.repeat(22), undefined), { ok: false });

  // Pedir otro anula el anterior
  const first = createMove(db, token)!;
  const second = createMove(db, token)!;
  assert.deepEqual(acceptMove(db, first.codigo, undefined), { ok: false });

  // Caducado
  db.prepare('UPDATE mudanzas SET caduca = ?').run('2000-01-01T00:00:00.000Z');
  assert.deepEqual(acceptMove(db, second.codigo, undefined), { ok: false });

  // Revocada
  const third = createMove(db, token)!;
  revoke(db, numero);
  assert.deepEqual(acceptMove(db, third.codigo, undefined), { ok: false });
});

test('mudanza: si el navegador nuevo ya es de la misma invitación, se queda su sesión', () => {
  const { db, numero, token } = tester();
  const other = redeem(db, createPairing(db, numero).codigo, undefined);
  assert.ok(other.ok && other.token);
  const move = createMove(db, token)!;
  assert.deepEqual(acceptMove(db, move.codigo, other.token), { ok: true, token: null, tester: { numero, nombre: 'Marta' } });
  assert.ok(testerForSession(db, token), 'la vieja sigue');
});

test('HTTP: pedir el código con sesión y canjearlo pone la cookie del dominio nuevo', async (t) => {
  const { db, token } = tester();
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: JSON.stringify(body),
    });

  assert.equal((await post('/api/beta/mudanza', {})).status, 401);
  assert.equal((await post('/api/beta/mudanza', {}, { cookie: `__Host-mb_beta=${token}`, 'sec-fetch-site': 'cross-site' })).status, 400);
  const res = await post('/api/beta/mudanza', {}, { cookie: `__Host-mb_beta=${token}` });
  assert.equal(res.status, 200);
  const { codigo } = (await res.json()) as { codigo: string };

  assert.equal((await post('/api/beta/mudanza/aceptar', { codigo: 'x'.repeat(22) })).status, 404);
  const ok = await post('/api/beta/mudanza/aceptar', { codigo });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { numero: 1, nombre: 'Marta' });
  assert.match(ok.headers.get('set-cookie')!, /^__Host-mb_beta=[A-Za-z0-9_-]{43}; Path=\/;/);
});

test('sitio: dominio viejo y nuevo', () => {
  assert.equal(DOMAIN, 'diademoto.com');
  assert.equal(OLD_DOMAIN, 'motobrief.es');
  assert.ok(isOldDomain('motobrief.es'));
  assert.ok(isOldDomain('www.motobrief.es'));
  assert.ok(!isOldDomain('diademoto.com'));
  assert.ok(!isOldDomain('127.0.0.1'));
});

test('sitio: los ajustes viajan en el fragmento y solo las claves conocidas', () => {
  const storage = new Map<string, string>([
    ['motobrief-zona', 'sabadell'],
    ['mb-ida-vuelta', '{"ida":"08:00"}'],
    ['otra-cosa', 'no'],
  ]);
  const data = moveData((k) => storage.get(k) ?? null);
  assert.deepEqual(data, { 'motobrief-zona': 'sabadell', 'mb-ida-vuelta': '{"ida":"08:00"}' });

  const url = moveUrl('/sabadell', data, 'C'.repeat(22));
  assert.ok(url.startsWith('https://diademoto.com/mudanza#'));
  const hash = new URL(url).hash;
  const read = readMoveData(hash);
  assert.equal(read.codigo, 'C'.repeat(22));
  assert.equal(read.ruta, '/sabadell');
  assert.deepEqual(read.datos, data);

  // Nada raro: rutas a otra web, claves desconocidas, valores enormes
  const evil = new URLSearchParams({ ruta: '//evil.example/x', datos: JSON.stringify({ x: '1', 'motobrief-zona': 'y'.repeat(5000) }) });
  const bad = readMoveData(`#${evil}`);
  assert.equal(bad.ruta, '/');
  assert.deepEqual(bad.datos, {});
  assert.equal(bad.codigo, null);
  assert.deepEqual(readMoveData('#datos=%7Bno-json'), { ruta: '/', datos: {}, codigo: null });
});
