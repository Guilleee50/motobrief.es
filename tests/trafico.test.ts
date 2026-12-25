import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import carreteras from '../api/carreteras-rutas.json' with { type: 'json' };
import datos from '../src/data/rutas.json' with { type: 'json' };
import caminos from '../api/carreteras-trayectos.json' with { type: 'json' };
import { avisosRuta, avisosTrayecto, descargar, enTrozo, leerDgt, leerRegistro, leerSct, mismaVia, porVia, resumen, resumenTrayectos, rumbo, type Camino, type Datos, type Trozo } from '../api/trafico.ts';
import { previsionQuedada } from '../src/lib/quedadas.ts';
import { diasRuta, mejorRuta, RUTAS, rutaPorId, type Horas } from '../src/lib/rutas.ts';
import { cabeTrayecto } from '../src/lib/commute.ts';
import { avisosDe, claveTrayecto, desdeCuando, leerProvincia, leerTrafico, reparte, titularTrafico, TRAFICO_API, traficoTrayecto, VIEJO_MS, type Aviso, type AvisoTrayecto, type Trafico, type TraficoTrayecto } from '../src/lib/trafico.ts';
import { zoneById, ZONES } from '../src/lib/zones.ts';

const AHORA = Date.parse('2026-12-25T23:40:00+01:00');
interface Op { via?: string; gestion?: string; causa?: string; sentido?: string; carril?: string; vehiculo?: string; extra?: string; gravedad?: string; desde?: string; hasta?: string; puntos?: [number, number, number][]; calzada?: string }
/** Un registro con la forma de los de la DGT */
const registro = (o: Op = {}) => `<sit:situationRecord xsi:type="sit:X" id="1" version="1">
  ${o.gravedad ? `<sit:severity>${o.gravedad}</sit:severity>` : ''}
  <com:overallStartTime>${o.desde ?? '2026-12-20T08:54:47.000+01:00'}</com:overallStartTime>${o.hasta ? `<com:overallEndTime>${o.hasta}</com:overallEndTime>` : ''}
  ${o.causa ?? '<sit:roadMaintenanceType>roadworks</sit:roadMaintenanceType>'}
  <loc:carriageway><loc:carriageway>${o.calzada ?? 'unspecifiedCarriageway'}</loc:carriageway><loc:lane><loc:laneUsage>${o.carril ?? 'allLanesCompleteCarriageway'}</loc:laneUsage></loc:lane></loc:carriageway>
  <loc:roadName>${o.via ?? 'A-136a'}</loc:roadName><lse:tpegDirectionRoad>${o.sentido ?? 'both'}</lse:tpegDirectionRoad>
  ${(o.puntos ?? [[42.772472, -0.3570315, 5.15], [42.76073, -0.33376965, 0]]).map(([la, lo, pk]) => `<loc:pointCoordinates><loc:latitude>${la}</loc:latitude><loc:longitude>${lo}</loc:longitude></loc:pointCoordinates><lse:kilometerPoint>${pk}</lse:kilometerPoint><lse:municipality>Sallent de G&#225;llego</lse:municipality>`).join('')}
  ${o.vehiculo ? `<com:vehicleType>${o.vehiculo}</com:vehicleType>` : ''}${o.extra ?? ''}
  ${o.gestion ? `<sit:roadOrCarriagewayOrLaneManagementType>${o.gestion}</sit:roadOrCarriagewayOrLaneManagementType>` : ''}
