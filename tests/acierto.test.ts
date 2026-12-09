import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../api/db.ts';
import {
  allScores,
  metricsText,
  meteocatQuery,
  parseMeteocat,
  purge,
  saveForecast,
  saveMeasures,
  score,
  snapshotTargets,
  STATIONS,
  type Measure,
} from '../api/acierto.ts';
import type { HourStatus } from '../src/lib/rules.ts';
import { zoneById } from '../src/lib/zones.ts';

const status = (time: string, over: Partial<HourStatus> = {}): HourStatus => ({
  time,
  level: 'dry',
  wetRoad: false,
  rainMm: 0,
  rainProb: 0,
  wind: 'calm',
  gustKmh: 10,
  tempC: 8,
  cold: false,
  ...over,
});
const day = (d: string, over: Record<number, Partial<HourStatus>> = {}) =>
  Array.from({ length: 24 }, (_, h) => status(`${d}T${String(h).padStart(2, '0')}:00`, over[h]));

test('acierto: cada zona con estaciones existe en zones.ts', () => {
  for (const z of Object.keys(STATIONS)) assert.ok(zoneById(z), z);
  assert.deepEqual(STATIONS.barcelona, ['X4', 'X8']);
});

test('acierto: qué previsión se guarda (la hora siguiente; a las 21 h, todo mañana)', () => {
  assert.deepEqual(snapshotTargets('2026-12-10T08:05'), [{ plazo: 'hoy', hours: ['2026-12-10T09:00'] }]);
  const evening = snapshotTargets('2026-12-10T21:00');
  assert.equal(evening[1].plazo, 'vispera');
  assert.equal(evening[1].hours.length, 24);
  assert.equal(evening[1].hours[0], '2026-12-11T00:00');
  assert.deepEqual(snapshotTargets('2026-12-10T23:40')[0].hours, ['2026-12-11T00:00']);
});

test('acierto: la primera previsión guardada es la que cuenta', () => {
  const db = openDb(':memory:');
  assert.equal(saveForecast(db, 'sabadell', 'hoy', ['2026-12-10T09:00'], day('2026-12-10', { 9: { level: 'rain', rainMm: 1 } }), 'a'), 1);
  assert.equal(saveForecast(db, 'sabadell', 'hoy', ['2026-12-10T09:00'], day('2026-12-10'), 'b'), 0);
  assert.equal(saveForecast(db, 'sabadell', 'hoy', ['2026-12-12T09:00'], day('2026-12-10'), 'c'), 0, 'fuera de la previsión');
  const row = db.prepare('SELECT nivel, guardada FROM previsiones').get() as { nivel: string; guardada: string };
  assert.deepEqual({ ...row }, { nivel: 'rain', guardada: 'a' });
});

test('acierto: lecturas de Meteocat -> hora local de la zona; lluvia solo con las dos medias horas', () => {
  const rows = [
    // Sabadell (XF), 07:00 y 07:30 UTC = 8 h en Madrid (invierno)
    { codi_estacio: 'XF', codi_variable: '35', data_lectura: '2026-12-10T07:00:00.000', valor_lectura: '0.3' },
    { codi_estacio: 'XF', codi_variable: '35', data_lectura: '2026-12-10T07:30:00.000', valor_lectura: '0.1' },
    { codi_estacio: 'XF', codi_variable: '50', data_lectura: '2026-12-10T07:00:00.000', valor_lectura: '35.2' },
    { codi_estacio: 'XF', codi_variable: '50', data_lectura: '2026-12-10T07:30:00.000', valor_lectura: '44.6' },
    { codi_estacio: 'XF', codi_variable: '42', data_lectura: '2026-12-10T07:00:00.000', valor_lectura: '1.4' },
    { codi_estacio: 'XF', codi_variable: '42', data_lectura: '2026-12-10T07:30:00.000', valor_lectura: '0.9' },
    // 08:00 UTC: solo media hora de lluvia (aún no está completa)
    { codi_estacio: 'XF', codi_variable: '35', data_lectura: '2026-12-10T08:00:00.000', valor_lectura: '0' },
    // Barcelona: solo una de sus dos estaciones -> sin lluvia
    { codi_estacio: 'X4', codi_variable: '35', data_lectura: '2026-12-10T07:00:00.000', valor_lectura: '0.2' },
    { codi_estacio: 'X4', codi_variable: '35', data_lectura: '2026-12-10T07:30:00.000', valor_lectura: '0.2' },
  ];
  const { byZone, latest } = parseMeteocat(rows);
  assert.deepEqual(byZone.get('sabadell')?.get('2026-12-10T08:00'), { mm: 0.4, racha: 44.6, temp: 0.9 });
  assert.equal(byZone.get('sabadell')?.get('2026-12-10T09:00')?.mm, null);
  assert.equal(byZone.get('barcelona')?.get('2026-12-10T08:00')?.mm, null);
  assert.equal(latest, Date.parse('2026-12-10T07:00:00Z'));
  assert.match(meteocatQuery(new Date('2026-12-08T09:00:00Z')), /data_lectura\+%3E%3D\+%272026-12-08T09%3A00%3A00%27/);
});

