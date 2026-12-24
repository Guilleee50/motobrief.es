import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Ni Astro ni Node comprueban los tipos: un nombre sin importar compila y falla en el navegador (pasó con
// zoneById en Ida y vuelta, 0.43.0). Aquí se miran los de los módulos de zonas, que usa casi toda la web.
const LIB = new URL('../src/lib/', import.meta.url);
const nombres = ['zones.ts', 'zone-choice.ts', 'buscador.ts', 'commute.ts'].flatMap((f) =>
  [...readFileSync(new URL(f, LIB), 'utf8').matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]),
).filter((n) => /[A-Z]/.test(n)); // las palabras corrientes (`detalle`) son también variables de otros sitios

test('todo lo que se usa de las zonas está importado', () => {
  assert.ok(nombres.includes('zoneById') && nombres.length > 15);
  const src = new URL('../src/', import.meta.url);
  let mirados = 0;
  for (const f of readdirSync(src, { recursive: true }) as string[]) {
    if (!/\.(astro|ts)$/.test(f)) continue;
    const todo = readFileSync(new URL(f.split('/').map(encodeURIComponent).join('/'), src), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    // En un .astro, la cabecera y cada <script> importan por su cuenta
    const partes = f.endsWith('.astro') ? todo.split(/<script[^>]*>/) : [todo];
    for (const p of partes) {
      for (const n of nombres) {
        if (!new RegExp(`(?<![.\\w-])${n}\\s*[(.)\\[]`).test(p)) continue;
        mirados++;
        assert.match(p, new RegExp(`import [^;]*\\b${n}\\b[^;]* from|(const|function|let) ${n}\\b|[(,{]\\s*${n}\\s*[,:)}].*=>`), `${f}: ${n} sin importar`);
      }
    }
  }
  assert.ok(mirados > 30);
});
