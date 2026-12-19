import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HourData } from '../src/lib/forecast.ts';
import { assess, THRESHOLDS } from '../src/lib/rules.ts';
import { columna, LINEA_PUEDE, marcas, PISTA_HORAS, tarjetaDia } from '../src/lib/lluvia.ts';

/** La tarde de las maquetas (19 dic, desde las 19 h): lluvia a las 19, luego suelo mojado y seco a las 23 */
function tarde(): HourData[] {
  const h = (hora: number, d: Partial<HourData>): HourData => ({
    time: `2026-12-19T${String(hora).padStart(2, '0')}:00`,
    rainMm: 0,
    rainProb: 0,
    gustKmh: 20,
    tempC: 14,
    ...d,
  });
  return [
    h(16, {}),
    h(17, {}),
    h(18, {}),
    h(19, { rainMm: 1.5, rainProb: 53, gustKmh: 57, tempC: 13 }),
    h(20, { rainProb: 15, gustKmh: 22 }),
    h(21, { rainProb: 8, gustKmh: 28 }),
    h(22, { gustKmh: 22 }),
    h(23, { gustKmh: 37 }),
  ];
}
const desde19 = () => assess(tarde()).slice(3);

test('lluvia: línea del día por tramos, con su anchura en horas hasta las 24 h', () => {
  const t = tarjetaDia('2026-12-19', desde19());
  assert.equal(t.primera, 19);
  assert.deepEqual(
    t.linea.map((x) => [x.tono, x.desde, x.ancho]),
    [
      ['lluvia', 0, 0.2],
      ['mojado', 0.2, 0.6],
      ['seco', 0.8, 0.2],
    ],
  );
  assert.deepEqual(t.viento.map((x) => [x.tono, x.desde, x.ancho]), [['rachas', 0, 0.2]]);
  assert.deepEqual(t.marcas, [19, 24]);
  assert.match(t.fecha, /^sábado,? 19 de diciembre$/);
});

test('lluvia: la lista dice lo mismo que las maquetas', () => {
  const t = tarjetaDia('2026-12-19', desde19());
  assert.deepEqual(
    t.filas.map((f) => [f.titulo, f.horas, f.extra]),
    [
      ['Lluvia', '19 a 20 h', '1,5 mm'],
      ['Suelo mojado', '20 a 23 h', undefined],
      ['Rachas de hasta 57 km/h', '19 a 20 h', undefined],
    ],
  );
  assert.equal(t.resumen, 'De 19 a 24 h: lluvia, de 19 a 20 h; suelo mojado, de 20 a 23 h; rachas de hasta 57 km/h, de 19 a 20 h');
});

test('lluvia: un día seco entero es una línea; rachas fuertes y frío, con su color', () => {
  const dia: HourData[] = Array.from({ length: 18 }, (_, i) => ({
    time: `2026-12-20T${String(i + 6).padStart(2, '0')}:00`,
    rainMm: 0,
    rainProb: 0,
    gustKmh: i >= 4 && i < 9 ? 71 : 10,
    tempC: i < 2 ? 1 : 8,
  }));
  const t = tarjetaDia('2026-12-20', assess(dia));
  assert.deepEqual(t.marcas, [6, 12, 18, 24]);
  assert.deepEqual(
    t.filas.map((f) => [f.tono, f.titulo, f.horas]),
    [
      ['seco', 'Sin lluvia prevista', '6 a 24 h'],
      ['fuertes', 'Rachas fuertes de hasta 71 km/h', '10 a 15 h'],
      ['frio', 'Frío (1 °C): puede haber hielo', '6 a 8 h'],
    ],
  );
  assert.deepEqual(t.viento.map((x) => x.tono), ['fuertes']);
});

test('lluvia: «puede llover» dice su probabilidad; las marcas no se pisan', () => {
  const dia: HourData[] = [20, 21, 22, 23].map((h) => ({ time: `2026-12-19T${h}:00`, rainMm: 0, rainProb: h === 21 ? 60 : 0, gustKmh: 10 }));
  const t = tarjetaDia('2026-12-19', assess(dia));
  assert.deepEqual(t.filas.map((f) => [f.titulo, f.extra]), [['Puede llover', '60 %']]);
  assert.deepEqual(marcas(20), [20, 24]);
  assert.deepEqual(marcas(9), [9, 12, 18, 24]);
  assert.deepEqual(marcas(16), [16, 24]);
});

test('lluvia: cada columna del hora a hora y su detalle', () => {
  const [c19, c20] = desde19().map(columna);
  assert.equal(c19.hora, '19 h');
  assert.equal(c19.estado, 'Lluvia');
  assert.equal(c19.probabilidad, '53 %');
  assert.equal(c19.alto, 0.53);
  assert.equal(c19.temperatura, '13°');
  assert.equal(c19.racha, '57');
  assert.equal(c19.viento, 'rachas');
  assert.equal(c19.etiqueta, '19 h, Lluvia, 53 %, 13 °C, racha de 57 km/h');
  assert.deepEqual(c19.detalle, { lluvia: '1,5 mm', probabilidad: '53 %', racha: '57 km/h', minima: '13 °C' });
  assert.equal(c20.tono, 'mojado');
  assert.equal(c20.viento, null);
  assert.equal(c20.detalle.lluvia, 'sin lluvia');
});

test('lluvia: sin datos, guiones y sin barra', () => {
  const [c] = assess([{ time: '2026-12-19T19:00', rainMm: 0, rainProb: null, gustKmh: null, tempC: null }]).map(columna);
  assert.deepEqual([c.probabilidad, c.temperatura, c.racha, c.alto], ['–', '–', '–', 0]);
  assert.equal(c.etiqueta, '19 h, Seco');
});

test('lluvia: la línea discontinua y su texto, del umbral de «Puede llover»', () => {
  assert.equal(LINEA_PUEDE, THRESHOLDS.maybeProb / 100);
  assert.ok(PISTA_HORAS.includes(`${THRESHOLDS.maybeProb} %`));
});
