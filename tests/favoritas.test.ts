import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { esNoche } from '../src/lib/portada.ts';
import { abiertas } from '../src/lib/herramientas.ts';

const SCRIPT = readFileSync(new URL('../public/favoritas.js', import.meta.url), 'utf8');

/** Ejecuta public/favoritas.js como el navegador (localStorage, ?hora=) y devuelve las clases de <html> */
function clases(guardado: Record<string, string>, hora: string): string[] {
  const html = { className: 'navidad' };
  runInNewContext(SCRIPT, {
    window: { localStorage: { getItem: (k: string) => guardado[k] ?? null } },
    location: { search: `?hora=${hora}` },
    document: { documentElement: html },
    URLSearchParams,
    Intl,
    Date,
    JSON,
    Number,
    Array,
  });
  return html.className.split(/\s+/).filter(Boolean);
}

const T = { salida: 'badalona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };

test('favoritas.js: favoritas, trayecto y primera visita', () => {
  assert.deepEqual(clases({}, '07:50'), ['navidad', 'sin-trayecto', 'primera-visita']);
  assert.deepEqual(clases({ 'dm-favoritas': '["lluvia","ida-y-vuelta"]', 'dm-trayecto': JSON.stringify(T) }, '07:50'), [
    'navidad',
    'fav-lluvia',
    'fav-ida-y-vuelta',
    'con-favoritas',
  ]);
  // Ids raros no se convierten en clases
  assert.deepEqual(clases({ 'dm-favoritas': '["lluvia","<x>","",3]' }, '07:50'), ['navidad', 'fav-lluvia', 'con-favoritas', 'sin-trayecto']);
  assert.deepEqual(clases({ 'dm-favoritas': '{roto' }, '07:50'), ['navidad', 'sin-trayecto', 'primera-visita']);
});

test('favoritas.js: el trayecto antes de migrar (Ida y vuelta) ya cuenta; quitado, no', () => {
  const viejo = JSON.stringify({ ida: '08:00', vuelta: '18:30', minutes: 30, from: 'badalona', to: 'barcelona' });
  assert.deepEqual(clases({ 'mb-ida-vuelta': viejo }, '07:50'), ['navidad']);
  assert.deepEqual(clases({ 'mb-ida-vuelta': viejo, 'dm-trayecto': 'ninguno' }, '07:50'), ['navidad', 'sin-trayecto', 'primera-visita']);
});

test('favoritas.js: noche con la misma regla que esNoche()', () => {
  for (const hora of ['07:50', '18:59', '19:00', '19:59', '20:00', '22:00', '23:59', '00:30']) {
    const conT = clases({ 'dm-trayecto': JSON.stringify(T) }, hora).includes('noche');
    assert.equal(conT, esNoche(`2026-12-14T${hora}`, T), `con trayecto a las ${hora}`);
    const sinT = clases({}, hora).includes('noche');
    assert.equal(sinT, esNoche(`2026-12-14T${hora}`, null), `sin trayecto a las ${hora}`);
  }
});

test('favoritas.css: reglas para cada herramienta abierta', () => {
  const css = readFileSync(new URL('../src/pages/favoritas.css.ts', import.meta.url), 'utf8');
  assert.ok(css.includes('abiertas()'), 'sale del registro');
  assert.ok(abiertas().length > 0);
});
