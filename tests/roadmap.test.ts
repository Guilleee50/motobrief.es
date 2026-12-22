import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, parseRoadmap } from '../src/lib/roadmap.ts';

test('ROADMAP.md se lee entero: objetivo, las cuatro secciones en orden y herramientas', () => {
  const roadmap = parseRoadmap(readFileSync(new URL('../ROADMAP.md', import.meta.url), 'utf8'));
  assert.match(roadmap.goal, /^Herramientas gratuitas/);
  assert.deepEqual(roadmap.sections.map((s) => s.state), [...STATES]);
  for (const s of roadmap.sections) assert.ok(s.tools.length > 0, `${s.state} vacía`);
  const done = roadmap.sections[0].tools;
  assert.deepEqual(done[0], {
    name: '¿Llueve para ir en moto?',
    href: '/lluvia',
    note: null,
    text: done[0].text,
  });
  assert.equal(done.find((t) => t.name === 'Ida y vuelta')?.note, null, 'para todos desde la 0.30.0');
  assert.equal(done.find((t) => t.name === 'Avisos en el móvil')?.note, 'probadores');
});

test('ROADMAP.md: lo mal escrito da error en vez de desaparecer', () => {
  assert.throws(() => parseRoadmap('Objetivo: x\n## Pronto\n'), /sección desconocida/);
  assert.throws(() => parseRoadmap('Objetivo: x\n## Hecho\n- Sin negrita: y\n'), /mal escrita/);
  assert.throws(() => parseRoadmap('## Hecho\n'), /Objetivo/);
  // Enlaces solo a la propia web
  assert.throws(() => parseRoadmap('Objetivo: x\n## Hecho\n- **[A](https://evil.example)**: y\n'), /mal escrita/);
});