</sit:situationRecord>`;
const NIEVE = '<sit:poorEnvironmentType>snowfall</sit:poorEnvironmentType>';
const leido = (o: Op) => {
  const r = leerRegistro(registro(o), AHORA);
  return r && `${r.nivel}: ${r.texto}`;
};

test('DGT: qué es un corte, qué molesta y qué no es cosa de una moto', () => {
  assert.equal(leido({ gestion: 'roadClosed', causa: NIEVE }), 'corte: Cortada por nieve');
  assert.equal(leido({ gestion: 'carriagewayClosures' }), 'corte: Cortada por obras');
  assert.equal(leido({ gestion: 'carriagewayClosures', sentido: 'positive' }), 'pega: Cortada en un sentido por obras');
  assert.equal(leido({ gestion: 'carriagewayClosures', calzada: 'exitSlipRoad' }), 'obras: Obras', 'solo la salida');
  assert.equal(leido({ causa: `${NIEVE}<sit:winterEquipmentManagementType>useSnowChainsOrTyres</sit:winterEquipmentManagementType>` }), 'corte: Cadenas obligatorias por nieve');
  assert.equal(leido({ causa: NIEVE, gravedad: 'medium' }), 'ojo: Nieve en la calzada');
  assert.equal(leido({ gestion: 'singleAlternateLineTraffic' }), 'pega: Paso alternativo por obras');
  assert.equal(leido({ gestion: 'laneClosures', carril: 'rightLane' }), 'obras: Obras, con un carril cortado');
  assert.equal(leido({ gestion: 'roadClosed', vehiculo: 'anyVehicle' }), 'corte: Cortada por obras');
  // Nada de esto afecta a una moto
  assert.equal(leido({ gestion: 'roadClosed', vehiculo: 'heavyVehicle' }), null);
  assert.equal(leido({ gestion: 'doNotUseSpecifiedLanesOrCarriageways', extra: '<com:widthCharacteristic><com:vehicleWidth>3.0</com:vehicleWidth></com:widthCharacteristic>' }), null);
  assert.equal(leido({ causa: '<sit:vehicleObstructionType>vehicleStuck</sit:vehicleObstructionType>' }), null);
  // Ni lo que aún no ha empezado o ya ha acabado
  assert.equal(leido({ gestion: 'roadClosed', desde: '2026-12-27T08:00:00+01:00' }), null);
  assert.equal(leido({ gestion: 'roadClosed', hasta: '2026-12-25T20:00:00+01:00' }), null);
});

test('DGT: lee la publicación, con sus caracteres raros', () => {
  const xml = `<d2:payload><com:publicationTime>2026-12-25T23:39:15.611+01:00</com:publicationTime>${registro({ causa: NIEVE })}${registro({ vehiculo: 'bus' })}</d2:payload>`;
  const r = leerDgt(xml, AHORA);
  assert.deepEqual([r.total, r.incidencias.length, r.incidencias[0].municipios], [2, 1, ['Sallent de Gállego']]);
  assert.throws(() => leerDgt('<html>mantenimiento</html>', AHORA));
});

const sct = (o: Record<string, string>) => `<gml:featureMember><cite:x fid="1"><gml:coordinates decimal="." cs="," ts=" ">2.23806871,42.01338552</gml:coordinates>${Object.entries({ carretera: 'BV-5301', pk_inici: '1.00', pk_fi: '2.00', sentit: 'Ambdos sentits', descripcio_tipus: 'Obres', ...o }).map(([k, v]) => `<cite:${k}>${v}</cite:${k}>`).join('')}</cite:x></gml:featureMember>`;
test('Trànsit: en castellano y con las mismas reglas', () => {
  const leer = (o: Record<string, string>) => leerSct(sct(o)).incidencias.map((i) => `${i.nivel}: ${i.texto}`)[0];
  assert.equal(leer({ descripcio: 'Calçada tallada', causa: 'Estabilització de talús' }), 'corte: Cortada por desprendimientos');
  assert.equal(leer({ descripcio: 'Calçada tallada', sentit: 'Creixent' }), 'pega: Cortada en un sentido por obras');
  assert.equal(leer({ descripcio: 'Calçada restringida', causa: 'Neteja' }), 'obras: Obras');
  assert.equal(leer({ descripcio: 'Boira densa', causa: 'Boira', descripcio_tipus: 'Meterologia' }), 'pega: Niebla');
  assert.equal(leer({ descripcio: 'Calçada tallada', causa: 'Neu', descripcio_tipus: 'Meterologia' }), 'corte: Cortada por nieve');
  assert.deepEqual(leerSct(sct({ descripcio: 'Calçada tallada' })).incidencias[0].puntos, [[42.01338552, 2.23806871]]);
});

test('la misma carretera, escrita de varias formas', () => {
  for (const [a, b] of [['A-136a', 'A-136'], ['N-260a', 'N-260'], ['C-12 Z', 'C-12'], ['N-IIz', 'N-IIz'], ['ma-10', 'Ma-10']]) assert.equal(mismaVia(a), mismaVia(b));
  assert.notEqual(mismaVia('A-23'), mismaVia('A-230'));
});

test('en la ruta: la misma carretera y el trozo por el que pasa', () => {
  // De oeste a este, unos 8,4 km
  const t: Trozo = { via: 'A-1', puntos: [[40, -4], [40, -3.95], [40, -3.9]] };
  const i = (...puntos: [number, number][]) => ({ via: 'A-1', puntos });
  assert.ok(enTrozo(i([40.001, -3.95]), t));
  assert.ok(enTrozo(i([40, -3.98], [40, -3.92]), t));
  assert.ok(enTrozo(i([40, -4.1], [40, -3.8]), t), 'el tramo cortado es más largo que la ruta');
  assert.ok(enTrozo(i([40, -3.95], [40, -3.7]), t), 'empieza a mitad');
  assert.ok(!enTrozo(i([40, -3.9], [40, -3.7]), t), 'empieza donde la ruta ya se ha desviado');
  assert.ok(!enTrozo(i([40, -3.8], [40, -3.7]), t));
  assert.ok(!enTrozo({ via: 'A-2', puntos: [[40, -3.95]] }, t), 'otra carretera que cruza');
  // Sin nombre en el mapa: solo si está encima
  assert.ok(enTrozo({ via: 'CV-1', puntos: [[40.0005, -3.95]] }, { ...t, via: '' }));
  assert.ok(!enTrozo({ via: 'CV-1', puntos: [[40.003, -3.95]] }, { ...t, via: '' }));
});

test('avisos de una ruta: junta los repetidos, y un corte en cada sentido no es «un sentido»', () => {
  const trozos = (carreteras as unknown as Record<string, Trozo[]>).grazalema;
  const [a, b]: [number, number, number][] = [[36.79, -5.3, 13], [36.8, -5.31, 17]];
  const via = trozos.find((t) => t.via === 'A-2300')!;
  const p = [via.puntos[1], via.puntos[via.puntos.length - 2]];
  const en = (o: Op) => leerRegistro(registro({ via: 'A-2300', puntos: [[p[0][0], p[0][1], a[2]], [p[1][0], p[1][1], b[2]]], gestion: 'carriagewayClosures', ...o }), AHORA)!;
  const uno = avisosRuta([en({ sentido: 'positive' })], trozos);
  assert.deepEqual(uno.map((x) => x.nivel), ['pega']);
  // Obras en los dos: puede ser a ratos; ni se calla ni se da por cerrada
  const obras = avisosRuta([en({ sentido: 'positive' }), en({ sentido: 'negative', desde: '2026-12-02T10:00:00+01:00' })], trozos);
  assert.deepEqual(obras.map((x) => [x.nivel, x.texto, x.lugar, x.desde]), [['ojo', 'Obras con cortes en los dos sentidos, quizá a ratos', 'Sallent de Gállego, km 13 a 17', '2026-12-02T10:00:00+01:00']]);
  // Por un desprendimiento, cortada
  const rocas = '<sit:environmentalObstructionType>rockfalls</sit:environmentalObstructionType>';
  const cortada = avisosRuta([en({ gestion: '', causa: '<sit:roadMaintenanceType>roadworks</sit:roadMaintenanceType>' }), en({ sentido: 'positive', causa: rocas }), en({ sentido: 'negative', causa: rocas })], trozos);
  assert.deepEqual(cortada.map((x) => `${x.nivel}: ${x.texto}`), ['corte: Cortada por desprendimientos', 'obras: Obras']);
});

test('carreteras-rutas.json: todas las rutas, con carreteras a lo largo de su trazado', () => {
  assert.deepEqual(Object.keys(carreteras), RUTAS.map((r) => r.id));
  const km = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((a[0] * Math.PI) / 180));
  for (const r of datos.rutas) {
    const trozos = (carreteras as unknown as Record<string, Trozo[]>)[r.id];
    const suma = trozos.flatMap((t) => t.puntos.slice(1).map((p, i) => km(p as unknown as number[], t.puntos[i] as unknown as number[]))).reduce((a, b) => a + b, 0);
    assert.ok(suma > r.km * 0.88 && suma < r.km * 1.05, `${r.id}: ${suma.toFixed(0)} de ${r.km} km`);
  }
});

test('descarga: nada de una a medias, vieja o que redirige', async () => {
  const pedir = (cuerpo: string, status = 200) => (async () => new Response(cuerpo, { status })) as unknown as typeof fetch;
  const dgt = (n: number, hora: string) => `<d2:payload><com:publicationTime>${hora}</com:publicationTime>${registro({ causa: NIEVE }).repeat(n)}</d2:payload>`;
  assert.equal((await descargar('dgt', pedir(dgt(120, '2026-12-25T23:39:00+01:00')), AHORA)).incidencias.length, 120);
  await assert.rejects(descargar('dgt', pedir(dgt(20, '2026-12-25T23:39:00+01:00')), AHORA), /solo han llegado 20/);
  await assert.rejects(descargar('dgt', pedir(dgt(120, '2026-12-25T20:00:00+01:00')), AHORA), /lo publicado es de/);
  await assert.rejects(descargar('sct', pedir('', 503), AHORA), /HTTP 503/);
});

const trafico = (id: string, avisos: Aviso[], el = AHORA): Trafico => ({ fuentes: { dgt: el, sct: el }, rutas: { [id]: avisos } });
const CORTE: Aviso = { nivel: 'corte', via: 'A-136', texto: 'Cortada por nieve', lugar: '', desde: null };
const OJO: Aviso = { ...CORTE, nivel: 'ojo', texto: 'Nieve en la calzada' };
const horas: Horas = Array.from({ length: 144 }, (_, i) => ({
  time: `2026-12-${22 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC: 12, cold: false,
}));
const HOY = '2026-12-22T08:10';

