import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createECDH, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createInvitation, openDb, redeem, revoke } from '../api/db.ts';
import { handler } from '../api/server.ts';
import { cambiarQuedada, crearQuedada, limpiarQuedadas } from '../api/quedadas.ts';
import { activarAviso, avisarQuedadas, avisoActivo, MAX_POR_DISPOSITIVO, yaLoSabe, type Resultado } from '../api/quedada-avisos.ts';
import { nowInZone } from '../src/lib/commute.ts';
import { sumarDias, TZ } from '../src/lib/quedadas.ts';
import type { HoraRuta, PorRuta } from '../src/lib/rutas.ts';

function hora(time: string, extra: Partial<HoraRuta> = {}): HoraRuta {
  return { time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC: 8, cold: false, tempMax: 12, ...extra };
}
const dia = (d: string, cambia: Record<number, Partial<HoraRuta>> = {}) =>
  Array.from({ length: 24 }, (_, h) => hora(`${d}T${String(h).padStart(2, '0')}:00`, cambia[h]));

const DIA = '2026-12-26';
const base = { ruta: 'montseny', dia: DIA, salida: '09:30', vuelta: '14:00' };
const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const CLAVES = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };
const sub = (n = 1) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/prueba-${n}`, ...CLAVES });

function probador(db: ReturnType<typeof openDb>, nombre = 'Marta') {
  const { numero, codigo } = createInvitation(db, nombre);
  const r = redeem(db, codigo, undefined);
  assert.ok(r.ok && r.token);
  return { numero, token: r.token! };
}

function escenario() {
  const db = openDb(':memory:');
  const enviados: { title: string; body: string; url: string; tag: string; ttl: number; endpoint: string }[] = [];
  let rutas: PorRuta = new Map([['montseny', dia(DIA)]]);
  let resultado: Resultado = 'ok';
  let pedidas = 0;
  const deps = {
    db,
    cargarRutas: async () => (pedidas++, rutas),
    enviar: async (s: { endpoint: string }, payload: unknown, ttl: number) => {
      enviados.push({ ...(payload as { title: string; body: string; url: string; tag: string }), ttl, endpoint: s.endpoint });
      return resultado;
    },
    olvidarEndpoint: (e: string) => db.prepare('DELETE FROM quedada_avisos WHERE endpoint = ?').run(e),
    log: () => {},
  };
  return {
    db,
    enviados,
    vuelta: async (ahora: string) => {
      const antes = enviados.length;
      await avisarQuedadas(deps, ahora);
      return enviados.slice(antes);
    },
    lluvia: (cambia: Record<number, Partial<HoraRuta>>) => (rutas = new Map([['montseny', dia(DIA, cambia)]])),
    falla: (r: Resultado) => (resultado = r),
    pedidas: () => pedidas,
  };
}

test('avísame: confirmación, cambios (no a quien cambia), cancelar y recuperar', async () => {
  const e = escenario();
  const { token } = probador(e.db);
  const { quedada: q, clave } = crearQuedada(e.db, base);
  assert.equal(activarAviso(e.db, token, q, sub(), '2026-12-23T10:00'), 'ok');
  assert.ok(avisoActivo(e.db, token, q.codigo));

  let r = await e.vuelta('2026-12-23T10:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Te avisaré: Montseny, sábado 26');
  assert.match(r[0].body, /^La víspera a las 20:00 con la previsión/);
  assert.equal(r[0].url, `/q/${q.codigo}`);
  assert.deepEqual(await e.vuelta('2026-12-23T10:01'), [], 'una vez');
  assert.equal(e.pedidas(), 0, 'a 3 días no hace falta la previsión');

  // Lo cambia otro (o desde otro navegador): aviso con lo de antes
  cambiarQuedada(e.db, q.codigo, clave, { datos: { ...base, salida: '10:30', vuelta: '15:00' } });
  r = await e.vuelta('2026-12-23T11:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Ha cambiado la quedada: Montseny, sábado 26');
  assert.equal(r[0].body, 'Salida a las 10:30, vuelta a las 15:00. Antes era de 9:30 a 14:00.');
  assert.deepEqual(await e.vuelta('2026-12-23T11:01'), []);

  // Lo cambia este mismo navegador: ya lo sabe
  const mio = cambiarQuedada(e.db, q.codigo, clave, { datos: { ...base, salida: '08:00', vuelta: '13:00' } });
  assert.equal(typeof mio, 'object');
  yaLoSabe(e.db, token, mio as never);
  assert.deepEqual(await e.vuelta('2026-12-23T11:02'), []);

  cambiarQuedada(e.db, q.codigo, clave, { cancelada: true });
  r = await e.vuelta('2026-12-23T12:00');
  assert.equal(r[0].title, 'Quedada cancelada: Montseny, sábado 26');
  // Cancelada: ni víspera
  assert.deepEqual(await e.vuelta('2026-12-25T20:00'), []);
  cambiarQuedada(e.db, q.codigo, clave, { cancelada: false });
  r = await e.vuelta('2026-12-25T20:05');
  assert.equal(r[0].title, 'Vuelve la quedada: Montseny, mañana');
  assert.equal(r[0].body, 'Salida a las 8:00, vuelta a las 13:00.');
  // Y en la misma vuelta, la víspera
  assert.equal(r[1].title, 'Mañana, Montseny: buen día para salir');
});

test('avísame: la víspera con la previsión, y si empeora, solo a peor y de día', async () => {
  const e = escenario();
  const { token } = probador(e.db);
  const { quedada: q } = crearQuedada(e.db, base);
  activarAviso(e.db, token, q, sub(), '2026-12-23T10:00');
  await e.vuelta('2026-12-23T10:00');

  assert.deepEqual(await e.vuelta('2026-12-25T19:59'), [], 'aún no es la hora');
  let r = await e.vuelta('2026-12-25T20:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Mañana, Montseny: buen día para salir');
  assert.equal(r[0].body, 'Salida a las 9:30, vuelta a las 14:00. Seco y sin rachas. De 8° a 12°.');
  assert.equal(r[0].tag, `quedada-${q.codigo}-vispera`);
  assert.equal(r[0].ttl, 13.5 * 3600, 'hasta la salida');
  assert.deepEqual(await e.vuelta('2026-12-25T20:01'), [], 'una vez');

  // De noche empeora: espera a las 7
  e.lluvia({ 11: { level: 'maybe', rainProb: 50 } });
  assert.deepEqual(await e.vuelta('2026-12-25T23:30'), []);
  assert.deepEqual(await e.vuelta('2026-12-26T06:59'), []);
  r = await e.vuelta('2026-12-26T07:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Empeora el tiempo: Montseny, hoy');
  assert.match(r[0].body, /^Se puede, con pegas\./);
  assert.deepEqual(await e.vuelta('2026-12-26T07:01'), [], 'una vez por nivel');

  // Mejora y vuelve a empeorar al mismo nivel: nada (sin ir y venir). A peor, sí
  e.lluvia({});
  assert.deepEqual(await e.vuelta('2026-12-26T07:30'), []);
  e.lluvia({ 11: { level: 'maybe', rainProb: 50 } });
  assert.deepEqual(await e.vuelta('2026-12-26T07:40'), []);
  e.lluvia({ 10: { level: 'rain', rainMm: 2 } });
  r = await e.vuelta('2026-12-26T08:00');
  assert.equal(r[0].title, 'Empeora el tiempo: Montseny, hoy');
  assert.match(r[0].body, /^Mejor no salir\./);

  // Pasada la salida, nada más
  e.lluvia({ 12: { level: 'rain', rainMm: 5, wind: 'strong' } });
  assert.deepEqual(await e.vuelta('2026-12-26T09:30'), []);
});

test('avísame: sin aviso de empeorar con la previsión orientativa; víspera solo si lo activó antes', async () => {
  const e = escenario();
  const { token } = probador(e.db);
  const { quedada: lejos } = crearQuedada(e.db, { ...base, dia: '2026-12-29' });
  activarAviso(e.db, token, lejos, sub(), '2026-12-25T10:00');
  await e.vuelta('2026-12-25T10:00');
  e.lluvia({ 10: { level: 'rain', rainMm: 2 } });
  assert.deepEqual(await e.vuelta('2026-12-25T12:00'), [], 'a 4 días, ni la mira');

  const { quedada: q } = crearQuedada(e.db, base);
  activarAviso(e.db, token, q, sub(2), '2026-12-25T21:00');
  const r = await e.vuelta('2026-12-25T21:00');
  assert.deepEqual(r.map((m) => m.tag), [`quedada-${q.codigo}-activado`], 'la activó después de las 20: solo la confirmación');
  assert.deepEqual(await e.vuelta('2026-12-25T21:05'), []);
});

test('avísame: sin previsión, la víspera espera hasta las 21 y luego avisa sin ella', async () => {
  const e = escenario();
  const { token } = probador(e.db);
  const { quedada: q } = crearQuedada(e.db, base);
  activarAviso(e.db, token, q, sub(), '2026-12-23T10:00');
  await e.vuelta('2026-12-23T10:00');
  // La previsión solo tiene Montseny: si la quedada pasa a Garraf (sin tocar el aviso), no hay horas
  const { db } = e;
  db.prepare('UPDATE quedadas SET ruta = ? WHERE codigo = ?').run('garraf', q.codigo);
  db.prepare("UPDATE quedada_avisos SET datos = json_set(datos, '$.ruta', 'garraf')").run();
  assert.deepEqual(await e.vuelta('2026-12-25T20:00'), [], 'reintenta');
  const r = await e.vuelta('2026-12-25T21:00');
  assert.equal(r[0].title, 'Mañana, Garraf');
  assert.match(r[0].body, /Ahora no hay previsión/);
});

test('avísame: suscripción que ya no vale, topes y limpieza con la quedada y la sesión', async () => {
  const e = escenario();
  const { token, numero } = probador(e.db);
  const { quedada: q } = crearQuedada(e.db, base);
  activarAviso(e.db, token, q, sub(), '2026-12-23T10:00');
  e.falla('gone');
  await e.vuelta('2026-12-23T10:00');
  assert.equal(avisoActivo(e.db, token, q.codigo), false, 'gone: fuera');

  for (let i = 0; i < MAX_POR_DISPOSITIVO; i++) {
    const otra = crearQuedada(e.db, base).quedada;
    assert.equal(activarAviso(e.db, token, otra, sub(), '2026-12-23T10:00'), 'ok');
  }
  assert.equal(activarAviso(e.db, token, crearQuedada(e.db, base).quedada, sub(), '2026-12-23T10:00'), 'lleno');
  assert.equal(activarAviso(e.db, token, q, sub(9), '2026-12-23T10:00'), 'ok', 'otro dispositivo, sí');

  const n = () => (e.db.prepare('SELECT count(*) AS n FROM quedada_avisos').get() as { n: number }).n;
  assert.equal(n(), MAX_POR_DISPOSITIVO + 1);
  limpiarQuedadas(e.db, '2026-12-27');
  assert.equal(n(), 0, 'se van con la quedada');

  const otra = crearQuedada(e.db, { ...base, dia: '2027-01-02' }).quedada;
  activarAviso(e.db, token, otra, sub(), '2026-12-23T10:00');
  revoke(e.db, numero);
  assert.equal(n(), 0, 'y con la invitación');
});

async function web(t: TestContext) {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const pedir = (ruta: string, body?: unknown, token?: string) =>
    fetch(url + ruta, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...(token ? { cookie: `__Host-mb_beta=${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { db, pedir };
}

