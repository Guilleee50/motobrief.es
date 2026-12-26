import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import { allowedEndpoint, encrypt, generateVapidKeys, validKeys, vapidAuthorization, vapidPublicKey } from '../api/push.ts';
import { dueTrips, summaryDue, summaryMessage, testMessage, tick, tripMessage, tripsLine } from '../api/avisos.ts';
import {
  createInvitation,
  listAlerts,
  markChecked,
  openDb,
  redeem,
  requestTest,
  revoke,
  saveAlert,
  saveSummary,
  listSummaries,
  requestSummaryTest,
  summaryCounts,
  vapidKeys,
  type AlertRow,
} from '../api/db.ts';
import { COOKIE, handler } from '../api/server.ts';
import { keyBytes, LEAD_MINUTES, pushSupport } from '../src/lib/avisos.ts';
import { SUMMARY_TIMES, validSummaryTime } from '../src/lib/resumen.ts';
import { nowInZone, type TripStatus } from '../src/lib/commute.ts';
import type { HourStatus } from '../src/lib/rules.ts';

// ---- Cifrado y VAPID ----

test('cifrado: el vector de prueba del RFC 8291 (apéndice A)', () => {
  const out = encrypt(
    Buffer.from('When I grow up, I want to be a watermelon'),
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    { privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') },
    Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
  );
  assert.equal(
    out.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

/** Un «navegador» de prueba: sus claves y cómo descifraría un mensaje */
function fakeBrowser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const p256dh = ecdh.getPublicKey().toString('base64url');
  const decrypt = (msg: Buffer) => {
    const salt = msg.subarray(0, 16);
    const idlen = msg[20];
    const asPublic = msg.subarray(21, 21 + idlen);
    const shared = ecdh.computeSecret(asPublic);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic]);
    const ikm = Buffer.from(hkdfSync('sha256', shared, auth, info, 32));
    const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const body = msg.subarray(21 + idlen);
    const d = createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(body.subarray(-16));
    const plain = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]);
    assert.equal(plain.at(-1), 2, 'delimitador de último registro');
    return plain.subarray(0, -1).toString();
  };
  return { p256dh, auth: auth.toString('base64url'), decrypt };
}

test('cifrado: el navegador lo descifra (y cada mensaje es distinto)', () => {
  const b = fakeBrowser();
  const text = JSON.stringify({ title: 'Ida a las 8:00: te mojas', body: 'Lluvia ñ €' });
  const a1 = encrypt(Buffer.from(text), b.p256dh, b.auth);
  const a2 = encrypt(Buffer.from(text), b.p256dh, b.auth);
  assert.equal(b.decrypt(a1), text);
  assert.notDeepEqual(a1, a2);
});

test('VAPID: JWT firmado con la clave, para el origen del endpoint', () => {
  const { privateJwk, publicKey } = generateVapidKeys();
  assert.equal(vapidPublicKey(privateJwk), publicKey);
  assert.equal(Buffer.from(publicKey, 'base64url').length, 65);
  const now = Date.parse('2026-12-07T07:00:00Z');
  const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', privateJwk, now);
  const m = header.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
  assert.ok(m, header);
  assert.equal(m[4], publicKey);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
  assert.deepEqual(claims, { aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'https://diademoto.com' });
  const { x, y } = JSON.parse(privateJwk);
  const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
  assert.ok(
    verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')),
  );
});

test('solo se envía a servicios de push conocidos', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://web.push.apple.com/QGx8',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://wns2-db5p.notify.windows.com/w/?token=x',
  ]) {
    assert.ok(allowedEndpoint(ok), ok);
  }
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/x',
    'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://evil.com/fcm.googleapis.com',
    'https://user:pw@fcm.googleapis.com/x',
    'https://motobrief-api:8081/api/beta/yo',
    'https://169.254.169.254/',
    'no es una url',
  ]) {
    assert.ok(!allowedEndpoint(bad), bad);
  }
});

test('claves del navegador', () => {
  const b = fakeBrowser();
  assert.ok(validKeys(b.p256dh, b.auth));
  assert.ok(!validKeys(b.p256dh.slice(2), b.auth));
  assert.ok(!validKeys(b.p256dh, 'corta'));
  assert.ok(!validKeys(undefined, b.auth));
  assert.ok(!validKeys('a+b/c', b.auth));
});

test('web: clave VAPID a bytes y si el navegador puede recibir avisos', () => {
  const { publicKey } = generateVapidKeys();
  assert.deepEqual(Buffer.from(keyBytes(publicKey)), Buffer.from(publicKey, 'base64url'));
  assert.equal(pushSupport({ hasPush: true, iosBrowser: false }), 'ok');
  assert.equal(pushSupport({ hasPush: false, iosBrowser: true }), 'ios-instalar');
  assert.equal(pushSupport({ hasPush: false, iosBrowser: false }), 'no');
});