test('un corte cambia hoy, y los demás días no', () => {
  const r = rutaPorId('aragon')!;
  const [hoy, manana] = diasRuta(r, horas, HOY, [CORTE]);
  assert.deepEqual([hoy.nota, hoy.rato, hoy.respuesta, hoy.motivo], ['mala', null, 'Carretera cortada', 'A-136: cortada por nieve. Seco y sin rachas.']);
  assert.equal(manana.nota, 'buena');
  const [conNieve] = diasRuta(r, horas, HOY, [OJO]);
  assert.deepEqual([conNieve.nota, conNieve.respuesta], ['regular', diasRuta(r, horas, HOY)[0].respuesta], 'las mismas horas, con pegas');
  // Obras o pegas, y sin datos: igual que antes
  for (const x of [[{ ...CORTE, nivel: 'obras' as const }], [{ ...CORTE, nivel: 'pega' as const }], [], null]) assert.deepEqual(diasRuta(r, horas, HOY, x), diasRuta(r, horas, HOY));
});

test('para quien no ha elegido, antes una ruta sin cortes', () => {
  const rutas = [rutaPorId('picos')!, rutaPorId('aragon')!];
  const porRuta = new Map(rutas.map((r) => [r.id, horas]));
  assert.equal(mejorRuta(rutas, porRuta, HOY, (r) => (r.id === 'picos' ? [CORTE] : [])).id, 'aragon');
  assert.equal(mejorRuta(rutas, porRuta, HOY, () => [CORTE]).id, 'picos');
});

