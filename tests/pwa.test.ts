import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const pub = (path: string) => new URL(`../public${path}`, import.meta.url);

/** Ancho y alto de un PNG (cabecera IHDR) */
function pngSize(path: string): [number, number] {
  const buf = readFileSync(pub(path));
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${path} no es un PNG`);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('manifest: iconos que existen y miden lo que dicen', () => {
  const manifest = JSON.parse(readFileSync(pub('/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  const purposes = new Set();
  for (const icon of manifest.icons) {
    const [w, h] = pngSize(icon.src);
    assert.equal(`${w}x${h}`, icon.sizes, `${icon.src} no mide ${icon.sizes}`);
    purposes.add(icon.purpose);
  }
  assert.ok(purposes.has('any') && purposes.has('maskable'));
});

test('imágenes del <head>: icono de iPhone e imagen al compartir', () => {
  assert.deepEqual(pngSize('/apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(pngSize('/og.png'), [1200, 630]);
  const layout = readFileSync(new URL('../src/layouts/Layout.astro', import.meta.url), 'utf8');
  for (const ref of ['/apple-touch-icon.png', '/manifest.webmanifest', '/og.png']) {
    assert.ok(layout.includes(ref), `Layout.astro no enlaza ${ref}`);
    assert.ok(existsSync(pub(ref)), `falta public${ref}`);
  }
});
