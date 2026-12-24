import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { carretera } from '../api/carretera.ts';
import { candidatas, consulta, aMano, laPrimera, leerPeticion, leerTabla, MAX_DESTINOS, medir, minutos, tramoDe } from '../src/lib/carretera.ts';
import { buscar, type Fila, type Punto } from '../src/lib/gasolineras.ts';

const AQUI: Punto = [42.6, 0.8];
const F = (marca: string, lat: number, lon: number, p95: number): Fila => [marca, 'C', 'M', lat, lon, 'L-D: 24H', p95, null];
const lista = buscar([F('barata', 42.65, 0.8, 1.2), F('recta', 42.61, 0.8, 1.6), F('valle', 42.6, 0.83, 1.5)], [[AQUI]], 30, '95', '2026-12-22T13:00', true).lista;
const tabla = (metros: (number | null)[], alaCarretera = 12) => ({ code: 'Ok', sources: [{ distance: alaCarretera }], distances: [[0, ...metros]], durations: [[0, ...metros.map((m) => m && m / 10)]] });

test('carretera: solo vale una posición y unas gasolineras de España', () => {
  assert.deepEqual(leerPeticion({ de: AQUI, a: [[42.65, 0.8]] }), { de: AQUI, a: [[42.65, 0.8]] });
  assert.ok(leerPeticion({ de: [28.1, -15.4], a: [[28.2, -15.5]] }), 'Canarias');
  const muchas = Array.from({ length: MAX_DESTINOS + 1 }, () => AQUI);
  for (const mal of [null, 3, {}, { de: AQUI }, { de: AQUI, a: [] }, { de: AQUI, a: muchas }, { de: ['42.6', 0.8], a: [AQUI] }, { de: [48.8, 2.3], a: [AQUI] }, { de: AQUI, a: [[42, NaN]] }, { de: AQUI, a: [[42, 1, 2]] }]) {
    assert.equal(leerPeticion(mal), null, JSON.stringify(mal));
  }
  assert.equal(consulta(AQUI, [[42.65, 0.8]]), '/table/v1/driving/0.80000,42.60000;0.80000,42.65000?sources=0&annotations=duration,distance');
});

test('carretera: lee la tabla de OSRM', () => {
  assert.deepEqual(leerTabla(tabla([12345, null]), 2), [{ km: 12.35, min: 20.6 }, null]);
  assert.equal(leerTabla(tabla([12345], 5000), 1), null, 'en medio de la nada');
  for (const mal of [null, {}, { code: 'NoTable' }, tabla([1, 2])]) assert.throws(() => leerTabla(mal, 1));
});

test('carretera: la primera es a la que antes se llega, no la más cercana en el mapa', async () => {
  assert.equal(laPrimera(lista, null)!.marca, 'recta', 'sin medir, en línea recta');
  const enviado: string[] = [];
  const pedir = (async (_: string, o: RequestInit) => {
    enviado.push(String(o.body));
    return Response.json({ tramos: JSON.parse(String(o.body)).a.map(([lat]: Punto) => (lat === 42.61 ? { km: 31, min: 42 } : { km: 4, min: 5 })) });
  }) as unknown as typeof fetch;
  const por = await medir([42.60004, 0.80004], candidatas(lista), pedir);
  assert.deepEqual(JSON.parse(enviado[0]).de, [42.6, 0.8], 'la posición, redondeada');
  // A los mismos minutos, la más barata
  assert.equal(laPrimera(lista, por)!.marca, 'barata');
  assert.deepEqual(tramoDe(por, lista.find((g) => g.marca === 'recta')!), { km: 31, min: 42 });
  assert.equal(laPrimera([], por), null);
  // La de 42 minutos no sale, por barata que fuera; si todas están lejos, todas
  assert.deepEqual(aMano(lista, por).map((g) => g.marca), ['barata', 'valle']);
  assert.equal(aMano(lista, null), lista);
  const lejos = new Map([...por!].map(([k, t]) => [k, { ...t, min: 50 }]));
  assert.equal(aMano(lista, lejos).length, 3);
});

test('carretera: si no se puede medir, null y sigue la línea recta', async () => {
  const con = (r: () => Response | Promise<Response>) => medir(AQUI, lista, (async () => r()) as unknown as typeof fetch);
  assert.equal(await con(() => { throw new Error('sin red'); }), null);
  assert.equal(await con(() => new Response('', { status: 503 })), null);
  assert.equal(await con(() => Response.json({ tramos: null })), null);
  assert.equal(await con(() => Response.json({ tramos: [null, null, null] })), null);
  assert.equal(await con(() => Response.json({ tramos: [] })), null);
});

test('carretera: candidatas, las más baratas y las más cercanas sin repetir', () => {
  const muchas = buscar(Array.from({ length: 60 }, (_, i) => F(`g${i}`, 42.6 + i / 1000, 0.8, 2 - i / 100)), [[AQUI]], 30, '95', '2026-12-22T13:00', true).lista;
  const c = candidatas(muchas);
  assert.equal(c.length, MAX_DESTINOS);
  assert.ok(c.some((g) => g.marca === 'g0') && c.some((g) => g.marca === 'g59'));
  assert.equal(candidatas(lista).length, 3);
  assert.deepEqual([0.2, 7.6, 59.6, 75].map(minutos), ['1 min', '8 min', '60 min', '1 h 15 min']);
});

test('carretera: el servicio responde, no guarda copia y no escribe la posición en el registro', async (t) => {
  const escrito: string[] = [];
  t.mock.method(console, 'error', (...x: unknown[]) => escrito.push(x.join(' ')));
  let osrm: () => Response = () => Response.json(tabla([5000]));
  const s = createServer((req, res) => void carretera(req, res, (async (u: string) => {
    const r = osrm();
    if (r.status === 599) throw new Error(`fetch failed ${u}`);
    return r;
  }) as unknown as typeof fetch)).listen(0);
  const pide = (body: string) => fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/carretera`, { method: 'POST', body });
  const bien = JSON.stringify({ de: AQUI, a: [[42.65, 0.8]] });
  const r = await pide(bien);
  assert.deepEqual([r.status, r.headers.get('cache-control'), await r.json()], [200, 'no-store', { tramos: [{ km: 5, min: 8.3 }] }]);
  assert.equal((await pide('{')).status, 400);
  assert.equal((await pide(JSON.stringify({ de: AQUI, a: [[42.65, 0.8]], x: 'x'.repeat(5000) }))).status, 400);
  osrm = () => new Response('', { status: 500 });
  assert.equal((await pide(bien)).status, 503);
  osrm = () => new Response('', { status: 599 });
  assert.equal((await pide(bien)).status, 503);
  s.close();
  assert.equal(escrito.length, 2);
  assert.ok(!/42\.|0\.8/.test(escrito.join()), escrito.join());
});

test('nginx: la posición va en el cuerpo, en memoria y con límite', () => {
  const b = readFileSync('deploy/nginx.conf', 'utf8').match(/location = \/api\/carretera \{([\s\S]*?)\n    \}/);
  assert.ok(b);
  for (const x of ['limit_except POST { deny all; }', 'limit_req zone=carretera', 'client_max_body_size 2k;', 'client_body_buffer_size 4k;', 'proxy_pass http://$gasolineras/carretera;', 'proxy_pass_request_headers off;']) assert.ok(b[1].includes(x), x);
  assert.ok(!/log_format[^;]*request_body/.test(readFileSync('deploy/nginx.conf', 'utf8')));
});
