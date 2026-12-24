import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import caminosRutas from '../src/data/caminos-rutas.json' with { type: 'json' };
import rutas from '../src/data/rutas.json' with { type: 'json' };
import { CATALUNA, descargar, MINIMO, ORIGEN, respuestas } from '../api/gasolineras.ts';
import {
  ahorro, apertura, bonito, buscar, conVecinas, distancia, dondeCamino, euros, juntar, leerAjustes, leerRespuesta, lejos, MAX_CAMINO_KM, municipio, resumir, tramos, type Camino, type Fila, type Punto,
} from '../src/lib/gasolineras.ts';
import { enArea, kmEntre, zoneById, ZONES } from '../src/lib/zones.ts';

/** Como la manda el Ministerio (solo los campos que se leen) */
const cruda = (x: Record<string, string> = {}) => ({
  'Rótulo': 'BALLENOIL', 'Dirección': 'CALLE HOSTAL DEL PI S/N, S/N', Municipio: "Hospitalet de Llobregat (L')", Latitud: '41,361200', 'Longitud (WGS84)': '2,105000',
  Horario: 'L-D: 24H', 'Tipo Venta': 'P', IDProvincia: '08', 'Precio Gasolina 95 E5': '1,199', 'Precio Gasolina 98 E5': '', ...x,
});
const F = (marca: string, lat: number, lon: number, p95: number | null, p98: number | null = null, horario = 'L-D: 24H'): Fila => [marca, 'C', 'M', lat, lon, horario, p95, p98];
const provincia = (...xs: object[]) => ({ ResultadoConsulta: 'OK', ListaEESSPrecio: xs });

test('gasolineras: resume lo del Ministerio', () => {
  assert.deepEqual(resumir(provincia(cruda())).get('08'), [['Ballenoil', 'Calle Hostal del Pi S/N, S/N', "L'Hospitalet de Llobregat", 41.3612, 2.105, 'L-D: 24H', 1.199, null]]);
  // Canarias, Melilla y Galicia también
  const lejos = [['28,1', '-15,4', '35'], ['35,3', '-2,95', '52'], ['43,36', '-8,4', '15']].map(([Latitud, lon, IDProvincia]) => cruda({ Latitud, 'Longitud (WGS84)': lon, IDProvincia }));
  assert.deepEqual([...resumir(provincia(...lejos)).keys()].sort(), ['15', '35', '52']);
  const fuera = [
    { 'Tipo Venta': 'R' }, // solo socios
    { 'Precio Gasolina 95 E5': '' }, // solo gasóleo
    { 'Precio Gasolina 95 E5': '0,119' }, // error al teclear
    { Latitud: '0' },
    { Latitud: '' },
    { Latitud: '2,105', 'Longitud (WGS84)': '41,3612' }, // cambiadas
    { IDProvincia: '' },
  ];
  assert.equal(resumir(provincia(...fuera.map(cruda))).size, 0);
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
  assert.equal(municipio('Coruña (A)'), 'A Coruña');
  assert.equal(municipio('Sabadell'), 'Sabadell');
});

test('gasolineras: toda España en una petición, y nada de una descarga a medias', async () => {
  const pedidas: string[] = [];
  const red = (por: Record<string, number>, estado = 200) => (async (u: string) => {
    pedidas.push(u);
    const filas = Object.entries(por).flatMap(([IDProvincia, n]) => Array.from({ length: n }, () => cruda({ IDProvincia })));
    return new Response(JSON.stringify(provincia(...filas)), { status: estado });
  }) as unknown as typeof fetch;
  const uno = await descargar(new Map(), red({ '08': MINIMO, '28': 800, '51': 10 }), 100);
  assert.deepEqual(pedidas, [ORIGEN]);
  assert.deepEqual([...uno.porProvincia].sort().map(([p, r]) => [p, r.actualizado, r.estaciones.length]), [['08', 100, MINIMO], ['28', 100, 800], ['51', 100, 10]]);
  await assert.rejects(descargar(new Map(), red({ '08': 40 })), /Solo han llegado 40/);
  await assert.rejects(descargar(new Map(), red({ '08': MINIMO }, 503)), /503/);

  // Una provincia con muchas menos, o que falta: sus precios de antes, con su hora
  const dos = await descargar(uno.porProvincia, red({ '08': MINIMO - 5, '28': 300 }), 200);
  assert.deepEqual([...dos.porProvincia].sort().map(([p, r]) => [p, r.actualizado, r.estaciones.length]), [['08', 200, MINIMO - 5], ['28', 100, 800], ['51', 100, 10]]);
  assert.deepEqual(dos.viejas.sort(), ['28', '51']);
  assert.throws(() => leerRespuesta({ actualizado: 1, estaciones: [] }));
});

