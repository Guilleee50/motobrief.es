import { test } from 'node:test';
import assert from 'node:assert/strict';
import caminos from '../api/carreteras-trayectos.json' with { type: 'json' };
import { avisosRonda, descargarBcn, estadoRonda, horaBcn, leerBcn, leerSct, provinciasRonda, type Camino } from '../api/trafico.ts';
import { CORTE_NOCHE, leerEstado, leerRonda, paresRonda, RONDA_KEY, RONDA_VIEJA_MS, SALIDAS, SIN_RONDA, sinRonda, textoRonda, titularConRonda, traficoRonda, TRAMOS, viajeQueToca, type AvisoRonda, type EstadoRonda, type Ronda } from '../src/lib/ronda.ts';
import { MOVE_KEYS } from '../src/lib/sitio.ts';
import { claveTrayecto, leerProvincia, VIEJO_MS, type TraficoProvincia, type TraficoTrayecto } from '../src/lib/trafico.ts';
import { zoneById } from '../src/lib/zones.ts';

const AHORA = Date.parse('2026-12-28T08:10:00+01:00');
const T = { salida: 'barcelona', llegada: 'barcelona', ida: '08:00', vuelta: '18:00', minutos: 30, dias: '1111100' };
const n = (id: string) => SALIDAS.findIndex((s) => s.id === id);
/** De Karl Marx a Foix: la ida, hacia el Llobregat */
const R: Ronda = { entra: n('karl-marx'), sale: n('foix') };
const estado = (o: Partial<EstadoRonda> = {}): EstadoRonda => ({ el: AHORA - 5 * 60_000, besos: Array(9).fill(2), llobregat: Array(9).fill(2), avisos: [], ...o });
const prov = (ronda: EstadoRonda | null, sct: number | null = AHORA): TraficoProvincia => ({ fuentes: { dgt: AHORA, sct }, avisos: [], caminos: {}, ronda });
const de = (e: EstadoRonda, r = R, hora = '07:50', sct: number | null = AHORA) => traficoRonda(prov(e, sct), r, T, AHORA, hora);
const aviso = (o: Partial<AvisoRonda> = {}): AvisoRonda => ({ nivel: 'pega', via: 'B-20', texto: 'Accidente', lugar: 'km 10', desde: null, de: 10.1, a: 10.5, sentido: 0, ...o });
const general = (o: Partial<TraficoTrayecto> = {}): TraficoTrayecto => ({ avisos: [], vias: [], fuentes: ['sct'], el: AHORA, faltan: [], paisVasco: false, mar: false, ...o });
/** Tramos con otro estado, por la salida en la que empiezan yendo hacia el Besòs */
const con = (cambios: Record<string, number>) => Array.from({ length: 9 }, (_, i) => cambios[SALIDAS[i].id] ?? 2);

test('se guarda con sus dos ciudades y deja de valer si cambia el trayecto', () => {
  const s = textoRonda(T, 'karl-marx', 'foix');
  assert.deepEqual(leerRonda(s, T), R);
  assert.equal(leerRonda(s, { salida: 'badalona', llegada: 'barcelona' }), null);
  for (const x of [null, SIN_RONDA, '3', '[]', 'null', textoRonda(T, 'foix', 'foix'), textoRonda(T, 'foix', 'otra')]) assert.equal(leerRonda(x, T), null, String(x));
  assert.equal(leerRonda(s, null), null);
  assert.ok((MOVE_KEYS as readonly string[]).includes(RONDA_KEY));
});

test('en qué trayectos se pregunta; todos, en la provincia que lleva la Ronda', () => {
  const pares = paresRonda(caminos as unknown as Parameters<typeof paresRonda>[0]);
  for (const p of ['barcelona_barcelona', 'barcelona_sabadell', 'hospitalet_badalona']) assert.ok(pares.includes(p), p);
  for (const p of ['sabadell_terrassa', 'leganes_madrid']) assert.ok(!pares.includes(p), p);
  assert.ok(pares.length < 250, `${pares.length}`);
  const provincias = provinciasRonda(caminos as unknown as Record<string, Camino>);
  assert.ok(provincias.has('08') && provincias.size < 5, [...provincias].join());
  for (const p of pares) {
    const [a, b] = p.split('_').map((id) => zoneById(id)!);
    assert.ok(provincias.has(claveTrayecto(a, b).prov), p);
  }
});

