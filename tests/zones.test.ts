import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chooseZone } from '../src/lib/zone-choice.ts';
import { assess, THRESHOLDS, windLevel } from '../src/lib/rules.ts';
import { DEFAULT_ZONE, ZONES, zoneApiPath, zoneById, zonePath, zonesForPicker } from '../src/lib/zones.ts';

test('zonas: ids válidos y únicos, nombres únicos, coordenadas del área de Barcelona', () => {
  assert.equal(DEFAULT_ZONE.id, 'barcelona');
  assert.equal(new Set(ZONES.map((z) => z.id)).size, ZONES.length, 'id repetido');
  assert.equal(new Set(ZONES.map((z) => z.name)).size, ZONES.length, 'nombre repetido');
  for (const z of ZONES) {
    assert.match(z.id, /^[a-z]+(-[a-z]+)*$/, `${z.id}: solo minúsculas sin acentos y guiones`);
    assert.ok(z.lat > 41.2 && z.lat < 41.7 && z.lon > 1.8 && z.lon < 2.6, `${z.id}: fuera del área`);
    assert.equal(Math.round(z.lat * 100) / 100, z.lat, `${z.id}: lat con dos decimales`);
    assert.equal(Math.round(z.lon * 100) / 100, z.lon, `${z.id}: lon con dos decimales`);
  }
});

test('zonas: su página no pisa ninguna otra página de la web', () => {
  const pages = readdirSync(new URL('../src/pages', import.meta.url)).map((f) => f.replace(/\.(astro|ts)$/, ''));
  for (const z of ZONES) assert.ok(!pages.includes(z.id), `/${z.id} ya es otra página`);
  for (const taken of ['beta', 'i', 'logs', 'api', 'invitacion']) assert.equal(zoneById(taken), undefined);
});

test('zonas: direcciones de la página y de la previsión', () => {
  assert.equal(zonePath(DEFAULT_ZONE), '/lluvia');
  assert.equal(zoneApiPath(DEFAULT_ZONE), '/api/lluvia');
  const sabadell = zoneById('sabadell')!;
  assert.equal(zonePath(sabadell), '/sabadell');
  assert.equal(zoneApiPath(sabadell), '/api/lluvia/sabadell');
  const picker = zonesForPicker();
  assert.equal(picker[0], DEFAULT_ZONE);
  assert.equal(picker.length, ZONES.length);
  assert.deepEqual(picker.slice(1).map((z) => z.name), [...picker.slice(1).map((z) => z.name)].sort((a, b) => a.localeCompare(b, 'es')));
});

test('zonas: Terrassa, Mollet, Martorell y Rubí avisan de rachas desde 45 y 60 km/h', () => {
  for (const id of ['terrassa', 'mollet', 'martorell', 'rubi']) {
    assert.deepEqual(zoneById(id)!.gusts, { gustKmh: 45, strongGustKmh: 60 }, id);
  }
  for (const z of ZONES.filter((z) => !['terrassa', 'mollet', 'martorell', 'rubi'].includes(z.id))) {
    assert.equal(z.gusts, undefined, `${z.id}: con los umbrales generales`);
  }
  const hour = (gustKmh: number) => ({ time: '2026-12-10T09:00', rainMm: 0, rainProb: 0, gustKmh });
  const terrassa = zoneById('terrassa')!.gusts;
  assert.equal(windLevel(hour(47)), 'calm', `Barcelona: menos de ${THRESHOLDS.gustKmh}`);
  assert.equal(windLevel(hour(47), terrassa), 'gusts');
  assert.equal(windLevel(hour(62), terrassa), 'strong');
  assert.equal(assess([hour(47)], terrassa)[0].wind, 'gusts');
  assert.equal(assess([hour(47)])[0].wind, 'calm');
});

test('zona que se enseña: la portada, la guardada; una página de zona, la suya', () => {
  assert.deepEqual(chooseZone('barcelona', true, null), { zone: DEFAULT_ZONE, save: false });
  assert.deepEqual(chooseZone('barcelona', true, 'sabadell'), { zone: zoneById('sabadell'), save: false });
  assert.deepEqual(chooseZone('barcelona', true, 'no-existe'), { zone: DEFAULT_ZONE, save: false }, 'zona quitada de la lista');
  // Primera visita por /sabadell: se queda como la tuya (para la app instalada)
  assert.deepEqual(chooseZone('sabadell', false, null), { zone: zoneById('sabadell'), save: true });
  // Ya tenías una: un enlace de otra zona no la cambia
  assert.deepEqual(chooseZone('sabadell', false, 'terrassa'), { zone: zoneById('sabadell'), save: false });
});
