import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import datos from '../src/data/rutas.json' with { type: 'json' };
import { diasRuta, horaEn, leerRutas, mejorDia, mejorRuta, notaHora, openMeteoRutasPath, peorDe, porCercania, puntosDe, RUTAS, rutaPorId, rutasDe, titularRuta, ZONAS_RUTAS, type Horas } from '../src/lib/rutas.ts';
import { GENERALES, linea, marco } from '../src/lib/mapa.ts';
import { zoneById } from '../src/lib/zones.ts';
import type { HourStatus } from '../src/lib/rules.ts';

const hora = (time: string, x: Partial<HourStatus> = {}): HourStatus => ({
  time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC: 12, cold: false, ...x,
});
/** 6 días desde el martes 22 dic 2026; `cambia` por "DD-HH" */
const semana = (cambia: (d: number, h: number) => Partial<HourStatus> = () => ({})): Horas =>
  Array.from({ length: 144 }, (_, i) => {
    const d = 22 + Math.floor(i / 24);
    return hora(`2026-12-${d}T${String(i % 24).padStart(2, '0')}:00`, cambia(d, i % 24));
  });
const R = RUTAS[0];
const AHORA = '2026-12-22T08:10';

test('RUTAS coincide con los datos generados (tools/generar-rutas.py)', () => {
  assert.deepEqual(RUTAS.map(({ id, nombre, km, alto, bajo }) => ({ id, nombre, km, alto, bajo })), datos.rutas.map(({ id, nombre, km, alto, bajo }) => ({ id, nombre, km, alto, bajo })));
});

test('consulta de cada zona: dos puntos por ruta con su altura, su hora y un día de más', () => {
  assert.equal(ZONAS_RUTAS.flatMap((z) => rutasDe(z.id)).length, RUTAS.length);
  for (const z of ZONAS_RUTAS) {
    const q = new URL(openMeteoRutasPath(z.id), 'https://x').searchParams;
    for (const k of ['latitude', 'longitude', 'elevation']) assert.equal(q.get(k)!.split(',').length, 2 * rutasDe(z.id).length);
    assert.equal(q.get('forecast_days'), '6');
    assert.equal(q.get('timezone'), z.id === 'islas' ? 'Europe/Madrid,Europe/Madrid,Atlantic/Canary,Atlantic/Canary' : 'Europe/Madrid');
  }
  assert.equal(puntosDe('cataluna').length, 14);
});

test('de más cerca a más lejos de tu ciudad', () => {
  const primera = (id: string) => porCercania(RUTAS, zoneById(id)!)[0].id;
  assert.deepEqual(['madrid', 'sevilla', 'arona', 'palma', 'oviedo', 'zaragoza', 'girona'].map(primera), ['guadarrama', 'grazalema', 'teide', 'tramuntana', 'picos', 'aragon', 'montseny']);
});

test('el Teide va con la hora de Canarias', () => {
  const teide = rutaPorId('teide')!;
  assert.equal(horaEn(teide, '2026-12-22T00:30'), '2026-12-21T23:30');
  assert.equal(horaEn(R, '2026-12-22T00:30'), '2026-12-22T00:30');
  const [d] = diasRuta(teide, semana(), '2026-12-22T11:10');
  assert.equal(d.respuesta, 'De 10 a 18 h', 'son las 10:10 allí y el sol se pone pasadas las 18');
});

test('fuera de Cataluña, rachas desde 45 km/h (40 donde no llega AROME HD)', () => {
  const times = Array.from({ length: 4 }, (_, i) => `2026-12-22T${10 + i}:00`);
  const cruda = (kmh: number) => ({ hourly: { time: times, precipitation: times.map(() => 0), precipitation_probability: times.map(() => 0), wind_gusts_10m: times.map(() => kmh), temperature_2m: times.map(() => 15) } });
  const viento = (zona: 'cataluna' | 'norte' | 'sur', ruta: string, kmh: number) => leerRutas(rutasDe(zona).flatMap(() => [cruda(kmh), cruda(kmh)]), zona).get(ruta)![0].wind;
  assert.deepEqual([viento('cataluna', 'montseny', 47), viento('norte', 'picos', 47), viento('sur', 'cazorla', 42), viento('sur', 'grazalema', 42)], ['calm', 'gusts', 'calm', 'gusts']);
});

test('cuenta lo peor de los dos puntos', () => {
  const t = '2026-12-22T10:00';
  const [h] = peorDe([hora(t, { tempC: 1, cold: true })], [hora(t, { level: 'rain', rainMm: 2, gustKmh: 70, wind: 'strong' })]);
  assert.deepEqual([h.level, h.cold, h.tempC, h.wind, h.gustKmh, h.wetRoad], ['rain', true, 1, 'strong', 70, false]);
});

test('hielo abajo (inversión), arriba o en toda la ruta: dice dónde', () => {
  const con = (alto: number, bajo: number) => {
    const de = (t: number) => semana((_, h) => ({ tempC: h < 11 ? t : 12, cold: h < 11 && t <= 3 }));
    return diasRuta(R, peorDe(de(alto), de(bajo)), AHORA)[0];
  };
  assert.equal(con(5, 1).motivo, 'Puede haber hielo abajo de 9 a 11 h.');
  assert.equal(con(1, 5).motivo, 'Puede haber hielo arriba de 9 a 11 h.');
  assert.equal(con(1, 2).motivo, 'Puede haber hielo de 9 a 11 h.');
  assert.equal(con(1, 15).temperaturas, 'De 1° a 15°');
});

test('notas de una hora', () => {
  const t = '2026-12-22T10:00';
  assert.equal(notaHora(hora(t)), 'buena');
  for (const x of [{ level: 'maybe' }, { wetRoad: true }, { wind: 'gusts' }] as const) assert.equal(notaHora(hora(t, x)), 'regular');
  for (const x of [{ level: 'rain' }, { cold: true }, { wind: 'strong' }] as const) assert.equal(notaHora(hora(t, x)), 'mala');
});