test('acierto: lluvia, días, rachas y frío, con la hora de al lado', () => {
  const db = openDb(':memory:');
  // Previsto: «Lluvia» a las 10 y a las 20 h; «Puede llover» a las 15; rachas a las 12; frío por la mañana
  const fc = day('2026-12-10', {
    5: { tempC: 2 },
    10: { level: 'rain', rainMm: 1 },
    12: { wind: 'gusts', gustKmh: 55 },
    15: { level: 'maybe', rainProb: 50 },
    20: { level: 'rain', rainMm: 1 },
  });
  saveForecast(db, 'sabadell', 'hoy', fc.map((s) => s.time), fc, 'x');
  // Medido: llueve a las 11 (al lado de la de las 10) y a las 15; racha de 48 a las 13; 0,5 °C a las 7
  const measured = new Map<string, Measure>();
  for (let h = 0; h < 24; h++) {
    const hora = `2026-12-10T${String(h).padStart(2, '0')}:00`;
    measured.set(hora, { mm: h === 11 ? 2 : h === 15 ? 0.4 : 0, racha: h === 13 ? 48 : 20, temp: h === 7 ? 0.5 : 6 });
  }
  saveMeasures(db, new Map([['sabadell', measured]]));
  const s = score(db, 'sabadell', 'hoy', '2026-11-10T00:00');
  assert.equal(s.horas, 24);
  assert.equal(s.lluviaHoras, 2);
  assert.equal(s.lluviaDetectadas, 1, 'la de las 11, por la «Lluvia» de las 10');
  assert.equal(s.lluviaAvisos, 2);
  assert.equal(s.lluviaFalsas, 1, 'la de las 20 h');
  assert.equal(s.csi, Math.round((1 / 3) * 1000) / 1000);
  assert.deepEqual([s.puedeHoras, s.puedeConLluvia], [1, 1]);
  assert.deepEqual([s.dias, s.diasLluvia, s.diasSinAviso, s.diasAvisoSeco], [1, 1, 0, 0]);
  assert.deepEqual([s.rachasHoras, s.rachasDetectadas, s.rachasAvisos, s.rachasFalsas], [1, 1, 1, 0]);
  assert.deepEqual([s.frioMananas, s.frioDetectadas, s.frioAvisos, s.frioFalsas], [1, 1, 1, 0]);

  // Lo medido llega después: sin lluvia medida, la hora no cuenta (pero una racha sí se guarda)
  saveMeasures(db, new Map([['sabadell', new Map([['2026-12-10T11:00', { mm: null, racha: 50, temp: null }]])]]));
  assert.equal(score(db, 'sabadell', 'hoy', '2026-11-10T00:00').lluviaHoras, 2, 'no borra la lluvia que ya había');

  const text = metricsText(allScores(db, '2026-12-10T23:00'), { lastForecastSaved: 1, latestMeasured: 2, meteocatErrors: 0, forecastErrors: 3 });
  assert.match(text, /^motobrief_acierto_csi\{zona="sabadell",plazo="hoy"\} 0\.333$/m);
  assert.match(text, /^motobrief_acierto_lluvia_horas\{zona="barcelona",plazo="vispera"\} 0$/m);
  assert.doesNotMatch(text, /motobrief_acierto_csi\{zona="barcelona"/, 'sin nada que puntuar, sin CSI');
  assert.match(text, /^motobrief_acierto_prevision_errores_total 3$/m);
  // Sin rachas medidas (estación sin anemómetro), sin métricas de rachas
  assert.doesNotMatch(text, /motobrief_acierto_rachas_horas\{zona="barcelona"/);
  assert.match(text, /^motobrief_acierto_rachas_horas\{zona="sabadell",plazo="hoy"\} 2$/m, "la de las 13 h y la de 50 km/h de las 11 h");

  purge(db, '2028-01-20T00:00'); // más de 400 días después: fuera
  assert.equal((db.prepare('SELECT count(*) AS n FROM medidas').get() as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT count(*) AS n FROM previsiones').get() as { n: number }).n, 0);
});
