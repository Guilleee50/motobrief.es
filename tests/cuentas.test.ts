import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb } from '../api/db.ts';
import * as c from '../api/cuentas.ts';
import { handler } from '../api/server.ts';
import { CUENTA_COOKIE, CUENTA_MARCA } from '../src/lib/cuenta.ts';

const llave = (id = 'llave-1'): c.NuevaLlave => ({ id, publica: new Uint8Array([1, 2, 3]), contador: 0, transportes: ['internal'] });
let usuario = 0;
const crear = (db: ReturnType<typeof openDb>, id?: string) =>
  c.crearCuenta(db, { usuario: `u${++usuario}`, nombre: 'Marta', llave: llave(id), dispositivo: 'iPhone' });
const DIA = 24 * 3600_000;

test('crear y entrar con un código de otro dispositivo: un solo uso, el nuevo anula el anterior y caduca', (t) => {
  const db = openDb(':memory:');
  const { cuenta, token } = crear(db);
  assert.equal(c.sesionDe(db, token)?.cuenta, cuenta);
  const viejo = c.crearCodigo(db, cuenta).codigo;
  const { codigo } = c.crearCodigo(db, cuenta);
  assert.match(codigo, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(c.entrarConCodigo(db, viejo, 'Windows'), null);
  const r = c.entrarConCodigo(db, ` ${codigo.toLowerCase()} `, 'Windows');
  assert.equal(c.sesionDe(db, r!.token)?.cuenta, cuenta);
  assert.equal(r!.recuperacion, null);
  assert.equal(c.entrarConCodigo(db, codigo, 'Windows'), null, 'un solo uso');
  const otro = c.crearCodigo(db, cuenta).codigo;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (c.MINUTOS_CODIGO + 1) * 60_000 });
  assert.equal(c.entrarConCodigo(db, otro, 'Windows'), null, 'caducado');
  assert.equal(c.entrarConCodigo(db, '', 'x'), null);
});

test('recuperación: entra, y el código se cambia por otro', () => {
  const db = openDb(':memory:');
  const { cuenta, recuperacion } = crear(db);
  assert.match(recuperacion, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  const r = c.entrarConCodigo(db, recuperacion, 'Android')!;
  assert.equal(c.sesionDe(db, r.token)?.cuenta, cuenta);
  assert.equal(c.entrarConCodigo(db, recuperacion, 'Android'), null);
  assert.ok(c.entrarConCodigo(db, r.recuperacion!, 'Android'));
});

test('en la base de datos no quedan sesiones ni códigos en claro', () => {
  const db = openDb(':memory:');
  const { cuenta, token, recuperacion } = crear(db);
  const { codigo } = c.crearCodigo(db, cuenta);
  c.guardarReto(db, 'el-reto', 'entrar');
  const todo = ['cuentas', 'cuenta_sesiones', 'cuenta_codigos', 'cuenta_retos'].map((x) => JSON.stringify(db.prepare(`SELECT * FROM ${x}`).all())).join();
  for (const secreto of [token, recuperacion, recuperacion.replaceAll('-', ''), codigo.replace('-', ''), 'el-reto']) assert.ok(!todo.includes(secreto));
});

test('retos: un solo uso, solo para lo suyo y con caducidad', (t) => {
  const db = openDb(':memory:');
  c.guardarReto(db, 'a', 'crear', { usuario: 'x' });
  assert.equal(c.gastarReto(db, 'a', 'entrar'), null, 'otro tipo');
  assert.equal(c.gastarReto(db, 'a', 'crear'), null, 'y ya está gastado');
  c.guardarReto(db, 'b', 'crear', { usuario: 'x' });
  assert.deepEqual(c.gastarReto(db, 'b', 'crear'), { usuario: 'x' });
  c.guardarReto(db, 'd', 'entrar');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (c.MINUTOS_RETO + 1) * 60_000 });
  assert.equal(c.gastarReto(db, 'd', 'entrar'), null);
});