test('salidas y tramos: en orden y sin los dos que no son de fiar', () => {
  for (let i = 1; i < SALIDAS.length; i++) assert.ok(SALIDAS[i].km > SALIDAS[i - 1].km);
  for (const s of ['besos', 'llobregat'] as const) assert.equal(TRAMOS[s].length, SALIDAS.length - 1);
  assert.ok(![...TRAMOS.besos, ...TRAMOS.llobregat].some((x) => x === 515 || x === 516));
});

test('la hora del Ajuntament es la de Barcelona, en invierno, en verano y al cambiar', () => {
  assert.equal(horaBcn('20261226220553'), Date.parse('2026-12-26T22:05:53+01:00'));
  assert.equal(horaBcn('20260726220553'), Date.parse('2026-07-26T22:05:53+02:00'));
  assert.equal(horaBcn('20260329033000'), Date.parse('2026-03-29T03:30:00+02:00'));
  assert.equal(horaBcn('20260329013000'), Date.parse('2026-03-29T01:30:00+01:00'));
  assert.ok(Number.isNaN(horaBcn('hoy')));
});

const dat = (estados: Record<number, number> = {}, hora = '20261228080553') => Array.from({ length: 534 }, (_, i) => `${i + 1}#${hora}#${estados[i + 1] ?? 2}#0`).join('\n');
test('Ajuntament: cada tramo en su sitio; a medias o sin hora, error', async () => {
  const r = leerBcn(dat({ 505: 5, 518: 6, 515: 5 }), AHORA);
  assert.deepEqual([r.besos, r.llobregat], [[2, 0, 2, 2, 2, 2, 5, 2, 2], [6, 0, 2, 2, 2, 2, 2, 2, 2]]);
  assert.equal(r.el, Date.parse('2026-12-28T08:05:53+01:00'));
  assert.equal(leerBcn(dat({}, '20261228093000'), AHORA).el, AHORA, 'nunca del futuro');
  assert.throws(() => leerBcn('<html>mantenimiento</html>', AHORA));
  assert.throws(() => leerBcn(dat().split('\n').slice(0, 400).join('\n'), AHORA), /de la Ronda/);
  await assert.rejects(descargarBcn(async () => new Response('', { status: 503 }), AHORA), /503/);
});

const sct = (o: Record<string, string>, punto = '2.1419248,41.42567499') => `<gml:featureMember><cite:x fid="1"><gml:coordinates decimal="." cs="," ts=" ">${punto}</gml:coordinates>${Object.entries({ carretera: 'B-20', pk_inici: '10.10', pk_fi: '10.50', sentit: 'Ambdos sentits', descripcio: 'Calçada restringida', descripcio_tipus: 'Obres', ...o }).map(([k, v]) => `<cite:${k}>${v}</cite:${k}>`).join('')}</cite:x></gml:featureMember>`;
const deSct = (o: Record<string, string>, punto?: string) => avisosRonda(leerSct(sct(o, punto)).incidencias).map((a) => `${a.sentido} ${a.nivel}: ${a.texto} (${a.lugar})`);
test('Trànsit: los de la B-20 entre Diagonal y Trinitat, y el corte de noche dicho como tal', () => {
  assert.deepEqual(deSct({ cap_a: 'TALL TOTAL EN HORARI NOCTURN' }), [`0 obras: ${CORTE_NOCHE} (km 10 a 11)`]);
  assert.deepEqual(deSct({ cap_a: 'HORARI NOCTURN' }), ['0 obras: Obras (km 10 a 11)'], 'obras de noche no es cortada');
  assert.deepEqual(deSct({ cap_a: 'TALL TOTAL. Horari diürn i nocturn' }), ['0 obras: Obras (km 10 a 11)']);
  assert.deepEqual(deSct({ carretera: 'B-10' }), []);
  assert.deepEqual(deSct({ pk_inici: '18.00', pk_fi: '19.00' }), [], 'ya es Santa Coloma');
  assert.deepEqual(deSct({ pk_inici: '16.00', pk_fi: '18.50' }), ['0 obras: Obras (km 16 a 19)']);
  assert.deepEqual(deSct({ pk_inici: '', pk_fi: '' }), ['0 obras: Obras (km 11)'], 'sin km, la salida más cercana');
  assert.deepEqual(deSct({ sentit: 'Creixent', descripcio: 'Calçada tallada', descripcio_tipus: 'Accident', causa: 'Accident' }), ['1 corte: Cortada en tu sentido por un accidente (km 10 a 11)']);
});