test('quedada: el corte cuenta si es hoy', () => {
  const q = { ruta: 'aragon', dia: '2026-12-22', salida: '10:00', vuelta: '14:00' };
  const p = previsionQuedada(q, horas, HOY, [CORTE]);
  assert.ok(p.tipo === 'ok' && p.nota === 'mala' && p.respuesta === 'Mejor no salir' && p.motivo.startsWith('A-136: cortada'));
  const m = previsionQuedada({ ...q, dia: '2026-12-23' }, horas, HOY, [CORTE]);
  assert.ok(m.tipo === 'ok' && m.nota === 'buena');
});

test('datos viejos o que no llegan: null, no «sin avisos»', () => {
  const aragon = rutaPorId('aragon')!;
  assert.deepEqual(avisosDe(trafico('aragon', [CORTE]), aragon, AHORA), [CORTE]);
  assert.deepEqual(avisosDe(trafico('picos', []), aragon, AHORA), []);
  assert.equal(avisosDe(trafico('aragon', [CORTE]), aragon, AHORA + VIEJO_MS + 1), null);
  assert.equal(avisosDe(null, aragon, AHORA), null);
  // Cada zona mira su fuente
  const soloDgt: Trafico = { fuentes: { dgt: AHORA, sct: null }, rutas: {} };
  assert.deepEqual([avisosDe(soloDgt, aragon, AHORA), avisosDe(soloDgt, rutaPorId('montseny')!, AHORA)], [[], null]);
});

