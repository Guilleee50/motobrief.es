import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quedaAbierta, sujetar, velocidadFinal } from '../src/lib/hoja.ts';

test('hoja: al soltar, el gesto rápido manda; despacio, lo más cerca', () => {
  assert.equal(quedaAbierta(290, 300, -0.9), true, 'un tirón hacia arriba la abre aunque casi no se haya movido');
  assert.equal(quedaAbierta(10, 300, 0.9), false, 'un tirón hacia abajo la cierra');
  assert.equal(quedaAbierta(100, 300, 0.1), true);
  assert.equal(quedaAbierta(200, 300, -0.1), false);
});

test('hoja: velocidad de los últimos 100 ms; parado, cero', () => {
  assert.equal(velocidadFinal([{ y: 0, t: 0 }, { y: 50, t: 950 }, { y: 100, t: 1000 }], 1010), 1);
  assert.equal(velocidadFinal([{ y: 0, t: 900 }, { y: 80, t: 980 }, { y: 80, t: 980 }], 985), 1, 'un último punto repetido no la borra');
  assert.equal(velocidadFinal([{ y: 0, t: 0 }, { y: 100, t: 50 }], 400), 0);
});

test('hoja: no pasa de los topes', () => {
  assert.deepEqual([sujetar(-40, 300), sujetar(120, 300), sujetar(400, 300)], [0, 120, 300]);
});

test('hoja: el script y el CSS miran la misma medida de pantalla', () => {
  const leer = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const medida = /HAY_HOJA = '(.+)'/.exec(leer('scripts/hoja.ts'))![1];
  assert.ok(leer('styles/portada.css').includes(`@media ${medida} {`), medida);
});
