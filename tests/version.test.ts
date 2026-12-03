import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('versión 0.X.Y (en pruebas hasta la 1.0)', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.match(version, /^0\.\d+\.\d+$/);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, version, 'package-lock.json tiene otra versión: npm install');
});

test('CHANGELOG.md: la versión actual es la primera entrada', () => {
  const { version } = JSON.parse(read('package.json'));
  const first = read('CHANGELOG.md').match(/^## (\S+) — \d{4}-\d{2}-\d{2}$/m);
  assert.ok(first, 'CHANGELOG.md sin entradas «## X.Y.Z — AAAA-MM-DD»');
  assert.equal(first[1], version, `falta la entrada de ${version} en CHANGELOG.md (arriba del todo)`);
});