// ---- Cuándo se avisa ----

const alert = (over: Partial<AlertRow> = {}) => ({
  ida: '08:00',
  vuelta: '18:00',
  dias: '1111100',
  origen: 'barcelona',
  destino: 'barcelona',
  ida_dia: null,
  vuelta_dia: null,
  antelacion: LEAD_MINUTES,
  siempre: 0,
  ...over,
});

test(`cuándo: ${LEAD_MINUTES} min antes, una vez por trayecto y día, solo los días marcados`, () => {
  // 2026-12-07 es lunes
  assert.deepEqual(dueTrips(alert(), '2026-12-07T07:14'), [], 'aún no');
  assert.deepEqual(dueTrips(alert(), '2026-12-07T07:15'), [{ kind: 'ida', day: '2026-12-07', time: '08:00', minutesLeft: 45 }]);
  assert.deepEqual(dueTrips(alert(), '2026-12-07T07:59').map((t) => t.minutesLeft), [1], 'si estuvo parado, avisa igual');
  assert.deepEqual(dueTrips(alert(), '2026-12-07T08:00'), [], 'ya ha salido');
  assert.deepEqual(dueTrips(alert({ ida_dia: '2026-12-07' }), '2026-12-07T07:30'), [], 'ya mirado');
  assert.deepEqual(dueTrips(alert({ ida_dia: '2026-12-04' }), '2026-12-07T07:30').length, 1, 'mirado otro día');
  assert.deepEqual(dueTrips(alert(), '2026-12-07T17:20').map((t) => t.kind), ['vuelta']);
  // Sábado 12: no marcado
  assert.deepEqual(dueTrips(alert(), '2026-12-12T07:30'), []);
  assert.deepEqual(dueTrips(alert({ dias: '0000010' }), '2026-12-12T07:30').length, 1);
});

test('cuándo: un trayecto pasada la medianoche se avisa la noche antes (con el día del trayecto)', () => {
  // Domingo 13 a las 23:50, ida el lunes 14 a las 0:20
  const due = dueTrips(alert({ ida: '00:20', dias: '1000000' }), '2026-12-13T23:50');
  assert.deepEqual(due, [{ kind: 'ida', day: '2026-12-14', time: '00:20', minutesLeft: 30 }]);
  // Si el lunes no está marcado, nada (aunque el domingo sí lo esté)
  assert.deepEqual(dueTrips(alert({ ida: '00:20', dias: '0000001' }), '2026-12-13T23:50'), []);
});

test('cuándo: con la antelación de cada uno', () => {
  const tarde = { ida: '19:50', vuelta: '22:45' };
  assert.deepEqual(dueTrips(alert({ ...tarde, antelacion: 15 }), '2026-12-07T19:34'), []);
  assert.equal(dueTrips(alert({ ...tarde, antelacion: 15 }), '2026-12-07T19:35')[0].minutesLeft, 15);
  assert.equal(dueTrips(alert({ ...tarde, antelacion: 120 }), '2026-12-07T17:50')[0].minutesLeft, 120);
});

// ---- Qué dice ----

const trip = (over: Partial<TripStatus>): TripStatus => ({
  level: 'dry',
  wetRoad: false,
  rainMm: 0,
  maxProb: 0,
  wind: 'calm',
  maxGust: null,
  ...over,
});