test('una cuenta no toca nada de otra', () => {
  const db = openDb(':memory:');
  const a = crear(db, 'a');
  const b = crear(db, 'b');
  const deB = c.sesionDe(db, b.token)!;
  assert.equal(c.cerrarSesion(db, a.cuenta, deB.id), false);
  assert.equal(c.quitarLlave(db, a.cuenta, 'b'), 'no');
  c.sincronizar(db, a.cuenta, { 'dm-ropa': { valor: 'friolero', hace: 0 } });
  assert.deepEqual(c.sincronizar(db, b.cuenta, {}), {});
  c.borrarCuenta(db, a.cuenta);
  assert.equal(c.sesionDe(db, a.token), null);
  assert.ok(c.sesionDe(db, b.token));
  for (const tabla of ['cuenta_llaves', 'cuenta_sesiones', 'cuenta_datos']) {
    assert.equal((db.prepare(`SELECT count(*) AS n FROM ${tabla} WHERE cuenta = ?`).get(a.cuenta) as { n: number }).n, 0, tabla);
  }
});

test('ajustes: vale lo último, aunque llegue antes', () => {
  const db = openDb(':memory:');
  const { cuenta } = crear(db);
  c.sincronizar(db, cuenta, { 'dm-ropa': { valor: 'normal', hace: 60_000 } });
  // Un móvil sin conexión que lo cambió antes, y llega después
  assert.deepEqual(c.sincronizar(db, cuenta, { 'dm-ropa': { valor: 'friolero', hace: 3600_000 } }), { 'dm-ropa': 'normal' });
  assert.deepEqual(c.sincronizar(db, cuenta, { 'dm-ropa': { valor: 'caluroso', hace: 0 } }), { 'dm-ropa': 'caluroso' });
});

test('ajustes: solo claves conocidas y de tamaño normal', () => {
  const ok = { 'dm-ropa': { valor: 'normal', hace: 5 } };
  assert.deepEqual(c.leerCambios(ok), ok);
  assert.deepEqual(c.leerCambios({}), {});
  assert.equal(c.leerCambios({ 'dm-ropa': { valor: 'x', hace: -5 } })!['dm-ropa'].hace, 0, 'nada del futuro');
  for (const malo of [null, [], { otra: { valor: 'x', hace: 0 } }, { __proto__x: 1 }, { 'dm-ropa': 'x' }, { 'dm-ropa': null },
    { 'dm-ropa': { valor: '', hace: 0 } }, { 'dm-ropa': { valor: 'x'.repeat(501), hace: 0 } }, { 'dm-ropa': { valor: 'x', hace: '0' } }]) {
    assert.equal(c.leerCambios(malo), null, JSON.stringify(malo));
  }
});

test('la última llave no se puede quitar; con más de 10 dispositivos se cierra el que menos se usa', () => {
  const db = openDb(':memory:');
  const { cuenta, token } = crear(db);
  assert.equal(c.quitarLlave(db, cuenta, 'llave-1'), 'ultima');
  c.guardarLlave(db, cuenta, llave('llave-2'), 'Windows');
  assert.equal(c.quitarLlave(db, cuenta, 'llave-1'), 'quitada');
  for (let i = 0; i < c.MAX_DISPOSITIVOS; i++) c.abrirSesion(db, cuenta, 'Mac');
  assert.equal(c.verCuenta(db, { id: 0, cuenta }).dispositivos.length, c.MAX_DISPOSITIVOS);
  assert.equal(c.sesionDe(db, token), null);
});

test('las cuentas sin usar en un año se borran; las demás, no', (t) => {
  const db = openDb(':memory:');
  // Con algún ajuste: vacías, durarían un mes
  const conAjustes = (id: string) => {
    const x = crear(db, id);
    c.sincronizar(db, x.cuenta, c.leerCambios({ 'dm-ropa': { valor: 'friolero', hace: 0 } })!);
    return x;
  };
  conAjustes('vieja');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 200 * DIA });
  const usada = conAjustes('usada');
  assert.equal(c.limpiar(db), 0);
  t.mock.timers.setTime(Date.now() + 200 * DIA);
  assert.equal(c.limpiar(db), 1);
  assert.ok(c.sesionDe(db, usada.token));
});