test('leerTrafico: lo raro, fuera', () => {
  assert.throws(() => leerTrafico({}));
  const t = leerTrafico({ fuentes: { dgt: 1, sct: 'x' }, rutas: { picos: [CORTE, { nivel: 'otro' }, null], teide: 3 } });
  assert.deepEqual([t.fuentes, t.rutas], [{ dgt: 1, sct: null }, { picos: [CORTE], teide: [] }]);
});

test('desde cuándo', () => {
  const d = (desde: string | null) => desdeCuando({ ...CORTE, desde }, AHORA);
  assert.deepEqual(['2026-12-25T10:55:10+01:00', '2026-12-24T10:00:00+01:00', '2026-12-02T10:00:00+01:00', '2025-06-26T11:44:10+02:00', null].map(d), ['desde hoy', 'desde ayer', 'desde el 2 de diciembre', 'desde junio de 2025', '']);
});

test('nginx y resumen: una respuesta para todos y nada de quien visita', () => {
  const nginx = readFileSync('deploy/nginx.conf', 'utf8');
  const b = nginx.match(/location ~ \^\/api\/\(trafico\/\(\?:rutas\|\[0-9\]\[0-9\]\)\)\$ \{([\s\S]*?)\n    \}/);
  assert.ok(b);
  for (const x of ['limit_except GET { deny all; }', 'proxy_pass http://$trafico/$1;', 'proxy_pass_request_headers off;', 'proxy_pass_request_body off;', 'proxy_cache_key $uri;']) assert.ok(b[1].includes(x), x);
  assert.equal(TRAFICO_API, '/api/trafico/rutas');
  const r = resumen({ dgt: null, sct: null }, carreteras as unknown as Record<string, Trozo[]>);
  assert.deepEqual([r.fuentes, Object.keys(r.rutas).length], [{ dgt: null, sct: null }, RUTAS.length]);
});

// ---- Tráfico en tu trayecto (0.51.0) ----

const CAMINOS = caminos as unknown as Record<string, Camino>;
/** De oeste a este por la A-1, unos 8,4 km. En la DGT, primero donde acaba el tramo y luego donde empieza */
const ESTE: Trozo = { via: 'A-1', puntos: [[40, -4], [40, -3.95], [40, -3.9]] };
const [O, E]: [number, number, number][] = [[40, -3.98, 10], [40, -3.92, 15]];
const enA1 = (o: Op) => leerRegistro(registro({ via: 'A-1', puntos: [E, O], sentido: 'positive', ...o }), AHORA)!;

test('sentido: los que van hacia allí, los que vienen y lo que no se sabe', () => {
  assert.equal(rumbo(enA1({}), ESTE), 1);
  assert.equal(rumbo(enA1({ sentido: 'negative', puntos: [O, E] }), ESTE), -1);
  assert.equal(rumbo(enA1({ sentido: 'both' }), ESTE), 0);
  assert.equal(rumbo(enA1({ puntos: [O] }), ESTE), 0, 'con un punto no se sabe');
  const de = (...is: ReturnType<typeof enA1>[]) => avisosTrayecto(porVia(is), [ESTE]).map((a) => `${a.rumbo} ${a.nivel}: ${a.texto}`);
  const rocas = '<sit:environmentalObstructionType>rockfalls</sit:environmentalObstructionType>';
  const corte = { gestion: 'carriagewayClosures', causa: rocas };
  assert.deepEqual(de(enA1(corte)), ['1 corte: Cortada en tu sentido por desprendimientos']);
  assert.deepEqual(de(enA1({ gestion: 'carriagewayClosures' })), ['1 ojo: Cortada en tu sentido por obras, quizá a ratos']);
  assert.deepEqual(de(enA1({ ...corte, puntos: [O] })), ['0 pega: Cortada en un sentido por desprendimientos'], 'sin saber cuál, no se dice «en tu sentido»');
  assert.deepEqual(de(enA1(corte), enA1({ ...corte, sentido: 'negative', puntos: [O, E] })), ['0 corte: Cortada por desprendimientos'], 'uno en cada sentido');
  assert.deepEqual(de(enA1({}), enA1({ sentido: 'negative', puntos: [O, E] })).sort(), ['-1 obras: Obras', '1 obras: Obras'], 'cada sentido, lo suyo');
  assert.deepEqual(avisosTrayecto(porVia([enA1({ via: 'A-2' })]), [ESTE]), [], 'otra carretera');
});

