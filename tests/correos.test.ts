import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../api/db.ts';
import * as c from '../api/cuentas.ts';
import { ESPERAS_S, redactar, vuelta, type Correo, type Resultado } from '../api/correos.ts';

type Db = ReturnType<typeof openDb>;
let n = 0;
const crear = (db: Db) =>
  c.crearCuenta(db, { usuario: `c${++n}`, nombre: null, llave: { id: `l${n}`, publica: new Uint8Array([1]), contador: 0, transportes: [] }, dispositivo: 'iPhone' });
/** Manda lo pendiente y devuelve los correos */
async function mandar(db: Db, r: Resultado = 'ok'): Promise<Correo[]> {
  const xs: Correo[] = [];
  await vuelta(db, async (x) => (xs.push(x), r), () => {});
  return xs;
}
const codigo = (x: Correo) => /[A-Z2-9]{4}-[A-Z2-9]{4}/.exec(x.texto)![0];
async function conCorreo(db: Db, correo = 'ana@ejemplo.com') {
  const x = crear(db);
  assert.ok(c.ponerCorreo(db, x.cuenta, correo));
  assert.ok(c.confirmarCorreo(db, x.cuenta, codigo((await mandar(db))[0])));
  return x;
}
const ver = (db: Db, x: { cuenta: number; token: string }) => c.verCuenta(db, c.sesionDe(db, x.token)!);

test('direcciones', () => {
  assert.equal(c.leerCorreo('  Ana.Perez+moto@Ejemplo.co.uk '), 'ana.perez+moto@ejemplo.co.uk');
  for (const x of ['', 'ana', 'ana@x', '@x.com', 'a b@x.com', 'a@x.com, b@x.com', 'a@x.com\nBcc: b@x.com', 'a..b@x.com', '<a@x.com>', 'a@-x.com', `${'a'.repeat(250)}@x.com`, null, ['a@x.com']]) {
    assert.equal(c.leerCorreo(x), null, String(x));
  }
});

test('poner un correo: no vale hasta confirmarlo, y el código es de un solo uso', async () => {
  const db = openDb(':memory:');
  const x = crear(db);
  c.ponerCorreo(db, x.cuenta, 'ana@ejemplo.com');
  assert.deepEqual([ver(db, x).correo, ver(db, x).correoPendiente], [null, 'ana@ejemplo.com']);
  c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  const xs = await mandar(db);
  assert.equal(xs.length, 1, 'sin confirmar no sirve para entrar');
  assert.equal(xs[0].para, 'ana@ejemplo.com');
  assert.equal(c.confirmarCorreo(db, crear(db).cuenta, codigo(xs[0])), false, 'otra cuenta');
  assert.equal(c.confirmarCorreo(db, x.cuenta, 'AAAA-AAAA'), false);
  assert.ok(c.confirmarCorreo(db, x.cuenta, codigo(xs[0]).toLowerCase()));
  assert.equal(c.confirmarCorreo(db, x.cuenta, codigo(xs[0])), false);
  assert.deepEqual([ver(db, x).correo, ver(db, x).correoPendiente], ['ana@ejemplo.com', null]);
  assert.equal(c.entrarConCodigo(db, codigo(xs[0]), 'Mac'), null, 'el de confirmar no sirve para entrar');
  assert.deepEqual(await mandar(db), [], 'no se manda dos veces');
});

test('entrar con el correo: un solo uso y caduca', async (t) => {
  const db = openDb(':memory:');
  const x = await conCorreo(db);
  c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  const [a] = await mandar(db);
  assert.equal(c.sesionDe(db, c.entrarConCodigo(db, codigo(a), 'Mac')!.token)?.cuenta, x.cuenta);
  assert.equal(c.entrarConCodigo(db, codigo(a), 'Mac'), null);
  c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  const [b] = await mandar(db);
  c.recuperarPorCorreo(db, 'nadie@ejemplo.com');
  assert.deepEqual(await mandar(db), []);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + (c.MINUTOS_CORREO + 1) * 60_000 });
  assert.equal(c.entrarConCodigo(db, codigo(b), 'Mac'), null);
});

test('un correo es de una sola cuenta: la última que lo confirma', async () => {
  const db = openDb(':memory:');
  const a = await conCorreo(db);
  const b = await conCorreo(db);
  assert.deepEqual([ver(db, a).correo, ver(db, b).correo], [null, 'ana@ejemplo.com']);
});

test('quitar el correo o borrar la cuenta: no queda nada, ni sale lo pendiente', async () => {
  const db = openDb(':memory:');
  const a = await conCorreo(db);
  c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  c.quitarCorreo(db, a.cuenta);
  const b = crear(db);
  c.ponerCorreo(db, b.cuenta, 'bea@ejemplo.com');
  c.borrarCuenta(db, b.cuenta);
  assert.deepEqual(await mandar(db), []);
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  for (const { name } of tablas) assert.ok(!JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all()).includes('@ejemplo.com'), name);
});

