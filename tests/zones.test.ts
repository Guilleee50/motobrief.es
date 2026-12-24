import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { chooseZone } from '../src/lib/zone-choice.ts';
import { assess, THRESHOLDS, windLevel } from '../src/lib/rules.ts';
import { DEFAULT_ZONE, enArea, enCataluna, ZONAS_AREA, ZONAS_CATALUNA, ZONES, zoneApiPath, zoneById, zonePath, zonesForPicker } from '../src/lib/zones.ts';

test('zonas: ids válidos y únicos, nombres únicos, coordenadas de España', () => {
  assert.equal(DEFAULT_ZONE.id, 'barcelona');
  assert.equal(new Set(ZONES.map((z) => z.id)).size, ZONES.length, 'id repetido');
  assert.equal(new Set(ZONES.map((z) => z.name)).size, ZONES.length, 'nombre repetido');
  for (const z of ZONES) {
    assert.match(z.id, /^[a-z]+(-[a-z]+)*$/, `${z.id}: solo minúsculas sin acentos y guiones`);
    const canarias = z.timezone === 'Atlantic/Canary';
    if (enArea(z.id)) assert.ok(z.lat > 41.2 && z.lat < 41.7 && z.lon > 1.8 && z.lon < 2.6, `${z.id}: fuera del área`);
    else if (canarias) assert.ok(z.lat > 27.5 && z.lat < 29.5 && z.lon > -18.2 && z.lon < -13.3, `${z.id}: fuera de Canarias`);
    else assert.ok(z.lat > 35.2 && z.lat < 43.8 && z.lon > -9.4 && z.lon < 4.4, `${z.id}: fuera de España`);
    assert.ok(z.provincia && z.hab > 10_000, z.id);
    assert.equal(Math.round(z.lat * 100) / 100, z.lat, `${z.id}: lat con dos decimales`);
    assert.equal(Math.round(z.lon * 100) / 100, z.lon, `${z.id}: lon con dos decimales`);
  }
});

test('zonas: las 17 de siempre, con sus direcciones guardadas y publicadas', () => {
  assert.deepEqual(
    ZONAS_AREA.map((z) => z.id),
    'barcelona hospitalet badalona santa-coloma cornella sant-boi el-prat castelldefels molins-de-rei sant-cugat rubi martorell sabadell terrassa mollet granollers mataro'.split(' '),
  );
  for (const z of ZONAS_AREA) assert.ok(z.arome && z.timezone === 'Europe/Madrid', z.id);
});

test('zonas: toda España, con las capitales, Canarias con su hora y las 4 provincias catalanas', () => {
  assert.equal(ZONES.length, 157);
  assert.equal(new Set(ZONES.map((z) => z.provincia)).size, 52, '50 provincias, Ceuta y Melilla');
  const canarias = ZONES.filter((z) => z.timezone === 'Atlantic/Canary');
  assert.deepEqual([...new Set(canarias.map((z) => z.provincia))].sort(), ['Las Palmas', 'Santa Cruz de Tenerife']);
  assert.equal(canarias.length, ZONES.filter((z) => ['Las Palmas', 'Santa Cruz de Tenerife'].includes(z.provincia)).length);
  assert.equal(ZONAS_CATALUNA.length, 27);
  assert.ok(enCataluna('girona') && !enCataluna('zaragoza') && !enArea('girona') && !enArea(null));
});

test('zonas: su página no pisa ninguna otra página de la web', () => {
  const pages = readdirSync(new URL('../src/pages', import.meta.url)).map((f) => f.replace(/\.(astro|ts)$/, ''));
  for (const z of ZONES) assert.ok(!pages.includes(z.id), `/${z.id} ya es otra página`);
  for (const taken of ['beta', 'i', 'logs', 'api', 'invitacion']) assert.equal(zoneById(taken), undefined);
});

test('zonas: direcciones de la página y de la previsión', () => {
  assert.equal(zonePath(DEFAULT_ZONE), '/barcelona', '/lluvia es la de cada uno');
  assert.equal(zoneApiPath(DEFAULT_ZONE), '/api/lluvia');
  const sabadell = zoneById('sabadell')!;
  assert.equal(zonePath(sabadell), '/sabadell');
  assert.equal(zoneApiPath(sabadell), '/api/lluvia/sabadell');
  const picker = zonesForPicker(ZONAS_AREA);
  assert.equal(picker[0], DEFAULT_ZONE);
  assert.equal(picker.length, ZONAS_AREA.length);
  assert.equal(zonesForPicker(ZONES.filter((z) => z.provincia === 'Madrid'))[0].id, 'alcala-de-henares', 'sin Barcelona si no está');
  assert.deepEqual(picker.slice(1).map((z) => z.name), [...picker.slice(1).map((z) => z.name)].sort((a, b) => a.localeCompare(b, 'es')));
});

test('zonas: Terrassa, Mollet, Martorell, Rubí y donde no llega AROME HD avisan de rachas desde 45 y 60 km/h', () => {
  for (const id of ['terrassa', 'mollet', 'martorell', 'rubi']) {
    assert.deepEqual(zoneById(id)!.gusts, { gustKmh: 45, strongGustKmh: 60 }, id);
  }
  for (const z of ZONES.filter((z) => !z.arome)) assert.deepEqual(z.gusts, { gustKmh: 45, strongGustKmh: 60 }, z.id);
  for (const z of ZONES.filter((z) => z.arome && !['terrassa', 'mollet', 'martorell', 'rubi'].includes(z.id))) {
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