test('del navegador solo se guarda qué aparato es', () => {
  assert.equal(c.aparato('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)'), 'iPhone');
  assert.equal(c.aparato('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.equal(c.aparato('Mozilla/5.0 (Linux; Android 15)'), 'Android');
  assert.equal(c.aparato('<script>'), 'Otro dispositivo');
  assert.equal(c.aparato(undefined), 'Otro dispositivo');
});

async function web(t: TestContext) {
  const db = openDb(':memory:');
  const server = createServer(handler(db)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cuenta`;
  const post = (ruta: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    fetch(base + ruta, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: JSON.stringify(body),
    });
  const ver = (ruta: string, cookie = '') => fetch(base + ruta, { headers: { cookie } });
  return { db, post, ver };
}

test('HTTP: crear, cualquiera; el resto, solo con sesión y desde la propia web', async (t) => {
  const { post, ver } = await web(t);
  assert.equal((await post('/crear/opciones', { nombre: '<b>' })).status, 400);
  const opciones = await (await post('/crear/opciones', { nombre: ' Marta ' })).json();
  assert.equal(opciones.rp.id, 'diademoto.com');
  assert.equal(opciones.user.name, 'Marta');
  assert.equal(opciones.authenticatorSelection.residentKey, 'required');
  assert.equal(opciones.authenticatorSelection.userVerification, 'required');
  // Respuestas inventadas: ni con el reto bueno
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: opciones.challenge, origin: 'https://diademoto.com' })).toString('base64url');
  for (const respuesta of [undefined, {}, { response: { clientDataJSON: 'x' } }, { id: 'a', rawId: 'a', type: 'public-key', response: { clientDataJSON, attestationObject: 'oA' } }]) {
    assert.equal((await post('/crear', { respuesta })).status, 400);
    assert.equal((await post('/entrar', { respuesta })).status, 404);
  }
  for (const ruta of ['/datos', '/codigo', '/recuperacion', '/llave', '/llave/opciones', '/llave/quitar', '/dispositivo/cerrar', '/salir', '/borrar']) {
    assert.equal((await post(ruta)).status, 401, ruta);
  }
  for (const ruta of ['', '/descargar']) assert.equal((await ver(ruta)).status, 401, ruta);
  assert.equal((await post('/entrar/opciones', {}, { 'sec-fetch-site': 'cross-site' })).status, 400);
});

test('HTTP: entrar con código, sincronizar, descargar, cerrar otro dispositivo y borrar', async (t) => {
  const { db, post, ver } = await web(t);
  const { cuenta, token } = crear(db);
  const movil = { cookie: `${CUENTA_COOKIE}=${token}` };
  const { codigo } = await (await post('/codigo', {}, movil)).json();
  assert.equal((await post('/entrar/codigo', { codigo: 'AAAA-AAAA' })).status, 404);
  const res = await post('/entrar/codigo', { codigo }, { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' });
  assert.equal(res.status, 200);
  const [sesion, marca] = res.headers.getSetCookie();
  assert.match(sesion, new RegExp(`^${CUENTA_COOKIE}=[\\w-]{43}; Path=/; Max-Age=\\d+; HttpOnly; Secure; SameSite=Lax$`));
  assert.match(marca, new RegExp(`^${CUENTA_MARCA}=1; Path=/; Max-Age=\\d+; Secure; SameSite=Lax$`));
  const pc = { cookie: sesion.split(';')[0] };

  assert.deepEqual(await (await post('/datos', { cambios: { 'dm-ropa': { valor: 'friolero', hace: 0 } } }, movil)).json(), { ajustes: { 'dm-ropa': 'friolero' } });
  assert.deepEqual(await (await post('/datos', {}, pc)).json(), { ajustes: { 'dm-ropa': 'friolero' } });
  assert.equal((await post('/datos', { cambios: { mala: 1 } }, pc)).status, 400);

  const vista = await (await ver('', movil.cookie)).json();
  assert.deepEqual(vista.dispositivos.map((d: { aparato: string; este: boolean }) => [d.aparato, d.este]), [['iPhone', true], ['Windows', false]]);
  const todo = await ver('/descargar', movil.cookie);
  assert.match(todo.headers.get('content-disposition')!, /attachment/);
  assert.equal((await todo.json()).ajustes[0].valor, 'friolero');

  assert.equal((await post('/dispositivo/cerrar', { id: vista.dispositivos[1].id }, movil)).status, 200);
  const cerrado = await post('/datos', {}, pc);
  assert.equal(cerrado.status, 401);
  assert.ok(cerrado.headers.getSetCookie().every((x) => x.includes('Max-Age=0')), 'y se le quitan las cookies');

  assert.equal((await post('/borrar', {}, movil)).status, 200);
  assert.equal((await ver('', movil.cookie)).status, 401);
  assert.equal(c.llavesDe(db, cuenta).length, 0);
});

test('topes de cuentas nuevas: por día y en total', (t) => {
  const db = openDb(':memory:');
  for (let i = 0; i < c.MAX_ALTAS_DIA; i++) {
    assert.equal(c.cuentasLlenas(db), false);
    crear(db, `t${i}`);
  }
  assert.ok(c.cuentasLlenas(db));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 25 * 3600_000 });
  assert.equal(c.cuentasLlenas(db), false);
  const poner = db.prepare("INSERT INTO cuentas (usuario, nombre, recuperacion, creada, vista) VALUES (?, NULL, ?, '2026-01-01T00:00:00.000Z', '2026-01-01')");
  for (let i = c.MAX_ALTAS_DIA; i < c.MAX_CUENTAS; i++) poner.run(`m${i}`, `r${i}`);
  assert.ok(c.cuentasLlenas(db));
});

test('una cuenta que se crea y se queda vacía se borra al mes; con ajustes, correo o uso, no', (t) => {
  const db = openDb(':memory:');
  crear(db, 'vacia');
  const conDatos = crear(db, 'datos');
  c.sincronizar(db, conDatos.cuenta, c.leerCambios({ 'dm-ropa': { valor: 'friolero', hace: 0 } })!);
  const conCorreo = crear(db, 'correo');
  db.prepare("INSERT INTO cuenta_correos (cuenta, correo) VALUES (?, 'ana@ejemplo.com')").run(conCorreo.cuenta);
  const usada = crear(db, 'usada2');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5 * 24 * 3600_000 });
  c.sesionDe(db, usada.token);
  assert.equal(c.limpiar(db), 0);
  t.mock.timers.tick(c.DIAS_SIN_ESTRENAR * 24 * 3600_000);
  assert.equal(c.limpiar(db), 1);
  for (const x of [conDatos, conCorreo, usada]) assert.ok(c.sesionDe(db, x.token));
});

test('HTTP: correos a direcciones sin confirmar, por dirección y por conexión', async (t) => {
  const { db, post } = await web(t);
  const pedir = (correo: string, ip: string) =>
    post('/correo', { correo }, { cookie: `${CUENTA_COOKIE}=${crear(db, `k${Math.random()}`).token}`, 'cf-connecting-ip': ip }).then((r) => r.status);
  // Desde cuentas y conexiones distintas, a la misma persona: 3 y basta
  assert.deepEqual([await pedir('ana@ejemplo.com', '1.1.1.1'), await pedir('ana@ejemplo.com', '1.1.1.2'), await pedir('Ana@ejemplo.com', '1.1.1.3'), await pedir('ana@ejemplo.com', '1.1.1.4')], [200, 200, 200, 409]);
  // Desde la misma red IPv6, a gente distinta: 10
  const r: number[] = [];
  for (let i = 0; i < 11; i++) r.push(await pedir(`x${i}@ejemplo.com`, `2001:db8:0:1::${i + 1}`));
  assert.deepEqual(r, [...Array(10).fill(200), 409]);
  assert.equal(await pedir('otro@ejemplo.com', '2001:db8:0:2::1'), 200);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM cuenta_envios').all()).includes('@'));
});
