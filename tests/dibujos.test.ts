import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { DIBUJOS, DISFRACES } from '../src/lib/escena.ts';

const dir = new URL('../src/assets/portada/', import.meta.url);

/** Ancho y alto de un WebP con transparencia (cabecera VP8X) */
function webp(archivo: string): [number, number] {
  const b = readFileSync(new URL(archivo, dir));
  assert.equal(b.toString('ascii', 0, 4) + b.toString('ascii', 8, 16), 'RIFFWEBPVP8X', `${archivo} no es un WebP extendido`);
  assert.ok(b[20] & 0x10, `${archivo}: sin fondo transparente`);
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}

test('dibujos: uno por cada estado del tiempo y por cada disfraz, y ninguno de más', () => {
  const esperados = [...DIBUJOS.map((d) => `tiempo-${d}.webp`), ...DISFRACES.flatMap((d) => [`alas-${d}.webp`, `pollito-${d}.webp`])];
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.webp')).sort(), esperados.sort());
  // scripts/dibujos.ts los importa todos: así llegan a /_astro/ y a la copia sin conexión
  const script = readFileSync(new URL('../src/scripts/dibujos.ts', import.meta.url), 'utf8');
  for (const f of esperados) assert.ok(script.includes(`/portada/${f}?url'`), `dibujos.ts no importa ${f}`);
});

test('dibujos: cuadrados y ligeros; el pollito y sus alas, del mismo tamaño', () => {
  for (const d of DIBUJOS) assert.deepEqual(webp(`tiempo-${d}.webp`), [480, 480]);
  // Las alas van encima del cuerpo, en la misma posición: si midieran distinto, no encajarían
  for (const d of DISFRACES) assert.deepEqual([webp(`pollito-${d}.webp`), webp(`alas-${d}.webp`)], [[600, 600], [600, 600]]);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.webp'))) assert.ok(statSync(new URL(f, dir)).size < 20_000, `${f} pesa demasiado`);
});

test('letra: los cinco cortes de Barlow, propios, y su licencia publicada', () => {
  const css = readFileSync(new URL('../src/styles/portada.css', import.meta.url), 'utf8');
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 5);
  for (const u of urls) {
    assert.ok(u.startsWith('../assets/portada/letra/'), `${u}: la CSP solo deja letra propia`);
    assert.equal(readFileSync(new URL(u, new URL('../src/styles/', import.meta.url))).toString('ascii', 0, 4), 'wOF2', u);
  }
  const licencia = readFileSync(new URL('../public/licencias/barlow.txt', import.meta.url), 'utf8');
  assert.ok(licencia.includes('Barlow Project Authors') && licencia.includes('SIL OPEN FONT LICENSE Version 1.1'));
});