test('gasolineras: cada provincia, con las del otro lado de la raya que tocan una de sus ciudades', () => {
  const valdemoro = zoneById('valdemoro')!; // Madrid, junto a Toledo
  const cerca = F('cerca', valdemoro.lat - 0.03, valdemoro.lon, 1.2);
  const lejos = F('lejos', valdemoro.lat - 0.3, valdemoro.lon, 1.1);
  const por = new Map([['28', [F('propia', valdemoro.lat, valdemoro.lon, 1.3)]], ['45', [cerca, lejos]]]);
  assert.deepEqual(conVecinas(por, '28').map((f) => f[0]), ['propia', 'cerca']);
  const rs = respuestas(new Map([...por].map(([p, estaciones]) => [p, { actualizado: 1, estaciones }])));
  assert.ok(!rs.has(''), 'sin Cataluña no se inventa');
  const cat = respuestas(new Map(CATALUNA.map((p, i) => [p, { actualizado: 10 + i, estaciones: [F(p, 41 + i / 10, 2, 1)] }])));
  assert.deepEqual([cat.get('')!.actualizado, cat.get('')!.estaciones.length], [10, 4], 'para las páginas de antes');
  // Al juntar provincias no se repite y manda la hora más vieja
  assert.deepEqual(juntar([rs.get('28')!, rs.get('45')!]).estaciones.map((f) => f[0]), ['propia', 'cerca', 'lejos']);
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

test('gasolineras: distancia al camino, no solo a sus puntos', () => {
  const camino: Punto[] = [[41.4, 2.0], [41.4, 2.2]];
  assert.ok(Math.abs(distancia([41.409, 2.1], camino) - 1) < 0.01);
  assert.ok(Math.abs(distancia([41.409, 2.0], [[41.4, 2.0]]) - 1) < 0.01);
  assert.ok(distancia([41.4, 2.3], camino) > 8, 'más allá del final cuenta hasta el final');
});

test('gasolineras: la más barata abierta, y a igual precio la más cercana', () => {
  const camino: Punto[] = [[41.4, 2.0], [41.4, 2.2]];
  const filas = [F('lejos', 41.5, 2.1, 1.0), F('B', 41.405, 2.1, 1.2), F('A', 41.401, 2.1, 1.2), F('cara', 41.4, 2.1, 1.5, 1.7), F('cerrada', 41.4, 2.1, 1.1, null, 'L-D: 09:00-10:00'), F('duda', 41.4, 2.1, 1.6, null, 'L: 24H')];
  const b = buscar(filas, [camino], 1, '95', '2026-12-22T13:00', true);
  assert.deepEqual(b.lista.map((g) => g.marca), ['A', 'B', 'cara'], 'ni las cerradas ni las de horario dudoso');
  assert.equal(b.normal, 1.2, 'el precio normal cuenta todas');
  assert.equal(b.total, 5);
  assert.equal(buscar(filas, [camino], 1, '95', '2026-12-22T13:00', false).lista[0].marca, 'cerrada');
  assert.deepEqual(buscar(filas, [camino], 1, '98', '2026-12-22T13:00', true).lista.map((g) => g.precio), [1.7]);
  assert.deepEqual(buscar([], [camino], 1, '95', '2026-12-22T13:00', true), { lista: [], normal: null, total: 0 });
});

test('gasolineras: cerca de la salida y de la llegada, dice de cuál', () => {
  const b = buscar([F('A', 41.4, 2.0, 1.3), F('B', 42.0, 2.8, 1.2), F('medio', 41.7, 2.4, 1.0)], [[[41.4, 2.0]], [[42.0, 2.8]]], 5, '95', '2026-12-22T13:00', true);
  assert.deepEqual(b.lista.map((g) => [g.marca, g.cual]), [['B', 1], ['A', 0]]);
});

test('gasolineras: textos', () => {
  assert.equal(euros(1.2), '1,200 €');
  assert.deepEqual([0.02, 0.23, 0.96, 1.84, 3].map(lejos), ['100 m', '200 m', '1 km', '1,8 km', '3 km']);
  const g = buscar([F('A', 41.4, 2, 1.199)], [[[41.4, 2]]], 1, '95', '2026-12-22T13:00', true).lista[0];
  assert.equal(ahorro(g, 1.499), 'En 10 litros, 3,00 € menos que en una de precio normal (1,499 €).');
  assert.equal(ahorro(g, 1.205), '');
  assert.equal(ahorro(g, null), '');
});

test('gasolineras: lo guardado, solo si vale', () => {
  const vale = (d: string) => d === 'zona:sabadell';
  assert.deepEqual(leerAjustes('{"tipo":"98","donde":"zona:sabadell"}', vale), { tipo: '98', donde: 'zona:sabadell' });
  for (const mal of [null, '', 'x', '{"tipo":"97","donde":"zona:x"}', '{"donde":3}']) assert.deepEqual(leerAjustes(mal, vale), { tipo: '95', donde: null });
});

test('caminos: entre todas las ciudades a 30 km o menos (tools/generar-caminos.py), y cada uno pasa por las dos', () => {
  const archivos = new Map<string, Record<string, Camino>>();
  const leer = (a: string) => archivos.get(a) ?? archivos.set(a, existsSync(`public${a}`) ? JSON.parse(readFileSync(`public${a}`, 'utf8')) : {}).get(a)!;
  let n = 0;
  for (const [i, a] of ZONES.entries()) {
    for (const b of ZONES.slice(i + 1)) {
      const d = dondeCamino(a, b);
      assert.deepEqual(dondeCamino(b, a), d, 'en los dos sentidos, el mismo');
      // Justo en el límite, el generador y la web pueden redondear distinto: sin camino, la página busca en las dos puntas
      if (!d || (!enArea(a.id) && kmEntre(a, b) > MAX_CAMINO_KM - 0.1)) continue;
      const k = leer(d.archivo)[d.clave];
      assert.ok(k && k.c.length > 1, d.clave);
      assert.ok(k.p.includes(a.prov) && k.p.includes(b.prov), d.clave);
      for (const z of [a, b]) assert.ok(distancia([z.lat, z.lon], k.c) < 1.5, `${d.clave}: no pasa por ${z.id}`);
      n++;
    }
  }
  assert.ok(n > 400, `${n}`);
  const [bcn, ceuta, algeciras, sevilla] = ['barcelona', 'ceuta', 'algeciras', 'sevilla'].map((x) => zoneById(x)!);
  assert.equal(dondeCamino(ceuta, algeciras), null, 'por mar');
  assert.equal(dondeCamino(bcn, sevilla), null);
  assert.equal(dondeCamino(bcn, bcn), null);
});

test('caminos de Ruta del finde: todas, y pasan por sus sitios', () => {
  const r = caminosRutas as unknown as Record<string, Camino>;
  assert.deepEqual(Object.keys(r), rutas.rutas.map((x) => x.id));
  for (const x of rutas.rutas) {
    assert.ok(r[x.id].p.length > 0 && r[x.id].p.every((p) => /^\d\d$/.test(p)), x.id);
    for (const s of x.sitios) assert.ok(distancia([s.lat, s.lon], r[x.id].c) < 1.5, `${x.id}: ${s.nombre}`);
  }
});