test('hoy y 4 días más: nombres, finde, orientativo y horas de sol', () => {
  const dias = diasRuta(R, semana(), AHORA);
  assert.deepEqual(dias.map((d) => d.nombre), ['Hoy', 'Mañana', 'Jueves', 'Viernes', 'Sábado']);
  assert.deepEqual(dias.map((d) => d.corto), ['Hoy', 'Mié 23', 'Jue 24', 'Vie 25', 'Sáb 26']);
  assert.deepEqual(dias.map((d) => d.orientativo), [false, false, false, true, true]);
  assert.deepEqual(dias.map((d) => d.finde), [false, false, false, false, true]);
  assert.match(dias[0].puesta, /^17:[12]\d$/);
  assert.equal(dias[0].respuesta, 'De 9 a 17 h');
  assert.equal(titularRuta(dias), 'Hoy, de 9 a 17 h', 'si empatan, el primero');
});

test('hielo por la mañana: el rato empieza después y lo dice', () => {
  const [d] = diasRuta(R, semana((_, h) => (h < 11 ? { cold: true, tempC: 1, frioEn: 'arriba' } : {})), AHORA);
  assert.equal(d.nota, 'buena');
  assert.equal(d.respuesta, 'De 11 a 17 h');
  assert.equal(d.motivo, 'Puede haber hielo arriba de 9 a 11 h.');
  assert.equal(d.temperaturas, 'De 1° a 12°');
});

test('lluvia todo el día: no es buen día; y si es todos, ninguno', () => {
  const uno = diasRuta(R, semana((d) => (d === 22 ? { level: 'rain', rainMm: 1 } : {})), AHORA);
  assert.deepEqual([uno[0].nota, uno[0].rato, uno[0].respuesta], ['mala', null, 'No es buen día']);
  assert.equal(titularRuta(uno), 'Mañana, de 9 a 17 h');
  const todos = diasRuta(R, semana(() => ({ level: 'rain', rainMm: 1 })), AHORA);
  assert.equal(mejorDia(todos), null);
  assert.equal(titularRuta(todos), 'Ningún día es bueno');
});

test('un día con pegas solo gana si no hay ninguno bueno', () => {
  const dias = diasRuta(R, semana((d, h) => (d === 24 ? (h >= 13 ? { level: 'rain', rainMm: 1 } : {}) : { wind: 'gusts', gustKmh: 55 })), AHORA);
  assert.equal(dias[0].nota, 'regular');
  assert.equal(dias[0].motivo, 'Rachas de hasta 55 km/h.');
  assert.equal(titularRuta(dias), 'Jueves, de 9 a 13 h');
});

test('por la tarde queda poco día; de noche no se propone hoy', () => {
  for (const h of ['15:30', '22:00']) {
    const dias = diasRuta(R, semana(), `2026-12-22T${h}`);
    assert.deepEqual([dias[0].nota, dias[0].respuesta], [null, 'Queda poco día']);
    assert.equal(titularRuta(dias), 'Mañana, de 9 a 17 h');
  }
  assert.equal(diasRuta(R, semana(), '2026-12-22T12:40')[0].respuesta, 'De 12 a 17 h');
});

test('copia vieja: sin horas no se inventa nada', () => {
  const dias = diasRuta(R, semana().slice(0, 48), AHORA);
  assert.equal(dias[2].respuesta, 'Sin previsión todavía');
  assert.equal(titularRuta(diasRuta(R, [], AHORA)), 'Sin previsión todavía');
});

test('la mejor ruta de todas, y la respuesta con otra forma se rechaza', () => {
  const lluvia = semana(() => ({ level: 'rain', rainMm: 1 }));
  assert.equal(mejorRuta(rutasDe('cataluna'), new Map(RUTAS.map((r) => [r.id, r.id === 'prades' ? semana() : lluvia])), AHORA).id, 'prades');
  assert.throws(() => leerRutas({}, 'cataluna'));
  assert.throws(() => leerRutas([1], 'norte'));
});

test('cada mapa tiene su dibujo de día y de noche, y ninguno pesa demasiado', () => {
  const dir = new URL('../src/assets/rutas/', import.meta.url);
  const esperados = [...Object.values(GENERALES).map((g) => g.fondo), ...RUTAS.map((r) => r.id)].flatMap((id) => [`${id}-claro.webp`, `${id}-oscuro.webp`]);
  assert.deepEqual(readdirSync(dir).sort(), esperados.sort());
  for (const f of esperados) assert.ok(statSync(new URL(f, dir)).size < 150_000, `${f} pesa demasiado`);
});

test('trazados: sin los puntos que no se ven, y con el último', () => {
  const m = marco([[0, 0], [1, 1]], 100, 100, [0, 0, 0, 0]);
  assert.equal(linea(m, [[0, 0], [0.001, 0.001], [0.5, 0.5], [0.999, 0.999], [1, 1]]), 'M0 100L50 50L99.9 0.1L100 0');
});

test('los generales de lib/mapa.ts, iguales que en tools/generar-fondos.py', () => {
  const py = readFileSync(new URL('../tools/generar-fondos.py', import.meta.url), 'utf8');
  for (const [zona, g] of Object.entries(GENERALES)) {
    if (zona === 'cataluna') continue;
    const suyas = rutasDe(zona as keyof typeof GENERALES).map((r) => `'${r.id}'`).join(', ');
    assert.ok(py.includes(`'${g.fondo}': (${g.ancho}, ${g.alto}, (${g.margen.join(', ')}), [${suyas}])`), zona);
  }
});
