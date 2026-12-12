import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { GRUPOS, HERRAMIENTAS, abiertas, deGrupo, pronto } from '../src/lib/herramientas.ts';
import { parseRoadmap } from '../src/lib/roadmap.ts';

test('herramientas: 4 grupos fijos y en orden', () => {
  assert.deepEqual(
    GRUPOS.map((g) => [g.num, g.nombre]),
    [[1, 'Antes de salir'], [2, 'Por el camino'], [3, 'El finde'], [4, 'Tu moto']],
  );
  for (const h of HERRAMIENTAS) assert.ok(GRUPOS.some((g) => g.num === h.grupo), `${h.id}: grupo ${h.grupo}`);
  // Cada grupo tiene al menos una (abierta o «pronto»): sus casillas se quedan aunque no haya nada abierto
  for (const g of GRUPOS) assert.ok(deGrupo(g.num).length > 0, `${g.nombre} vacío`);
});

test('herramientas: ids únicos y en el formato de las claves de favoritas', () => {
  const ids = HERRAMIENTAS.map((h) => h.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z-]*$/);
});

test('herramientas: cada estado con lo suyo', () => {
  for (const h of HERRAMIENTAS) {
    assert.ok(h.descripcion.length > 0 && h.descripcion.length <= 120, `${h.id}: descripción`);
    if (h.estado === 'pronto') {
      assert.equal(h.ruta, null, `${h.id}: una «pronto» no tiene página`);
    } else {
      assert.match(h.ruta ?? '', /^\/[a-z/-]+$/, `${h.id}: ruta`);
      assert.equal(h.idea, undefined);
    }
    if (h.estado === 'probadores') {
      assert.match(h.ruta ?? '', /^\/beta\//, `${h.id}: la de probadores va bajo /beta (nginx la protege)`);
      assert.match(h.rutaPublica ?? '', /^\/(?!beta)[a-z-]+$/, `${h.id}: falta la página pública`);
    }
  }
  assert.deepEqual(abiertas().map((h) => h.id), ['lluvia', 'ida-y-vuelta']);
  assert.deepEqual(pronto(1), ['Qué me pongo', 'Tráfico', 'ZBE']);
});

test('herramientas: cada «pronto» es una idea de ROADMAP.md', () => {
  const roadmap = parseRoadmap(readFileSync(new URL('../ROADMAP.md', import.meta.url), 'utf8'));
  const ideas = roadmap.sections.find((s) => s.state === 'Ideas')!.tools.map((t) => t.name);
  for (const h of HERRAMIENTAS.filter((x) => x.estado === 'pronto')) {
    assert.ok(ideas.includes(h.idea ?? ''), `${h.id}: «${h.idea}» no está en Ideas de ROADMAP.md`);
  }
});

test('herramientas: los iconos existen', () => {
  const iconos = readFileSync(new URL('../src/components/interfaz/Icono.astro', import.meta.url), 'utf8');
  for (const h of HERRAMIENTAS) assert.ok(iconos.includes(`'${h.icono}':`) || iconos.includes(`  ${h.icono}:`), `${h.id}: falta el icono ${h.icono}`);
  assert.ok(existsSync(new URL('../src/components/interfaz/Icono.astro', import.meta.url)));
});
