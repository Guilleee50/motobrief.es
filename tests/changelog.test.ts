import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseChangelog, releaseDate, segments } from '../src/lib/changelog.ts';

test('CHANGELOG.md real: versiones de más nueva a más vieja, todas con cambios', () => {
  const releases = parseChangelog(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'));
  assert.ok(releases.length > 0);
  const num = (v: string) => v.split('.').map(Number);
  for (let i = 1; i < releases.length; i++) {
    const [a, b] = [num(releases[i - 1].version), num(releases[i].version)];
    const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    assert.ok(newer > 0, `${releases[i - 1].version} debería ir antes que ${releases[i].version}`);
    assert.ok(releases[i - 1].date >= releases[i].date, `fechas desordenadas en ${releases[i - 1].version}`);
  }
  for (const r of releases) assert.ok(r.items.length > 0, `${r.version} sin cambios`);
});

test('lee secciones y listas, e ignora la explicación del principio', () => {
  const md = '# Cambios\n\n- **0.X.0**: no es una versión\n\n## 0.2.0 — 2026-12-03\n\n- Uno\n- Dos `www`\n\n## 0.1.0 — 2026-11-28\n\n- Primera\n';
  assert.deepEqual(parseChangelog(md), [
    { version: '0.2.0', date: '2026-12-03', items: [[{ text: 'Uno', code: false }], [{ text: 'Dos ', code: false }, { text: 'www', code: true }]] },
    { version: '0.1.0', date: '2026-11-28', items: [[{ text: 'Primera', code: false }]] },
  ]);
});

test('título de versión mal escrito: error en el build, no una página a medias', () => {
  assert.throws(() => parseChangelog('## 0.2.0 - 2026-12-03\n- Uno\n'), /mal escrito/);
});

test('código dentro de una línea y fecha en castellano', () => {
  assert.deepEqual(segments('`a` y `b`'), [
    { text: 'a', code: true },
    { text: ' y ', code: false },
    { text: 'b', code: true },
  ]);
  assert.deepEqual(segments('**La lluvia está en `/lluvia`** ya'), [
    { text: 'La lluvia está en ', code: false, strong: true },
    { text: '/lluvia', code: true, strong: true },
    { text: ' ya', code: false },
  ]);
  assert.equal(releaseDate('2026-12-03'), '3 de diciembre de 2026');
});
