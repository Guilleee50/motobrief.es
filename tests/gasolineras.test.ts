import { test } from 'node:test';
import assert from 'node:assert/strict';
import caminos from '../src/data/caminos.json' with { type: 'json' };
import rutas from '../src/data/rutas.json' with { type: 'json' };
import { descargar, MINIMO, ORIGEN, PROVINCIAS } from '../api/gasolineras.ts';
import {
  ahorro, apertura, bonito, buscar, caminoEntre, distancia, euros, leerAjustes, leerRespuesta, lejos, municipio, resumir, tramos, type Fila, type Punto,
} from '../src/lib/gasolineras.ts';
import { ZONAS_AREA } from '../src/lib/zones.ts';

/** Como la manda el Ministerio (solo los campos que se leen) */
const cruda = (x: Record<string, string> = {}) => ({
  'Rótulo': 'BALLENOIL', 'Dirección': 'CALLE HOSTAL DEL PI S/N, S/N', Municipio: "Hospitalet de Llobregat (L')", Latitud: '41,361200', 'Longitud (WGS84)': '2,105000',
  Horario: 'L-D: 24H', 'Tipo Venta': 'P', 'Precio Gasolina 95 E5': '1,199', 'Precio Gasolina 98 E5': '', ...x,
});
const provincia = (...xs: object[]) => ({ ResultadoConsulta: 'OK', ListaEESSPrecio: xs });

test('gasolineras: resume lo del Ministerio', () => {
  assert.deepEqual(resumir(provincia(cruda())), [['Ballenoil', 'Calle Hostal del Pi S/N, S/N', "L'Hospitalet de Llobregat", 41.3612, 2.105, 'L-D: 24H', 1.199, null]]);
  const fuera = [
    { 'Tipo Venta': 'R' }, // solo socios
    { 'Precio Gasolina 95 E5': '' }, // solo gasóleo
    { 'Precio Gasolina 95 E5': '0,119' }, // error al teclear
    { Latitud: '0' },
    { Latitud: '' },
  ];
  assert.deepEqual(resumir(provincia(...fuera.map(cruda))), []);
  for (const mal of [null, {}, { ResultadoConsulta: 'ERROR', ListaEESSPrecio: [] }, { ResultadoConsulta: 'OK' }]) assert.throws(() => resumir(mal));
});

test('gasolineras: nombres legibles', () => {
  assert.equal(bonito('AVINGUDA DE LA GENERALITAT, 12'), 'Avinguda de la Generalitat, 12');
  assert.equal(bonito("PASSEIG D'EN BLAI"), "Passeig d'En Blai");
  assert.equal(bonito('CALLE BERNAT METGE DE, 197'), 'Calle Bernat Metge, 197');
  assert.equal(bonito('C/TORRASSA,, 87'), 'C/Torrassa, 87');
  assert.equal(bonito('CARRETERA NACIONAL II KM. 644'), 'Carretera Nacional II km 644');
  assert.equal(bonito('BP'), 'BP');
  assert.equal(bonito('bonArea'), 'bonArea');
  assert.equal(municipio('Bruc (El)'), 'El Bruc');
  assert.equal(municipio('Sabadell'), 'Sabadell');
});

test('gasolineras: descarga las cuatro provincias y no acepta una a medias', async () => {
  const pedidas: string[] = [];
  const red = (n: number, estado = 200) => (async (u: string) => {
    pedidas.push(u);
    return new Response(JSON.stringify(provincia(...Array.from({ length: n }, () => cruda()))), { status: estado });
  }) as unknown as typeof fetch;
  const r = await descargar(red(MINIMO / 4), 123);
  assert.equal(r.actualizado, 123);
  assert.equal(leerRespuesta(JSON.parse(JSON.stringify(r))).estaciones.length, MINIMO);
  assert.deepEqual(pedidas, PROVINCIAS.map((p) => ORIGEN + p));
  await assert.rejects(descargar(red(10)), /Solo han llegado 40/);
  await assert.rejects(descargar(red(500, 503)), /503/);
  assert.throws(() => leerRespuesta({ actualizado: 1, estaciones: [] }));
});

test('gasolineras: horario', () => {
  const de = (h: string, a: string) => apertura(h, a);
  // 2026-12-22 es martes
  assert.deepEqual(de('L-D: 24H', '2026-12-22T03:00'), { abierta: true, texto: 'Abierta 24 h' });
  assert.deepEqual(de('L-D: 06:00-22:00', '2026-12-22T21:59'), { abierta: true, texto: 'Abierta hasta las 22:00' });
  assert.deepEqual(de('L-D: 06:00-22:00', '2026-12-22T22:00'), { abierta: false, texto: 'Cerrada, abre mañana a las 6:00' });
  assert.deepEqual(de('L-D: 06:00-22:00', '2026-12-22T05:00'), { abierta: false, texto: 'Cerrada, abre a las 6:00' });
  // Pasada la medianoche, también del domingo al lunes
  assert.deepEqual(de('L-J: 06:00-01:00; V-S: 24H; D: 06:00-01:00', '2026-12-28T00:30'), { abierta: true, texto: 'Abierta hasta la 1:00' });
  assert.deepEqual(de('L-J: 06:00-22:00; V: 06:00-23:59; S: 24H; D: 00:00-22:00', '2026-12-25T23:59'), { abierta: true, texto: 'Abierta hasta las 22:00' });
  assert.deepEqual(de('L-V: 07:30-13:30 y 16:00-19:00', '2026-12-22T14:00'), { abierta: false, texto: 'Cerrada, abre a las 16:00' });
  assert.deepEqual(de('L-V: 09:00-14:00', '2026-12-26T12:00'), { abierta: false, texto: 'Cerrada, abre el lunes a las 9:00' });
  for (const raro of ['', 'L: 24H', 'L: 06:00-22:00', 'siempre']) assert.equal(tramos(raro), null, raro);
  assert.equal(de('L: 24H', '2026-12-21T12:00').abierta, null);
});