test('mensaje: lluvia, puede llover, suelo mojado, rachas; seco, nada', () => {
  assert.equal(tripMessage('ida', '08:00', trip({})), null);
  assert.deepEqual(tripMessage('ida', '08:00', trip({ level: 'rain', rainMm: 1.25, maxProb: 80 })), {
    title: 'Ida a las 8:00: te mojas',
    body: 'Lluvia en el trayecto: 1,3 mm. Traje de agua y más distancia de frenado.',
  });
  assert.equal(
    tripMessage('vuelta', '18:30', trip({ level: 'rain', rainMm: 0, maxProb: 70 }))!.body,
    'Lluvia muy probable (70 %). Traje de agua y más distancia de frenado.',
  );
  assert.deepEqual(tripMessage('vuelta', '18:30', trip({ level: 'maybe', maxProb: 40, wetRoad: true })), {
    title: 'Vuelta a las 18:30: puede llover',
    body: 'Probabilidad del 40 %. Llévate el traje de agua por si acaso. Además, el suelo sigue mojado.',
  });
  assert.equal(tripMessage('ida', '01:30', trip({ wetRoad: true }))!.title, 'Ida a la 1:30: suelo mojado');
  assert.deepEqual(tripMessage('ida', '08:00', trip({ wind: 'strong', maxGust: 68.4 })), {
    title: 'Ida a las 8:00: rachas fuertes',
    body: 'Rachas fuertes de 68 km/h. Cuidado al adelantar a camiones y en los puentes.',
  });
  assert.equal(
    tripMessage('ida', '08:00', trip({ level: 'rain', rainMm: 2, wind: 'gusts', maxGust: 52 }))!.body,
    'Lluvia en el trayecto: 2 mm. Traje de agua y más distancia de frenado. Rachas de 52 km/h.',
  );
  // Seco: nada, salvo que se haya pedido
  assert.equal(tripMessage('ida', '19:50', trip({ minTemp: 9.4 })), null);
  assert.deepEqual(tripMessage('ida', '19:50', trip({ minTemp: 9.4 }), true), {
    title: 'Ida a las 19:50: seco',
    body: 'Ni lluvia, ni suelo mojado, ni rachas. Unos 9 °C.',
  });
  assert.equal(tripMessage('ida', '08:00', trip({ level: 'rain', rainMm: 1 }), true)!.title, 'Ida a las 8:00: te mojas');
  assert.match(testMessage(alert({ antelacion: 90, siempre: 1 })).body, /1 hora y media antes de salir .*esté como esté el tiempo/);
  assert.match(testMessage(alert()).body, /45 minutos antes de salir \(a las 8:00 y a las 18:00, Barcelona\)/);
  assert.match(testMessage(alert({ origen: 'sabadell' })).body, /\(a las 8:00 y a las 18:00, Sabadell ↔ Barcelona\)/);
  // Con dos zonas, dónde está lo peor (si solo está en una)
  assert.equal(tripMessage('ida', '08:00', trip({ level: 'rain', rainMm: 1, where: 'Sabadell' }))!.title, 'Ida a las 8:00: te mojas en Sabadell');
  assert.equal(tripMessage('vuelta', '18:30', trip({ wetRoad: true, where: 'Terrassa' }))!.title, 'Vuelta a las 18:30: suelo mojado en Terrassa');
});

// ---- El proceso ----

const hour = (time: string, over: Partial<HourStatus> = {}): HourStatus => ({
  time,
  level: 'dry',
  wetRoad: false,
  rainMm: 0,
  rainProb: 0,
  wind: 'calm',
  gustKmh: null,
  ...over,
});

function setup() {
  const db = openDb(':memory:');
  const { codigo } = createInvitation(db, 'Marta');
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  const b = fakeBrowser();
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/marta', p256dh: b.p256dh, auth: b.auth };
  saveAlert(db, r.token, sub, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'barcelona', destino: 'barcelona' });
  return { db, token: r.token, sub };
}

test('proceso: avisa si llueve, no si está seco, y no repite', async () => {
  const { db } = setup();
  const sent: { payload: { title: string; url: string; tag: string }; ttl: number }[] = [];
  let loads = 0;
  let now = '2026-12-07T07:20';
  let forecast = [hour('2026-12-07T08:00', { level: 'rain', rainMm: 1 }), hour('2026-12-07T18:00')];
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async () => (loads++, forecast),
    send: async (_a: AlertRow, payload: unknown, ttl: number) => (sent.push({ payload: payload as never, ttl }), 'ok' as const),
    now: () => now,
    log: () => {},
  };
  await tick(deps);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, 'Ida a las 8:00: te mojas');
  assert.equal(sent[0].payload.url, '/ida-y-vuelta');
  assert.equal(sent[0].payload.tag, 'ida-2026-12-07');
  assert.equal(sent[0].ttl, 40 * 60, 'caduca al salir');
  await tick(deps);
  assert.equal(sent.length, 1, 'no repite');
  assert.equal(loads, 1, 'sin trayectos pendientes no pide la previsión');

  // Vuelta seca: se mira, no se envía nada
  now = '2026-12-07T17:30';
  await tick(deps);
  assert.equal(sent.length, 1);
  assert.equal(listAlerts(db)[0].vuelta_dia, '2026-12-07');

  // Sin previsión para esas horas: no se marca, se reintenta
  now = '2026-12-08T07:20';
  forecast = [];
  await tick(deps);
  assert.equal(listAlerts(db)[0].ida_dia, '2026-12-07');
  forecast = [hour('2026-12-08T08:00', { wetRoad: true })];
  await tick(deps);
  assert.equal(sent.at(-1)!.payload.title, 'Ida a las 8:00: suelo mojado');
});