test('retenciones y accidentes: también, sin minutos', () => {
  assert.equal(leido({ causa: '<sit:abnormalTrafficType>slowTraffic</sit:abnormalTrafficType>' }), 'pega: Retenciones');
  assert.equal(leerSct(sct({ descripcio: 'Retenció', causa: '', descripcio_tipus: 'Retenció' })).incidencias[0].texto, 'Retenciones');
});

test('carreteras-trayectos.json: todos los pares que admite Tu trayecto, y nada más', () => {
  const pares = ZONES.flatMap((a, i) => ZONES.slice(i + 1).filter((b) => cabeTrayecto(a.id, b.id)).map((b) => `${a.id}_${b.id}`));
  assert.deepEqual(Object.keys(CAMINOS).sort(), pares.sort());
  for (const [k, c] of Object.entries(CAMINOS)) {
    if ('mar' in c) continue;
    assert.ok(c.f.length || c.sin, `${k}: sin nadie que avise`);
    assert.ok(c.km > 0 && c.t.every(([via, ps]) => via && ps.length >= 2), k);
  }
  const f = (k: string) => (CAMINOS[k] as { f: string[]; sin?: number });
  assert.deepEqual([f('barcelona_sabadell').f, f('bilbao_santander').f, f('bilbao_santander').sin, f('bilbao_getxo').f], [['sct'], ['dgt'], 1, []]);
  assert.ok('mar' in CAMINOS.algeciras_ceuta);
});

const datosCon = (dgt: ReturnType<typeof enA1>[]): Datos => ({ dgt: { el: AHORA, incidencias: dgt }, sct: { el: AHORA, incidencias: [] } });
const Z = (id: string) => zoneById(id)!;

test('de la provincia a tu trayecto: la ida y la vuelta, según de dónde sales', () => {
  const [clave, c] = Object.entries(CAMINOS).find(([k, x]) => k === 'leganes_toledo' || (!('mar' in x) && x.v.includes('A-42') && k.includes('toledo')))!;
  const t = (c as { t: [string, [number, number][]][] }).t.find(([v]) => v === 'A-42')![1];
  const [p, q] = [t[1], t[t.length - 2]];
  const r = leerRegistro(registro({ via: 'A-42', sentido: 'positive', desde: '2026-12-25T22:00:00+01:00', causa: '<sit:accidentType>accident</sit:accidentType>', puntos: [[q[0], q[1], 30], [p[0], p[1], 20]] }), AHORA)!;
  const [a, b] = clave.split('_').map(Z);
  const prov = resumenTrayectos(datosCon([r]), CAMINOS).get(claveTrayecto(a, b).prov)!;
  const d = leerProvincia(JSON.parse(JSON.stringify(prov)));
  const ida = traficoTrayecto(d, a, b, AHORA)!;
  const vuelta = traficoTrayecto(d, b, a, AHORA)!;
  assert.deepEqual([ida.avisos[0].viaje, vuelta.avisos[0].viaje], ['ida', 'vuelta']);
  assert.deepEqual([...vuelta.vias].reverse(), ida.vias);
  assert.deepEqual([titularTrafico(ida, AHORA).texto, titularTrafico(ida, AHORA).detalle.startsWith('A la ida, accidente (')], ['Accidente en la A-42', true]);
  // Datos viejos: ni avisos ni «Sin avisos»
  assert.equal(traficoTrayecto(d, a, b, AHORA + VIEJO_MS + 1), null);
  assert.equal(traficoTrayecto(null, a, b, AHORA), null);
});

