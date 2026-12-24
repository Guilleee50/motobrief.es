import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
const css = leer('src/styles/paisaje.css');
const paisaje = leer('src/components/portada/Paisaje.astro');

/** Variables de color de cada escena (la de día es la de :root) */
function colores(escena: string): Record<string, string> {
  const selector = escena === 'dia' ? ':root' : `:root[data-escena="${escena}"]`;
  const bloque = css.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';
  return Object.fromEntries([...bloque.matchAll(/--([\w-]+): (#[0-9a-f]{6}|var\([\w-]+\));/g)].map((m) => [m[1], m[2]]));
}
const ESCENAS = ['dia', 'atardecer', 'noche', 'lluvia'];

const luz = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('paisaje: las cuatro escenas cambian los mismos colores', () => {
  const claves = Object.keys(colores('dia')).sort();
  assert.equal(claves.length, 12);
  for (const e of ESCENAS) assert.deepEqual(Object.keys(colores(e)).sort(), claves, e);
});

test('paisaje: cada pieza del dibujo toma su color de las variables, sin colores fijos ni style', () => {
  assert.ok(!/(fill|stroke|stop-color)="#/.test(paisaje), 'los colores, en paisaje.css');
  for (const archivo of [paisaje, leer('src/components/portada/Cartel.astro')]) {
    const marcado = archivo.split('\n---\n')[1];
    assert.ok(!/\sstyle=|<style|<script/.test(marcado), 'la CSP bloquea los estilos y scripts en línea');
  }
  for (const c of ['cielo-arriba', 'cielo-medio', 'cielo-horizonte', 'monte', 'cerca', 'ciudad', 'ventana', 'ventana-templo', 'campo', 'campo-cerca', 'carretera', 'borde']) {
    assert.ok(new RegExp(`class="${c}"`).test(paisaje), `nadie usa ${c}`);
    assert.ok(css.includes(`var(--${c})`), `${c} sin regla`);
  }
});

test('paisaje: el texto blanco se lee en el cielo (AA) en los cuatro momentos', () => {
  for (const e of ESCENAS) {
    const c = colores(e);
    assert.ok(contraste('#ffffff', c['cielo-arriba']) >= 4.5, `${e}: texto normal, arriba`);
    // Hasta el 72 % del cielo solo llega texto grande (3:1); el pequeño va más arriba
    assert.ok(contraste('#ffffff', c['cielo-medio']) >= 3, `${e}: texto grande, en medio`);
  }
  assert.ok(contraste('#16304c', '#ffffff') >= 4.5, 'carteles');
});

test('paisaje: uno para Barcelona y otro para las demás ciudades, y solo se ve uno', () => {
  for (const clase of ['de-barcelona', 'de-ciudad']) assert.equal(paisaje.split(`<g class="${clase}">`).length, 2, clase);
  assert.match(css, /\.de-ciudad,\n:root\[data-paisaje="ciudad"\] \.de-barcelona \{ display: none; \}/);
  assert.match(css, /:root\[data-paisaje="ciudad"\] \.de-ciudad \{ display: inline; \}/);
});