test('ida y vuelta: dónde, en el orden en que se pasa, y cada sentido lo suyo', () => {
  // De Karl Marx a Jordà en atasco hacia el Llobregat; muy denso de Comín a Bellesguard
  const r = de(estado({ llobregat: con({ estatut: 5, jorda: 5, bellesguard: 4 }) }))!;
  const [ida, vuelta] = r.viajes;
  assert.deepEqual([ida.viaje, ida.camino, ida.peor, ida.estado, ida.detalle], ['ida', 'De Pl. Karl Marx a Foix', 5, 'Atasco de Pl. Karl Marx a Av. Jordà', 'Tráfico muy denso de Pl. Alfons Comín a Bellesguard.']);
  assert.deepEqual([vuelta.camino, vuelta.peor, vuelta.estado, vuelta.detalle], ['De Foix a Pl. Karl Marx', 1, 'Tráfico fluido', '']);
  // Dos atascos separados, y el de fuera de tu trozo no cuenta
  assert.equal(de(estado({ llobregat: con({ estatut: 5, foix: 5, 'via-julia': 5 }) }))!.viajes[0].estado, "Atasco de Pl. Karl Marx a Av. de l'Estatut y de Bellesguard a Foix");
  assert.equal(de(estado({ llobregat: con({ 'via-julia': 6 }) }))!.viajes[0].peor, 1);
  assert.equal(de(estado({ llobregat: Array(9).fill(5) }))!.viajes[0].estado, 'Atasco en todo tu trozo');
});

test('lo que no se sabe se dice, y un estado viejo no se enseña', () => {
  const todo: Ronda = { entra: n('diagonal'), sale: n('bellesguard') };
  const v = de(estado({ besos: con({ esplugues: 0 }) }), todo)!.viajes[0];
  assert.deepEqual([v.estado, v.detalle], ['Tráfico fluido', "Sin dato de Ctra. d'Esplugues a Foix."]);
  const solo: Ronda = { entra: n('esplugues'), sale: n('foix') };
  assert.deepEqual([de(estado({ besos: con({ esplugues: 0 }) }), solo)!.viajes[0].peor], [0]);
  const vieja = estado({ el: AHORA - RONDA_VIEJA_MS - 1, llobregat: Array(9).fill(5) });
  const r = de(vieja)!;
  assert.deepEqual([r.el, r.viajes[0].peor, r.viajes[0].estado], [null, 0, 'Ahora no sabemos cómo está']);
  assert.equal(de(vieja, R, '07:50', AHORA - VIEJO_MS - 1), null, 'ni estado ni avisos');
  assert.equal(traficoRonda(prov(null), R, T, AHORA, '08:00'), null, 'respuesta de una versión anterior');
  assert.equal(traficoRonda(prov(estado()), null, T, AHORA, '08:00'), null);
});

test('cortes y obras: tu trozo, tu sentido y, de noche, según tus horas', () => {
  const textos = (r: ReturnType<typeof de>) => r!.viajes.map((v) => v.avisos.map((a) => `${a.nivel} ${a.texto}`));
  assert.deepEqual(textos(de(estado({ avisos: [aviso({ sentido: -1 })] }))), [['pega Accidente'], []]);
  assert.deepEqual(textos(de(estado({ avisos: [aviso({ de: 14, a: 15 })] }))), [[], []], 'más allá de tu salida');
  const lugar = (x: number, y: number) => de(estado({ avisos: [aviso({ de: x, a: y })] }), { entra: 0, sale: 9 })!.viajes[0].avisos[0].lugar;
  assert.deepEqual([lugar(10.1, 10.5), lugar(16, 18.5), lugar(4, 5)], ['Entre Pl. Alfons Comín y Av. Jordà', 'Entre Via Júlia y Nus de la Trinitat', "Entre Diagonal y Ctra. d'Esplugues"]);
  const noche = estado({ avisos: [aviso({ nivel: 'obras', texto: CORTE_NOCHE })] });
  assert.deepEqual(textos(de(noche)), [[`obras ${CORTE_NOCHE}`], [`obras ${CORTE_NOCHE}`]]);
  const tarde = traficoRonda(prov(noche), R, { ...T, vuelta: '21:45' }, AHORA, '07:50')!;
  assert.deepEqual(tarde.viajes.map((v) => v.avisos[0].nivel), ['obras', 'ojo']);
  const sin = de(estado({ avisos: [aviso()] }), R, '07:50', null)!;
  assert.deepEqual([sin.sinAvisos, sin.viajes[0].avisos], [true, []]);
});