test('una ciudad, el País Vasco y por mar', () => {
  const m = Z('madrid');
  const cerca = enA1({ puntos: [[m.lat + 0.02, m.lon, 5]] });
  const r = resumenTrayectos(datosCon([cerca]), CAMINOS);
  const de = (a: string, b: string) => traficoTrayecto(r.get(claveTrayecto(Z(a), Z(b)).prov)!, Z(a), Z(b), AHORA)!;
  assert.deepEqual([de('madrid', 'madrid').avisos.length, de('madrid', 'madrid').vias], [1, []]);
  assert.equal(de('sevilla', 'sevilla').avisos.length, 0);
  assert.equal(titularTrafico(de('bilbao', 'getxo'), AHORA).texto, 'Sin datos aquí', 'nunca «Sin avisos» donde no los hay');
  assert.deepEqual([de('santander', 'bilbao').paisVasco, titularTrafico(de('santander', 'bilbao'), AHORA).texto], [true, 'Faltan datos'], 'de media ruta no se sabe');
  assert.match(titularTrafico(de('santander', 'bilbao'), AHORA).detalle, /no tenemos avisos del País Vasco\.$/);
  assert.ok(de('ceuta', 'algeciras').mar);
  assert.equal(r.size, new Set(ZONES.map((z) => z.prov)).size, 'todas las provincias con ciudades');
});

test('titular: lo reciente antes que lo de hace meses, que no se da por cortado', () => {
  const a = (x: Partial<AvisoTrayecto>): AvisoTrayecto => ({ nivel: 'corte', via: 'A-381', texto: 'Cortada por desprendimientos', lugar: '', desde: '2026-12-24T10:00:00+01:00', viaje: null, ...x });
  const t = (...avisos: AvisoTrayecto[]): TraficoTrayecto => ({ avisos, vias: [], fuentes: ['dgt'], el: AHORA, faltan: [], paisVasco: false, mar: false });
  const viejo = { desde: '2026-02-13T08:30:17+01:00' };
  const de = (...x: AvisoTrayecto[]) => titularTrafico(t(...x), AHORA);
  assert.deepEqual(de(a({})), { texto: 'Cortada la A-381', detalle: 'Cortada por desprendimientos.' });
  assert.deepEqual(de(a({ ...viejo, viaje: 'vuelta' })), { texto: 'Ojo en la A-381', detalle: 'A la vuelta, cortada por desprendimientos, desde febrero de 2026.' });
  assert.deepEqual(de(a(viejo), a({ nivel: 'ojo', via: 'A-4', texto: 'Quitanieves trabajando' })), { texto: 'Quitanieves en la A-4', detalle: 'Quitanieves trabajando. Y otro aviso por el camino.' });
  assert.equal(de(a({ nivel: 'obras', texto: 'Obras' })).texto, 'Solo obras');
  assert.equal(de(a({ ...viejo, nivel: 'pega', texto: 'Firme en mal estado' })).texto, 'Nada nuevo');
  const accidente = { nivel: 'pega' as const, texto: 'Accidente', via: 'A-4' };
  assert.equal(de(a({ ...accidente, desde: '2026-12-25T20:00:00+01:00' })).texto, 'Accidente en la A-4');
  assert.equal(de(a({ ...accidente, desde: '2026-11-27T20:00:00+01:00' })).texto, 'Nada nuevo', 'un accidente de hace un mes');
  assert.equal(titularTrafico({ ...t(), faltan: ['sct'] }, AHORA).texto, 'Faltan datos');
  assert.equal(de().texto, 'Sin avisos');
  assert.deepEqual(reparte([a({ ...viejo, nivel: 'pega' }), a({ desde: null })], AHORA), { importantes: [a({ desde: null })], resto: [a({ ...viejo, nivel: 'pega' })] });
});

test('trafico: no se fía de la forma de la respuesta', () => {
  assert.throws(() => leerProvincia({ fuentes: {}, avisos: 3, caminos: {} }));
  const d = leerProvincia({ fuentes: { dgt: AHORA, sct: null }, avisos: [{ nivel: 'raro', texto: 5 }], caminos: { madrid_madrid: { f: ['dgt', 'otra'], a: [[0, 0], [9, 0]] } } });
  assert.deepEqual(traficoTrayecto(d, Z('madrid'), Z('madrid'), AHORA)!.avisos, []);
});
