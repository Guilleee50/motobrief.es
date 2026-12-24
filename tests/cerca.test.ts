import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import celdas from '../src/data/gasolineras-celdas.json' with { type: 'json' };
import { CELDA, masCerca, pedirCerca, precision, provinciasCerca, type Celdas } from '../src/lib/cerca.ts';
import { buscar, type Fila, type Punto } from '../src/lib/gasolineras.ts';
import { ZONES } from '../src/lib/zones.ts';

const F = (marca: string, lat: number, lon: number, p95: number | null, horario = 'L-D: 24H'): Fila => [marca, 'C', 'M', lat, lon, horario, p95, null];
const AQUI: Punto = [40.05, -4.05];
/** 01 aquí mismo, 02 a unos 15 km al norte (celda de 40,1 + 0,1), 03 a unos 25 km */
const PRUEBA: Celdas = { '03': [402, -41, -41], '02': [401, -41, -40], '01': [400, -41, -41], '04': [420, 10, 12] };
const que = { tipo: '95', ahora: '2026-12-22T13:00', soloAbiertas: true } as const;
const servidor = (por: Record<string, Fila[]>, pedidas: string[] = []) => async (ps: readonly string[]) => {
  pedidas.push(...ps);
  if (!por[ps[0]]) throw new Error('sin red');
  return { actualizado: Number(ps[0]), estaciones: por[ps[0]], deCopia: false };
};

test('cerca: qué provincias pedir, según lo lejos que se mire', () => {
  assert.deepEqual(provinciasCerca(AQUI, 5, PRUEBA), ['01']);
  assert.deepEqual(provinciasCerca(AQUI, 10, PRUEBA), ['01', '02']);
  assert.deepEqual(provinciasCerca(AQUI, 20, PRUEBA), ['01', '02', '03']);
  assert.deepEqual(provinciasCerca([50, -30], 30, PRUEBA), [], 'en el mar');
});

test('cerca: el mapa de provincias tiene las 52 y la de cada ciudad', () => {
  const c = celdas as Celdas;
  assert.equal(Object.keys(c).length, 52);
  for (const [p, t] of Object.entries(c)) assert.ok(/^\d\d$/.test(p) && t.length > 0 && t.length % 3 === 0, p);
  for (const z of ZONES) assert.ok(provinciasCerca([z.lat, z.lon], 5, c).includes(z.prov), z.id);
  assert.equal(CELDA, 0.1, 'si cambia, repetir tools/generar-celdas.ts');
});

test('cerca: amplía hasta tener tres, y no pide dos veces la misma provincia', async () => {
  const pedidas: string[] = [];
  const una = await pedirCerca(AQUI, que, PRUEBA, servidor({ '01': [F('a', 40.05, -4.04, 1), F('b', 40.06, -4.05, 1), F('c', 40.05, -4.06, 1)], '02': [F('d', 40.19, -4.05, 1)] }, pedidas));
  assert.deepEqual([una.radio, una.faltan, pedidas], [10, false, ['01', '02']]);

  pedidas.length = 0;
  // A 10 km solo hay dos abiertas; la tercera, a unos 16
  const por = { '01': [F('a', 40.05, -4.04, 1), F('b', 40.06, -4.05, 1), F('cerrada', 40.05, -4.06, 1, 'L-D: 01:00-02:00')], '02': [F('d', 40.19, -4.05, 1)], '03': [F('e', 40.28, -4.05, 1)] };
  const dos = await pedirCerca(AQUI, que, PRUEBA, servidor(por, pedidas));
  assert.deepEqual([dos.radio, pedidas, dos.datos!.actualizado], [20, ['01', '02', '03'], 1]);
  assert.equal((await pedirCerca(AQUI, { ...que, soloAbiertas: false }, PRUEBA, servidor(por))).radio, 10, 'contando las cerradas, no hace falta');
});

test('cerca: si falta una provincia, las demás y se dice; si no llega ninguna, error', async () => {
  const r = await pedirCerca(AQUI, que, PRUEBA, servidor({ '01': [F('a', 40.05, -4.04, 1)] }));
  assert.deepEqual([r.faltan, r.radio, r.datos!.estaciones.length], [true, 30, 1]);
  await assert.rejects(pedirCerca(AQUI, que, PRUEBA, servidor({})), /sin red/);
  assert.deepEqual(await pedirCerca([50, -30], que, PRUEBA, servidor({})), { datos: null, radio: 30, faltan: false });
});

test('cerca: la más cercana y la precisión', () => {
  const { lista } = buscar([F('barata', 40.1, -4.05, 1.1), F('cerca cara', 40.051, -4.05, 1.5), F('cerca', 40.051, -4.05, 1.4)], [[AQUI]], 10, '95', que.ahora, true);
  assert.deepEqual([lista[0].marca, masCerca(lista)!.marca, masCerca([])], ['barata', 'cerca', null]);
  assert.deepEqual([4, 23, 995, 3400].map(precision), ['10 m', '30 m', '1000 m', '3 km']);
});

test('cerca: la posición solo se pide al tocar y nunca se guarda ni se manda', () => {
  const pagina = readFileSync('src/pages/gasolineras.astro', 'utf8');
  assert.equal(pagina.match(/getCurrentPosition/g)?.length, 1);
  assert.ok(!/watchPosition/.test(pagina));
  assert.equal(pagina.match(/setItem\(/g)?.length, 1);
  assert.ok(pagina.includes('setItem(GASOLINA_KEY, JSON.stringify({ tipo, donde }))'));
});