test('HTTP avísame: solo probadores; activar, ver y quitar; el cambio de quien lo tiene no le avisa', async (t) => {
  const { db, pedir } = await web(t);
  const { token } = probador(db);
  const dia = sumarDias(nowInZone(TZ).slice(0, 10), 3);
  const { quedada: q, clave } = crearQuedada(db, { ...base, dia });
  const ruta = `/api/beta/quedadas/${q.codigo}`;
  const suscripcion = { endpoint: sub().endpoint, keys: { p256dh: sub().p256dh, auth: sub().auth } };

  assert.equal((await pedir(ruta)).status, 401, 'sin sesión de probador');
  assert.equal((await pedir(ruta, { suscripcion })).status, 401);
  let r = await pedir(ruta, undefined, token);
  assert.equal(r.status, 200);
  const estado = (await r.json()) as { clave: string; activo: boolean };
  assert.equal(estado.activo, false);
  assert.ok(estado.clave.length > 40);

  assert.equal((await pedir(ruta, { suscripcion: { endpoint: 'https://malo.example/x', keys: suscripcion.keys } }, token)).status, 400);
  assert.equal((await pedir('/api/beta/quedadas/ZZZZZZZZZZ', { suscripcion }, token)).status, 404, 'no existe');
  assert.equal((await pedir(ruta, { suscripcion }, token)).status, 200);
  assert.equal(((await (await pedir(ruta, undefined, token)).json()) as { activo: boolean }).activo, true);

  // Lo cambia este navegador (con su cookie): ya lo sabe
  r = await pedir(`/api/quedadas/${q.codigo}`, { clave, ...base, dia, salida: '11:00', vuelta: '15:00' }, token);
  assert.equal(r.status, 200);
  const fila = db.prepare('SELECT datos FROM quedada_avisos').get() as { datos: string };
  assert.equal(JSON.parse(fila.datos).salida, '11:00');

  assert.equal((await pedir(`${ruta}/quitar`, {}, token)).status, 200);
  assert.equal(((await (await pedir(ruta, undefined, token)).json()) as { activo: boolean }).activo, false);
});