test('un correo sin confirmar se olvida', async (t) => {
  const db = openDb(':memory:');
  const a = await conCorreo(db);
  c.ponerCorreo(db, a.cuenta, 'otro@ejemplo.com');
  await mandar(db);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3600_000 });
  c.limpiar(db);
  assert.deepEqual([ver(db, a).correo, ver(db, a).correoPendiente], ['ana@ejemplo.com', null]);
});

test('topes: por cuenta, por día y por mes', async (t) => {
  const db = openDb(':memory:');
  const a = await conCorreo(db);
  for (let i = 0; i < 20; i++) c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  assert.equal((await mandar(db)).length, c.MAX_CORREOS_CUENTA - 1);
  assert.equal(c.ponerCorreo(db, a.cuenta, 'otro@ejemplo.com'), false);
  assert.equal(ver(db, a).correoPendiente, null);
  const total = () => (db.prepare('SELECT count(*) AS n FROM cuenta_envios').get() as { n: number }).n;
  const confirmar = () => (db.prepare("SELECT count(*) AS n FROM cuenta_envios WHERE tipo = 'confirmar'").get() as { n: number }).n;
  assert.equal(c.correosAgotados(db, 'confirmar'), false);
  while (!c.correosAgotados(db, 'confirmar')) c.ponerCorreo(db, crear(db).cuenta, 'x@ejemplo.com');
  assert.equal(confirmar(), c.MAX_CONFIRMAR_DIA);
  // Lo que queda es para quien ha perdido su cuenta
  assert.equal(c.correosAgotados(db, 'recuperar'), false);
  const hoy = db.prepare("INSERT INTO cuenta_envios (cuenta, tipo, creado) VALUES (0, 'recuperar', ?)");
  while (!c.correosAgotados(db, 'recuperar')) hoy.run(new Date().toISOString());
  assert.equal(total(), c.MAX_CORREOS_DIA);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 25 * 3600_000 });
  assert.equal(c.correosAgotados(db, 'confirmar'), false);
  assert.ok(c.ponerCorreo(db, a.cuenta, 'otro@ejemplo.com'));
  const poner = db.prepare('INSERT INTO cuenta_envios (cuenta, tipo, creado) VALUES (0, ?, ?)');
  const antes = new Date(Date.now() - 48 * 3600_000).toISOString();
  while (confirmar() < c.MAX_CONFIRMAR_MES) poner.run('confirmar', antes);
  assert.deepEqual([c.correosAgotados(db, 'confirmar'), c.correosAgotados(db, 'recuperar')], [true, false]);
  while (total() < c.MAX_CORREOS_MES) poner.run('recuperar', antes);
  assert.ok(c.correosAgotados(db, 'recuperar'));
});

test('si falla: espera y repite con otro código, y al final lo deja; con la clave mala, avisa y no pierde nada', async (t) => {
  const db = openDb(':memory:');
  const a = crear(db);
  c.ponerCorreo(db, a.cuenta, 'ana@ejemplo.com');
  await assert.rejects(mandar(db, 'clave'));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const vistos = new Set<string>();
  for (const s of ESPERAS_S) {
    vistos.add(codigo((await mandar(db, 'luego'))[0]));
    assert.deepEqual(await mandar(db), []);
    t.mock.timers.tick(s * 1000 + 1);
  }
  vistos.add(codigo((await mandar(db, 'luego'))[0]));
  assert.equal(vistos.size, ESPERAS_S.length + 1);
  t.mock.timers.tick(24 * 3600_000);
  assert.deepEqual(await mandar(db), []);
});

test('lo que se manda: el código, nunca en el asunto; en la base de datos, solo su SHA-256', async () => {
  for (const tipo of ['confirmar', 'recuperar'] as const) {
    const x = redactar(tipo, 'a@b.es', 'K7P4-QX2M');
    assert.ok(x.texto.includes('K7P4-QX2M') && x.html.includes('K7P4-QX2M') && !x.asunto.includes('K7P4'));
    assert.match(x.texto, /30 minutos/);
    assert.doesNotMatch(x.html, /https?:|<img/);
  }
  const db = openDb(':memory:');
  await conCorreo(db);
  c.recuperarPorCorreo(db, 'ana@ejemplo.com');
  const [x] = await mandar(db);
  const todo = ['cuenta_correos', 'cuenta_envios', 'cuenta_codigos'].map((k) => JSON.stringify(db.prepare(`SELECT * FROM ${k}`).all())).join();
  assert.ok(!todo.includes(codigo(x)) && !todo.includes(codigo(x).replace('-', '')));
});