test('proceso: aviso de prueba, y la suscripción que ya no existe se borra', async () => {
  const { db, token } = setup();
  const sent: { title: string }[] = [];
  let result: 'ok' | 'gone' = 'ok';
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async () => [hour('2026-12-07T08:00', { level: 'rain', rainMm: 1 })],
    send: async (_a: AlertRow, payload: unknown) => (sent.push(payload as { title: string }), result),
    now: () => '2026-12-07T12:00',
    log: () => {},
  };
  assert.ok(requestTest(db, token));
  await tick(deps);
  assert.equal(sent[0].title, 'Avisos de diademoto activados');
  await tick(deps);
  assert.equal(sent.length, 1, 'la prueba se envía una vez');

  result = 'gone';
  requestTest(db, token);
  await tick(deps);
  assert.equal(listAlerts(db).length, 0);
});

test('cambiar las horas vuelve a mirar los trayectos de hoy; revocar borra los avisos', () => {
  const { db, token, sub } = setup();
  markChecked(db, sub.endpoint, 'ida', '2026-12-07');
  markChecked(db, sub.endpoint, 'vuelta', '2026-12-07');
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '19:00', minutos: 30, dias: '1111111', origen: 'barcelona', destino: 'barcelona' });
  assert.equal(listAlerts(db)[0].ida_dia, '2026-12-07', 'la ida no cambia');
  assert.equal(listAlerts(db)[0].vuelta_dia, null, 'la vuelta sí');
  assert.equal(listAlerts(db)[0].dias, '1111111');
  // Cambiar la antelación, también
  markChecked(db, sub.endpoint, 'vuelta', '2026-12-07');
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '19:00', minutos: 30, dias: '1111111', origen: 'barcelona', destino: 'barcelona', antelacion: 30 });
  assert.equal(listAlerts(db)[0].vuelta_dia, null);
  markChecked(db, sub.endpoint, 'ida', '2026-12-07');
  // Cambiar de zona: se vuelven a mirar los dos
  markChecked(db, sub.endpoint, 'vuelta', '2026-12-07');
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '19:00', minutos: 30, dias: '1111111', origen: 'sabadell', destino: 'barcelona' });
  assert.equal(listAlerts(db)[0].ida_dia, null);
  assert.equal(listAlerts(db)[0].vuelta_dia, null);
  assert.equal(listAlerts(db)[0].origen, 'sabadell');
  revoke(db, 1);
  assert.equal(listAlerts(db).length, 0);
});

// ---- HTTP ----