const F = (marca: string, lat: number, lon: number, p95: number | null, p98: number | null = null, horario = 'L-D: 24H'): Fila => [marca, 'C', 'M', lat, lon, horario, p95, p98];
test('gasolineras: distancia al camino, no solo a sus puntos', () => {
  const camino: Punto[] = [[41.4, 2.0], [41.4, 2.2]];
  assert.ok(Math.abs(distancia([41.409, 2.1], camino) - 1) < 0.01);
  assert.ok(Math.abs(distancia([41.409, 2.0], [[41.4, 2.0]]) - 1) < 0.01);
  assert.ok(distancia([41.4, 2.3], camino) > 8, 'más allá del final cuenta hasta el final');
});

test('gasolineras: la más barata abierta, y a igual precio la más cercana', () => {
  const camino: Punto[] = [[41.4, 2.0], [41.4, 2.2]];
  const filas = [F('lejos', 41.5, 2.1, 1.0), F('B', 41.405, 2.1, 1.2), F('A', 41.401, 2.1, 1.2), F('cara', 41.4, 2.1, 1.5, 1.7), F('cerrada', 41.4, 2.1, 1.1, null, 'L-D: 09:00-10:00'), F('duda', 41.4, 2.1, 1.6, null, 'L: 24H')];
  const b = buscar(filas, camino, 1, '95', '2026-12-22T13:00', true);
  assert.deepEqual(b.lista.map((g) => g.marca), ['A', 'B', 'cara'], 'ni las cerradas ni las de horario dudoso');
  assert.equal(b.normal, 1.2, 'el precio normal cuenta todas');
  assert.equal(b.total, 5);
  assert.equal(buscar(filas, camino, 1, '95', '2026-12-22T13:00', false).lista[0].marca, 'cerrada');
  assert.deepEqual(buscar(filas, camino, 1, '98', '2026-12-22T13:00', true).lista.map((g) => g.precio), [1.7]);
  assert.deepEqual(buscar([], camino, 1, '95', '2026-12-22T13:00', true), { lista: [], normal: null, total: 0 });
});

test('gasolineras: textos', () => {
  assert.equal(euros(1.2), '1,200 €');
  assert.deepEqual([0.02, 0.23, 0.96, 1.84, 3].map(lejos), ['100 m', '200 m', '1 km', '1,8 km', '3 km']);
  const g = buscar([F('A', 41.4, 2, 1.199)], [[41.4, 2]], 1, '95', '2026-12-22T13:00', true).lista[0];
  assert.equal(ahorro(g, 1.499), 'En 10 litros, 3,00 € menos que en una de precio normal (1,499 €).');
  assert.equal(ahorro(g, 1.205), '');
  assert.equal(ahorro(g, null), '');
});

test('gasolineras: lo guardado, solo si vale', () => {
  const vale = (d: string) => d === 'zona:sabadell';
  assert.deepEqual(leerAjustes('{"tipo":"98","donde":"zona:sabadell"}', vale), { tipo: '98', donde: 'zona:sabadell' });
  for (const mal of [null, '', 'x', '{"tipo":"97","donde":"zona:x"}', '{"donde":3}']) assert.deepEqual(leerAjustes(mal, vale), { tipo: '95', donde: null });
});

test('caminos.json: todos los pares de zonas y todas las rutas (tools/generar-caminos.py)', () => {
  const t = caminos.trayectos as unknown as Record<string, Punto[]>;
  for (const a of ZONAS_AREA) {
    for (const b of ZONAS_AREA) {
      if (a === b) continue;
      const c = caminoEntre(t, a.id, b.id);
      assert.ok(c && c.length > 1, `${a.id} - ${b.id}`);
      for (const z of [a, b]) assert.ok(distancia([z.lat, z.lon], c) < 1.5, `${a.id} - ${b.id}: no pasa por ${z.id}`);
    }
  }
  assert.equal(Object.keys(t).length, (ZONAS_AREA.length * (ZONAS_AREA.length - 1)) / 2);
  const r = caminos.rutas as unknown as Record<string, Punto[]>;
  assert.deepEqual(Object.keys(r), rutas.rutas.map((x) => x.id));
  for (const x of rutas.rutas) for (const s of x.sitios) assert.ok(distancia([s.lat, s.lon], r[x.id]) < 1.5, `${x.id}: ${s.nombre}`);
});