test('el viaje que toca, también con turno de noche', () => {
  assert.deepEqual(['06:00', '08:29', '08:40', '18:20', '18:40'].map((h) => viajeQueToca(T, h)), ['ida', 'ida', 'vuelta', 'vuelta', 'ida']);
  const noche = { ida: '22:00', vuelta: '06:00', minutos: 30 };
  assert.deepEqual(['21:00', '22:10', '23:50', '06:20', '07:00'].map((h) => viajeQueToca(noche, h)), ['ida', 'ida', 'vuelta', 'vuelta', 'ida']);
});

test('titular: el del viaje que toca; un corte en el camino, antes que un atasco', () => {
  const atasco = estado({ llobregat: con({ jorda: 5 }) });
  const t = (g: TraficoTrayecto | null, r: ReturnType<typeof de>) => titularConRonda(g, r, AHORA);
  assert.deepEqual(t(general(), de(atasco)), { texto: 'Atasco en la Ronda', detalle: "A la ida, atasco de Av. de l'Estatut a Av. Jordà.", viaje: 'ida' });
  assert.deepEqual(t(general(), de(atasco, R, '12:00')), { texto: 'Ronda fluida', detalle: 'A la vuelta, tráfico fluido.', viaje: 'vuelta' });
  const c = { nivel: 'corte' as const, via: 'C-58', texto: 'Cortada por un accidente', lugar: '', desde: null, viaje: null };
  assert.equal(t(general({ avisos: [c] }), de(atasco))!.texto, 'Cortada la C-58');
  assert.equal(t(general({ avisos: [{ ...c, nivel: 'pega', texto: 'Accidente' }] }), de(atasco))!.texto, 'Atasco en la Ronda');
  assert.equal(t(general({ avisos: [{ ...c, nivel: 'pega', texto: 'Accidente' }] }), de(estado()))!.texto, 'Accidente en la C-58');
  assert.equal(t(general(), de(estado({ llobregat: con({ jorda: 6 }) })))!.texto, 'Cortada la Ronda');
  assert.equal(t(general(), de(estado({ avisos: [aviso()] })))!.texto, 'Accidente en la Ronda');
  assert.equal(t(general(), de(estado({ avisos: [aviso({ nivel: 'obras', texto: CORTE_NOCHE })] })))!.texto, 'Ronda fluida', 'de día no');
  // Sin saber cómo está, nunca «fluida»
  assert.equal(t(general(), de(estado({ el: null })))!.texto, 'Sin avisos');
  assert.equal(t(null, de(estado(), R, '07:50', null)), null);
  assert.equal(t(null, de(atasco, R, '07:50', null))!.texto, 'Atasco en la Ronda');
  assert.equal(t(general(), null)!.texto, 'Sin avisos');
  assert.equal(t(general(), de(estado({ el: null, avisos: [aviso({ nivel: 'obras', texto: 'Obras' })] })))!.texto, 'Obras en la Ronda');
});

test('sus avisos no salen dos veces', () => {
  const a = (via: string, lugar: string) => ({ nivel: 'obras' as const, via, texto: 'Obras', lugar, desde: null, viaje: null });
  const t = general({ avisos: [a('B-20', 'km 10'), a('B-20', 'km 18 a 19'), a('B-20', ''), a('C-31', 'km 10')] });
  assert.deepEqual(sinRonda(t, de(estado())).avisos.map((x) => `${x.via} ${x.lugar}`), ['B-20 km 18 a 19', 'B-20 ', 'C-31 km 10']);
  // Sin la Ronda o sin sus avisos, no se pierden
  assert.equal(sinRonda(t, null).avisos.length, 4);
  assert.equal(sinRonda(t, de(estado(), R, '07:50', null)).avisos.length, 4);
});

test('del servidor al navegador, sin fiarse de la forma', () => {
  const e = estadoRonda(leerBcn(dat({ 505: 5 }), AHORA), { dgt: null, sct: { el: AHORA, incidencias: leerSct(sct({})).incidencias } });
  const p = leerProvincia(JSON.parse(JSON.stringify({ ...prov(null), ronda: e })));
  assert.deepEqual(p.ronda, e);
  assert.equal(leerProvincia({ fuentes: {}, avisos: [], caminos: {} }).ronda, null);
  const raro = leerEstado({ el: 'x', besos: [9, 5, null], avisos: [{ nivel: 'raro' }, null] })!;
  assert.deepEqual([raro.el, raro.besos, raro.llobregat, raro.avisos], [null, [0, 5, 0, 0, 0, 0, 0, 0, 0], Array(9).fill(0), []]);
  assert.deepEqual(estadoRonda(null, { dgt: null, sct: null }), { el: null, besos: [], llobregat: [], avisos: [] });
});