test('HTTP: avisos solo con sesión, con datos válidos y a servicios de push conocidos', async (t) => {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { codigo } = createInvitation(db, 'Marta');
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  const cookie = `${COOKIE}=${r.token}`;
  const post = (path: string, body: unknown, withCookie = true) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(withCookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const b = fakeBrowser();
  const good = {
    suscripcion: { endpoint: 'https://web.push.apple.com/QGx8abc', keys: { p256dh: b.p256dh, auth: b.auth } },
    ida: '08:15',
    vuelta: '18:00',
    minutos: 30,
    dias: '1111100',
  };

  assert.equal((await fetch(`${base}/api/beta/avisos`)).status, 401);
  assert.equal((await post('/api/beta/avisos', good, false)).status, 401);

  const get = await fetch(`${base}/api/beta/avisos`, { headers: { cookie } });
  const first = (await get.json()) as { clave: string; aviso: unknown };
  assert.equal(first.clave, vapidKeys(db).publicKey);
  assert.equal(first.aviso, null);

  for (const bad of [
    { ...good, suscripcion: { ...good.suscripcion, endpoint: 'https://evil.com/x' } },
    { ...good, suscripcion: { ...good.suscripcion, keys: { p256dh: 'x', auth: b.auth } } },
    { ...good, ida: '25:00' },
    { ...good, minutos: 7 },
    { ...good, dias: '0000000' },
    { ...good, dias: '11111' },
    { ...good, origen: 'madrid' },
    { ...good, destino: '../../etc' },
    { ...good, antelacion: 20 },
    { ...good, antelacion: '30' },
    { ...good, siempre: 1 },
  ]) {
    assert.equal((await post('/api/beta/avisos', bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal(listAlerts(db).length, 0);

  const save = await post('/api/beta/avisos', good);
  assert.equal(save.status, 200);
  // Sin zonas (navegadores con la página de antes de la 0.13.0): Barcelona
  const saved = { ida: '08:15', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'barcelona', destino: 'barcelona', antelacion: 45, siempre: false };
  assert.deepEqual(await save.json(), { aviso: saved });
  const again = await fetch(`${base}/api/beta/avisos`, { headers: { cookie } });
  assert.deepEqual(((await again.json()) as { aviso: unknown }).aviso, saved);
  const route = await post('/api/beta/avisos', { ...good, origen: 'terrassa', destino: 'sant-cugat' });
  assert.deepEqual(await route.json(), { aviso: { ...saved, origen: 'terrassa', destino: 'sant-cugat' } });
  // Antelación y «también si está seco»; al cambiar solo el trayecto (/trayecto) se quedan como estaban
  const antes = await post('/api/beta/avisos', { ...good, antelacion: 90, siempre: true });
  assert.deepEqual(await antes.json(), { aviso: { ...saved, antelacion: 90, siempre: true } });
  const otra = await post('/api/beta/avisos', { ...good, ida: '08:30' });
  assert.deepEqual(await otra.json(), { aviso: { ...saved, ida: '08:30', antelacion: 90, siempre: true } });

  assert.equal((await post('/api/beta/avisos/prueba', {})).status, 200);
  assert.ok(listAlerts(db)[0].prueba);
  assert.equal((await post('/api/beta/avisos/quitar', {})).status, 200);
  assert.equal(listAlerts(db).length, 0);
  assert.equal((await post('/api/beta/avisos/prueba', {})).status, 404, 'sin avisos no hay prueba');
  assert.equal((await post('/api/beta/avisos/otra', {})).status, 404);
});

test('proceso: con dos zonas pide la previsión de cada una (una vez) y avisa de dónde', async () => {
  const { db, token, sub } = setup();
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'sabadell', destino: 'barcelona' });
  const sent: { title: string }[] = [];
  const loads: string[] = [];
  const forecasts: Record<string, HourStatus[]> = {
    barcelona: [hour('2026-12-07T08:00')],
    sabadell: [hour('2026-12-07T08:00', { level: 'rain', rainMm: 0.8 })],
  };
  await tick({
    db,
    privateJwk: '',
    loadForecast: async (zone: string) => (loads.push(zone), forecasts[zone]),
    send: async (_a: AlertRow, payload: unknown) => (sent.push(payload as { title: string }), 'ok' as const),
    now: () => '2026-12-07T07:20',
    log: () => {},
  });
  assert.deepEqual(loads.sort(), ['barcelona', 'sabadell']);
  assert.equal(sent[0].title, 'Ida a las 8:00: te mojas en Sabadell');
});

test('base de datos de la 0.12 (avisos sin zonas): se actualiza al abrirla y quedan en Barcelona', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mb-'));
  const path = join(dir, 'vieja.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE avisos (token_hash TEXT PRIMARY KEY, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL,
    auth TEXT NOT NULL, ida TEXT NOT NULL, vuelta TEXT NOT NULL, minutos INTEGER NOT NULL, dias TEXT NOT NULL,
    creada TEXT NOT NULL, ida_dia TEXT, vuelta_dia TEXT, prueba TEXT)`);
  old.exec(`INSERT INTO avisos VALUES ('h', 'https://fcm.googleapis.com/x', 'p', 'a', '09:00', '14:00', 30, '1000000', 'c', NULL, NULL, NULL)`);
  old.close();
  const db = openDb(path);
  const [row] = listAlerts(db);
  assert.equal(row.origen, 'barcelona');
  assert.equal(row.destino, 'barcelona');
  assert.equal(row.ida, '09:00');
  assert.equal(row.antelacion, 45);
  assert.equal(row.siempre, 0);
  db.close();
  // Abrirla otra vez (el otro proceso) no falla
  openDb(path).close();
  rmSync(dir, { recursive: true });
});

// ---- Resumen de la mañana ----

test('resumen: horas que se pueden elegir', () => {
  assert.equal(SUMMARY_TIMES[0], '05:00');
  assert.equal(SUMMARY_TIMES.at(-1), '22:00');
  assert.ok(SUMMARY_TIMES.includes('19:15'));
  assert.ok(SUMMARY_TIMES.includes('07:30'));
  for (const bad of ['04:45', '22:15', '07:10', '7:30', 730, null]) assert.equal(validSummaryTime(bad), false, String(bad));
});

test('resumen: cuándo toca (los días marcados, a su hora, hasta una hora tarde, una vez)', () => {
  const r = { hora: '07:30', dias: '1111100', enviado: null };
  // 2026-12-07 es lunes; 2026-12-12, sábado
  assert.equal(summaryDue(r, '2026-12-07T07:29'), false, 'aún no');
  assert.equal(summaryDue(r, '2026-12-07T07:30'), true);
  assert.equal(summaryDue(r, '2026-12-07T08:29'), true, 'si estuvo parado, hasta una hora tarde');
  assert.equal(summaryDue(r, '2026-12-07T08:30'), false, 'demasiado tarde: ya no sirve');
  assert.equal(summaryDue({ ...r, enviado: '2026-12-07' }, '2026-12-07T07:31'), false, 'ya enviado');
  assert.equal(summaryDue(r, '2026-12-12T07:30'), false, 'sábado no marcado');
});

test('resumen: el mensaje es la respuesta de la portada, con rachas y trayectos', () => {
  assert.deepEqual(summaryMessage('Sabadell', { level: 'dry', headline: 'Seco hasta las 18 h', detail: 'Lluvia de 18 a 20 h.' }, null), {
    title: 'Sabadell: seco hasta las 18 h',
    body: 'Lluvia de 18 a 20 h.',
  });
  const m = summaryMessage(
    'Barcelona',
    { level: 'dry', headline: 'Seco hoy', detail: 'Deja el traje de agua en casa.', wind: 'Rachas de hasta 55 km/h de 14 a 17 h' },
    'Ida a las 9:00: seco.',
  );
  assert.equal(m.body, 'Deja el traje de agua en casa. Rachas de hasta 55 km/h de 14 a 17 h. Ida a las 9:00: seco.');

  const zones = new Map([
    ['barcelona', new Map([hour('2026-12-07T09:00'), hour('2026-12-07T14:00', { level: 'maybe', rainProb: 50 })].map((h) => [h.time, h]))],
    ['sabadell', new Map([hour('2026-12-07T09:00', { wetRoad: true }), hour('2026-12-07T14:00')].map((h) => [h.time, h]))],
  ]);
  const a = { ida: '09:00', vuelta: '14:00', minutos: 30, dias: '1111100', origen: 'sabadell', destino: 'barcelona' };
  assert.equal(
    tripsLine(a, zones, '2026-12-07T07:30'),
    'Ida a las 9:00: suelo mojado en Sabadell. Vuelta a las 14:00: puede llover en Barcelona.',
  );
  assert.equal(tripsLine(a, zones, '2026-12-07T10:00'), 'Vuelta a las 14:00: puede llover en Barcelona.', 'la ida ya ha salido');
  assert.equal(tripsLine({ ...a, dias: '0000011' }, zones, '2026-12-07T07:30'), null, 'hoy no es día de trayectos');
});

test('proceso: resumen a su hora, una vez; con los trayectos si hay avisos; prueba al momento', async () => {
  const { db, token, sub } = setup(); // con avisos de 8:00 y 18:00 en Barcelona, L-V
  saveSummary(db, token, sub, { hora: '07:00', zona: 'terrassa', dias: '1111100' });
  const sent: { payload: { title: string; body: string; url: string; tag: string }; ttl: number }[] = [];
  const loads: string[] = [];
  let now = '2026-12-07T07:00';
  const day = (d: string, over: Record<string, Partial<HourStatus>> = {}) =>
    Array.from({ length: 24 }, (_, h) => {
      const time = `${d}T${String(h).padStart(2, '0')}:00`;
      return hour(time, over[time]);
    });
  const forecasts: Record<string, HourStatus[]> = {
    terrassa: [...day('2026-12-07', { '2026-12-07T18:00': { level: 'rain', rainMm: 2 } }), ...day('2026-12-08')],
    barcelona: [...day('2026-12-07'), ...day('2026-12-08')],
  };
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async (zone: string) => (loads.push(zone), forecasts[zone]),
    send: async (_s: unknown, payload: unknown, ttl: number) => (sent.push({ payload: payload as never, ttl }), 'ok' as const),
    now: () => now,
    log: () => {},
  };
  await tick(deps);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, 'Terrassa: seco hasta las 18 h');
  assert.match(sent[0].payload.body, /Lluvia de 18 a 19 h\. Lleva el traje de agua\./);
  assert.match(sent[0].payload.body, /Ida a las 8:00: seco\. Vuelta a las 18:00: seco\.$/);
  assert.equal(sent[0].payload.url, '/terrassa');
  assert.equal(sent[0].payload.tag, 'resumen-2026-12-07');
  assert.equal(sent[0].ttl, 2 * 3600);
  assert.equal(listSummaries(db)[0].enviado, '2026-12-07');

  now = '2026-12-07T07:05';
  await tick(deps);
  assert.equal(sent.length, 1, 'una vez al día');

  // Prueba: al momento, aunque no sea la hora
  now = '2026-12-07T12:00';
  assert.ok(requestSummaryTest(db, token));
  await tick(deps);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.tag, 'resumen-prueba');
  await tick(deps);
  assert.equal(sent.length, 2, 'la prueba, una vez');
  assert.deepEqual(summaryCounts(db), new Map([[1, 1]]));
});

test('proceso: si el servicio de push dice que ya no existe, fuera resumen y avisos', async () => {
  const { db, token, sub } = setup();
  saveSummary(db, token, sub, { hora: '07:00', zona: 'barcelona', dias: '1111111' });
  await tick({
    db,
    privateJwk: '',
    loadForecast: async () => Array.from({ length: 24 }, (_, h) => hour(`2026-12-07T${String(h).padStart(2, '0')}:00`)),
    send: async () => 'gone' as const,
    now: () => '2026-12-07T07:00',
    log: () => {},
  });
  assert.equal(listSummaries(db).length, 0);
  assert.equal(listAlerts(db).length, 0);
});

test('proceso: sin previsión, el resumen no se marca y se reintenta', async () => {
  const { db, token, sub } = setup();
  saveSummary(db, token, sub, { hora: '07:00', zona: 'barcelona', dias: '1111111' });
  let ok = false;
  const sent: unknown[] = [];
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async () => {
      if (!ok) throw new Error('HTTP 502');
      return Array.from({ length: 24 }, (_, h) => hour(`2026-12-07T${String(h).padStart(2, '0')}:00`));
    },
    send: async (_s: unknown, payload: unknown) => (sent.push(payload), 'ok' as const),
    now: () => '2026-12-07T07:00',
    log: () => {},
  };
  await tick(deps);
  assert.equal(sent.length, 0);
  assert.equal(listSummaries(db)[0].enviado, null);
  ok = true;
  await tick(deps);
  assert.equal(sent.length, 1);
});

test('proceso: si falla la previsión de una ciudad, los de las demás reciben su aviso', async () => {
  const { db, token, sub } = setup();
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'soria', destino: 'soria' });
  const r = redeem(db, createInvitation(db, 'Pau').codigo, undefined);
  assert.ok(r.ok && r.token);
  saveAlert(db, r.token, { ...sub, endpoint: 'https://fcm.googleapis.com/fcm/send/pau' }, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'sevilla', destino: 'sevilla' });
  const sent: string[] = [];
  let falla = true;
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async (zone: string) => {
      if (zone === 'soria' && falla) throw new Error('HTTP 502');
      return [hour('2026-12-07T08:00', { level: 'rain', rainMm: 1 })];
    },
    send: async (a: { endpoint: string }) => (sent.push(a.endpoint.slice(-5)), 'ok' as const),
    now: () => '2026-12-07T07:20',
    log: () => {},
  };
  await tick(deps);
  assert.deepEqual(sent, ['d/pau']);
  falla = false;
  await tick(deps);
  assert.deepEqual(sent, ['d/pau', 'marta'], 'y el que falló se reintenta');
});

test('proceso: en Canarias, avisos y resumen a su hora, también al cambiar de día', async () => {
  const { db, token, sub } = setup();
  saveAlert(db, token, sub, { ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'telde', destino: 'las-palmas-de-gran-canaria' });
  saveSummary(db, token, sub, { hora: '07:00', zona: 'las-palmas-de-gran-canaria', dias: '1111100' });
  const sent: { title: string; body: string; tag: string; ttl: number }[] = [];
  let utc = '';
  const deps = {
    db,
    privateJwk: '',
    loadForecast: async () =>
      ['2026-12-07', '2026-12-08'].flatMap((d) => Array.from({ length: 24 }, (_, h) => hour(`${d}T${String(h).padStart(2, '0')}:00`, { level: 'rain', rainMm: 1 }))),
    send: async (_s: unknown, payload: unknown, ttl: number) => (sent.push({ ...(payload as { title: string; body: string; tag: string }), ttl }), 'ok' as const),
    now: (tz: string) => nowInZone(tz, new Date(utc)),
    log: () => {},
  };
  // Las 7:00 y las 7:20 de la Península: allí son las 6:00 y las 6:20
  for (utc of ['2026-12-07T06:00:00Z', '2026-12-07T06:20:00Z']) await tick(deps);
  assert.deepEqual(sent, []);
  utc = '2026-12-07T07:00:00Z';
  await tick(deps);
  assert.deepEqual(sent.map((s) => s.tag), ['resumen-2026-12-07']);
  assert.match(sent[0].body, /Ida a las 8:00: llueve/, 'la ida de hoy aún no ha salido');
  utc = '2026-12-07T07:20:00Z';
  await tick(deps);
  assert.equal(sent[1].tag, 'ida-2026-12-07');
  assert.equal(sent[1].ttl, 40 * 60, 'caduca al salir, a las 8:00 de allí');
  // Las 23:30 del lunes en Canarias, que en la Península ya es martes: el trayecto de las 0:10 es el del martes de allí
  saveAlert(db, token, sub, { ida: '00:10', vuelta: '18:00', minutos: 30, dias: '1111100', origen: 'telde', destino: 'telde' });
  utc = '2026-12-07T23:30:00Z';
  await tick(deps);
  assert.equal(sent.at(-1)!.tag, 'ida-2026-12-08');
  assert.equal(sent.at(-1)!.ttl, 40 * 60);
});

test('HTTP: resumen solo con sesión, con datos válidos', async (t) => {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { codigo } = createInvitation(db, 'Marta');
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  const cookie = `${COOKIE}=${r.token}`;
  const post = (path: string, body: unknown, withCookie = true) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(withCookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const b = fakeBrowser();
  const good = {
    suscripcion: { endpoint: 'https://web.push.apple.com/QGx8abc', keys: { p256dh: b.p256dh, auth: b.auth } },
    hora: '07:30',
    zona: 'sabadell',
    dias: '1111100',
  };
  assert.equal((await fetch(`${base}/api/beta/resumen`)).status, 401);
  assert.equal((await post('/api/beta/resumen', good, false)).status, 401);
  const first = (await (await fetch(`${base}/api/beta/resumen`, { headers: { cookie } })).json()) as { clave: string; resumen: unknown };
  assert.equal(first.clave, vapidKeys(db).publicKey);
  assert.equal(first.resumen, null);
  for (const bad of [
    { ...good, hora: '03:00' },
    { ...good, hora: '07:31' },
    { ...good, zona: 'marte' },
    { ...good, dias: '0000000' },
    { ...good, suscripcion: { ...good.suscripcion, endpoint: 'https://evil.com/x' } },
  ]) {
    assert.equal((await post('/api/beta/resumen', bad)).status, 400, JSON.stringify(bad));
  }
  const save = await post('/api/beta/resumen', good);
  assert.deepEqual(await save.json(), { resumen: { hora: '07:30', zona: 'sabadell', dias: '1111100' } });
  assert.equal((await post('/api/beta/resumen/prueba', {})).status, 200);
  assert.ok(listSummaries(db)[0].prueba);
  assert.equal((await post('/api/beta/resumen/quitar', {})).status, 200);
  assert.equal(listSummaries(db).length, 0);
  assert.equal((await post('/api/beta/resumen/prueba', {})).status, 404);
});

test('aviso de trayecto: frío solo, o añadido a la lluvia', () => {
  const cold = trip({ minTemp: 0.6, cold: true });
  assert.deepEqual(tripMessage('ida', '08:00', cold), {
    title: 'Ida a las 8:00: frío, puede haber hielo',
    body: 'Hasta 1 °C en el trayecto. Puede haber hielo en zonas de sombra, puentes y rotondas: frena y tumba con suavidad.',
  });
  assert.equal(tripMessage('ida', '08:00', trip({ minTemp: -2, cold: true }))?.body.startsWith('Bajo cero en el trayecto.'), true);
  const both = tripMessage('ida', '08:00', trip({ level: 'rain', rainMm: 1, minTemp: 2, cold: true }));
  assert.equal(both?.title, 'Ida a las 8:00: te mojas');
  assert.match(both!.body, /Frío \(2 °C\): puede haber hielo\.$/);
  assert.equal(tripMessage('ida', '08:00', trip({ minTemp: 5, cold: false })), null, 'sin frío ni lluvia, nada');
});

test('avisos: turno de noche, la vuelta de madrugada es del día de la ida', () => {
  const noche = alert({ ida: '22:00', vuelta: '06:00', dias: '1111100' });
  assert.deepEqual(dueTrips(noche, '2026-12-19T05:30').map((t) => [t.kind, t.day]), [['vuelta', '2026-12-19']], 'sábado: la del viernes');
  assert.deepEqual(dueTrips(noche, '2026-12-21T05:30'), [], 'lunes: el domingo no se fue');
  assert.deepEqual(dueTrips(noche, '2026-12-18T21:30').map((t) => t.kind), ['ida']);
  // La del domingo a las 0:20 del lunes se avisa el domingo por la noche
  assert.deepEqual(dueTrips(alert({ ida: '16:00', vuelta: '00:20', dias: '0000001' }), '2026-12-20T23:50').map((t) => t.kind), ['vuelta']);
});
