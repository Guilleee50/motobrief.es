#!/usr/bin/env node
/**
 * Dónde hay gasolineras de cada provincia, en celdas de 0,1°: src/data/gasolineras-celdas.json, para «Cerca
 * de mí» (src/lib/cerca.ts). Uso, con los precios del Ministerio de ese momento o los de un archivo:
 *     node tools/generar-celdas.ts [ministerio.json]
 * Basta repetirlo de vez en cuando: solo se nota si abre una gasolinera en una zona donde su provincia no tenía.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ORIGEN } from '../api/gasolineras.ts';
import { CELDA } from '../src/lib/cerca.ts';
import { resumir } from '../src/lib/gasolineras.ts';

const archivo = process.argv[2];
const texto = archivo ? readFileSync(archivo, 'utf8') : await (await fetch(ORIGEN, { headers: { Accept: 'application/json', 'User-Agent': 'diademoto.com' } })).text();
const provincias = resumir(JSON.parse(texto.replace(/^\uFEFF/, '')));
if (provincias.size !== 52) throw new Error(`Han llegado ${provincias.size} provincias`);

const celdas: Record<string, number[]> = {};
for (const [prov, filas] of [...provincias].sort(([a], [b]) => a.localeCompare(b))) {
  const celda = (x: number) => Math.floor(Number((x / CELDA).toFixed(6)));
  const vistas = [...new Set(filas.map((f) => `${celda(f[3])},${celda(f[4])}`))].map((c) => c.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const t: number[] = [];
  for (const [i, j] of vistas) {
    if (t.at(-3) === i && t.at(-1) === j - 1) t[t.length - 1] = j;
    else t.push(i, j, j);
  }
  celdas[prov] = t;
}
const json = `{\n${Object.entries(celdas).map(([p, t]) => `"${p}":[${t}]`).sort().join(',\n')}\n}\n`;
const dst = new URL('../src/data/gasolineras-celdas.json', import.meta.url);
writeFileSync(dst, json);
console.log(Object.keys(celdas).length, 'provincias,', json.length, 'bytes');
