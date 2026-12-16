import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { momento } from '../src/lib/escena.ts';
import { sol } from '../src/lib/sol.ts';
import { DEFAULT_ZONE } from '../src/lib/zones.ts';
import { zonaPropia, ZONE_KEY } from '../src/lib/zone-choice.ts';

const SCRIPT = readFileSync(new URL('../public/portada.js', import.meta.url), 'utf8');

/** Ejecuta public/portada.js como el navegador, ese día y con ?hora= */
function ejecutar(dia: string, hora: string) {
  const html = { dataset: {} as Record<string, string>, classList: { add: () => {} } };
  const meta = { content: '' };
  const ahora = Date.parse(`${dia}T10:00:00Z`);
  runInNewContext(SCRIPT, {
    document: { documentElement: html, querySelector: () => meta },
    location: { search: hora ? `?hora=${hora}` : '' },
    Date: class extends Date {
      constructor(v: number = ahora) {
        super(v);
      }
    },
    Intl, Math, Number, URLSearchParams,
  });
  return { escena: html.dataset.escena, color: meta.content };
}

test('portada.js: el mismo momento del día que escena.ts, minuto a minuto y todo el año', () => {
  for (let mes = 1; mes <= 12; mes++) {
    const dia = `2027-${String(mes).padStart(2, '0')}-21`;
    const s = sol(dia, DEFAULT_ZONE);
    let distintos = 0;
    for (let m = 0; m < 1440; m++) {
      const hora = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      if (ejecutar(dia, hora).escena !== momento(hora, s)) distintos++;
    }
    assert.ok(distintos <= 3, `${dia}: ${distintos} minutos distintos`);
  }
});

test('portada.js: sin ?hora=, la de Madrid; y la barra del sistema, del color del cielo', () => {
  assert.equal(ejecutar('2026-12-16', '').escena, 'dia', '10:00 UTC son las 11:00');
  const css = readFileSync(new URL('../src/styles/portada.css', import.meta.url), 'utf8');
  for (const [hora, escena] of [['13:00', 'dia'], ['17:15', 'atardecer'], ['21:00', 'noche']]) {
    const r = ejecutar('2026-12-16', hora);
    assert.equal(r.escena, escena);
    const bloque = css.split(escena === 'dia' ? '\n:root {' : `\n:root[data-escena="${escena}"] {`)[1].split('}')[0];
    assert.ok(bloque.includes(`--cielo-arriba: ${r.color};`), `${escena}: ${r.color}`);
  }
});

test('zona de cada uno: la elegida, si no la salida de su trayecto, si no ninguna', () => {
  const T = JSON.stringify({ salida: 'badalona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' });
  const de = (g: Record<string, string>) => zonaPropia((k) => g[k] ?? null)?.id;
  assert.equal(de({ [ZONE_KEY]: 'sabadell', 'dm-trayecto': T }), 'sabadell');
  assert.equal(de({ 'dm-trayecto': T }), 'badalona');
  assert.equal(de({}), undefined);
  assert.equal(de({ [ZONE_KEY]: 'nada' }), undefined);
});
