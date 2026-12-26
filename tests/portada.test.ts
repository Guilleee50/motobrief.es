import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  conHora,
  enumerar,
  esNoche,
  estadoHerramienta,
  zonasNecesarias,
  fechaPortada,
  filasPortada,
  respuestaIdaVuelta,
  respuestaLluvia,
  resumenDia,
  type PorZona,
} from '../src/lib/portada.ts';
import type { HourStatus } from '../src/lib/rules.ts';
import type { Trayecto } from '../src/lib/trayecto.ts';
import { DEFAULT_ZONE, zoneById } from '../src/lib/zones.ts';

/** Horas del lunes 14 y el martes 15 de diciembre, secas y en calma salvo lo que se cambie */
function horas(cambios: Record<string, Partial<HourStatus>> = {}): HourStatus[] {
  const out: HourStatus[] = [];
  for (const dia of ['2026-12-14', '2026-12-15']) {
    for (let h = 0; h < 24; h++) {
      const time = `${dia}T${String(h).padStart(2, '0')}:00`;
      out.push({ time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, ...cambios[time] });
    }
  }
  return out;
}
/** Lluvia de `desde` a `hasta` (horas enteras, sin incluir `hasta`) el día dado */
function lluvia(dia: string, desde: number, hasta: number, nivel: 'rain' | 'maybe' = 'rain'): Record<string, Partial<HourStatus>> {
  const c: Record<string, Partial<HourStatus>> = {};
  for (let h = desde; h < hasta; h++) c[`${dia}T${String(h).padStart(2, '0')}:00`] = { level: nivel, rainMm: nivel === 'rain' ? 1 : 0, rainProb: 80 };
  return c;
}
const T: Trayecto = { salida: 'badalona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };
const BCN = DEFAULT_ZONE;
const zonas = (bcn: HourStatus[], bdn: HourStatus[] = horas()): PorZona => new Map([['barcelona', bcn], ['badalona', bdn]]);

test('portada: noche tras el último trayecto, o a las 20:00 sin trayecto', () => {
  assert.equal(esNoche('2026-12-14T07:50', T), false);
  assert.equal(esNoche('2026-12-14T18:59', T), false, 'aún vuelves');
  assert.equal(esNoche('2026-12-14T19:00', T), true, 'vuelta 18:30 + 30 min');
  assert.equal(esNoche('2026-12-14T19:59', null), false);
  assert.equal(esNoche('2026-12-14T20:00', null), true);
  assert.equal(esNoche('2026-12-14T22:00', { ida: '23:00', vuelta: '07:00', minutos: 30 }), false, 'turno de noche');
  assert.equal(esNoche('2026-12-14T23:59', { ida: '23:45', vuelta: '07:00', minutos: 30 }), false, 'pasa de medianoche: nunca es «noche»');
});

test('portada: Lluvia sin trayecto dice la zona y no inventa la vuelta', () => {
  const r = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas(lluvia('2026-12-14', 17, 20))), zonaLluvia: BCN, trayecto: null, manana: false });
  assert.deepEqual(r, { texto: 'Barcelona: seco hasta las 17 h', atencion: true });
  const seco = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas()), zonaLluvia: BCN, trayecto: null, manana: false });
  assert.deepEqual(seco, { texto: 'Barcelona: seco hoy y mañana', atencion: false });
});

test('portada: Lluvia con trayecto dice en qué trayecto y cuándo', () => {
  const r = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas(lluvia('2026-12-14', 17, 20))), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(r, { texto: 'Llueve a la vuelta, de 17 a 20 h', atencion: true });
  // La lluvia solo en Badalona (la salida) también cuenta
  const bdn = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas(), horas(lluvia('2026-12-14', 7, 10))), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(bdn, { texto: 'Llueve a la ida, de 7 a 10 h', atencion: true });
  const quizas = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas(lluvia('2026-12-14', 8, 9, 'maybe'))), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(quizas, { texto: 'Puede llover a la ida, de 8 a 9 h', atencion: true });
  const seco = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas()), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(seco, { texto: 'Seco a la ida y a la vuelta', atencion: false });
  // A media mañana ya solo queda la vuelta
  const tarde = respuestaLluvia({ ahora: '2026-12-14T12:00', porZona: zonas(horas()), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.equal(tarde.texto, 'Seco a la vuelta');
});

test('portada: rachas, frío y suelo mojado piden atención', () => {
  const rachas = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas({ '2026-12-14T18:00': { wind: 'gusts', gustKmh: 55 } })), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(rachas, { texto: 'Seco a la ida y a la vuelta · rachas', atencion: true });
  const frio = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas({ '2026-12-14T08:00': { cold: true, tempC: 1 } })), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(frio, { texto: 'Seco a la ida y a la vuelta · frío', atencion: true });
  const mojado = respuestaLluvia({ ahora: '2026-12-14T07:50', porZona: zonas(horas({ '2026-12-14T08:00': { wetRoad: true } })), zonaLluvia: BCN, trayecto: T, manana: false });
  assert.deepEqual(mojado, { texto: 'Suelo mojado a la ida', atencion: true });
});

test('portada: de noche, todo es para mañana', () => {
  const datos = zonas(horas(lluvia('2026-12-15', 7, 10)));
  assert.deepEqual(respuestaLluvia({ ahora: '2026-12-14T22:00', porZona: datos, zonaLluvia: BCN, trayecto: T, manana: true }), {
    texto: 'Mañana: llueve a la ida, de 7 a 10 h',
    atencion: true,
  });
  assert.deepEqual(respuestaLluvia({ ahora: '2026-12-14T22:00', porZona: datos, zonaLluvia: BCN, trayecto: null, manana: true }), {
    texto: 'Mañana en Barcelona: llueve de 7 a 10 h',
    atencion: true,
  });
  assert.deepEqual(respuestaIdaVuelta({ ahora: '2026-12-14T22:00', porZona: datos, trayecto: T, manana: true }), {
    texto: 'Mañana: ida con lluvia · vuelta seca',
    atencion: true,
  });
  // «Ver hoy» a las 22:00: ya no quedan trayectos; la Lluvia dice la de tu salida
  assert.equal(respuestaIdaVuelta({ ahora: '2026-12-14T22:00', porZona: datos, trayecto: T, manana: false }).texto, 'Hoy ya no quedan trayectos');
  assert.equal(respuestaLluvia({ ahora: '2026-12-14T22:00', porZona: datos, zonaLluvia: BCN, trayecto: T, manana: false }).texto, 'Badalona: seco hoy y mañana');
});

test('portada: Ida y vuelta, cada trayecto que queda', () => {
  const datos = zonas(horas(lluvia('2026-12-14', 17, 20)));
  assert.deepEqual(respuestaIdaVuelta({ ahora: '2026-12-14T07:50', porZona: datos, trayecto: T, manana: false }), {
    texto: 'Ida seca · vuelta con lluvia',
    atencion: true,
  });
  assert.deepEqual(respuestaIdaVuelta({ ahora: '2026-12-14T12:00', porZona: zonas(horas()), trayecto: T, manana: false }), {
    texto: 'Vuelta seca',
    atencion: false,
  });
});

test('portada: un día entero en una frase', () => {
  assert.equal(resumenDia(horas().slice(30, 48)), 'seco');
  assert.equal(resumenDia(horas({ '2026-12-15T09:00': { wetRoad: true } }).slice(30, 48)), 'seco, pero con suelo mojado');
  assert.equal(resumenDia(horas(lluvia('2026-12-15', 15, 18, 'maybe')).slice(30, 48)), 'puede llover de 15 a 18 h');
});

test('portada: enumerar, con «e» delante de i-', () => {
  assert.equal(enumerar(['Lluvia', 'Qué me pongo', 'Ida y vuelta']), 'Lluvia, Qué me pongo e Ida y vuelta');
  assert.equal(enumerar(['Lluvia', 'Hilo']), 'Lluvia e Hilo');
  assert.equal(enumerar(['Lluvia', 'Hielo']), 'Lluvia y Hielo', '«hie-» suena a «ye»');
});

test('portada: fecha de la cabecera', () => {
  assert.equal(fechaPortada('2026-12-14T07:50'), 'Lunes, 7:50');
  assert.equal(fechaPortada('2026-12-19T00:05'), 'Sábado, 0:05');
});

test('portada: filas solo con lo que hay', () => {
  const c = { ahora: '2026-12-14T07:50', porZona: zonas(horas()), zona: BCN, trayecto: null };
  const de = (x: Partial<Parameters<typeof filasPortada>[0]>) => filasPortada({ ...c, ...x }).map((f) => `${f.id}: ${f.texto} (${f.detalle}) ${f.ruta}`);
  const iv = 'ida-y-vuelta: Pon tu trayecto (Ida y vuelta) /trayecto?volver=%2Fida-y-vuelta';
  const ropa = 'ropa: Qué me pongo (Sin datos ahora) /que-me-pongo';
  const tr = 'trafico: ¿Hay algo cortado? (Tráfico) /trafico';
  const gas = 'gasolina: ¿Dónde reposto barato? (Gasolineras) /gasolineras';
  const finde = 'ruta: ¿Qué día salgo de curvas? (Ruta del finde) /ruta-del-finde';
  const qd = 'quedadas: ¿Salís en grupo? (Quedadas) /quedadas';
  assert.deepEqual(de({}), ['lluvia: Seco hoy y mañana (Lluvia hora a hora) /lluvia', iv, tr, ropa, gas, finde, qd], 'ni viento, ni frío, ni «pronto»');
  assert.equal(de({ quedada: 'Montseny, sábado 26 a las 9:30' }).at(-1), 'quedadas: Montseny, sábado 26 a las 9:30 (Tu próxima quedada) /quedadas', 'a la lista, no a esa quedada: desde ahí se ven las demás y se crea otra');
  const mal = horas({ '2026-12-14T15:00': { wind: 'gusts', gustKmh: 55 }, '2026-12-15T06:00': { cold: true, tempC: 1 } });
  assert.deepEqual(de({ porZona: zonas(mal) }), [
    'lluvia: Seco hoy y mañana (Lluvia hora a hora) /lluvia',
    'viento: Rachas de hasta 55 km/h de 15 a 16 h (Viento) /lluvia',
    'frio: Frío (1 °C) mañana de 6 a 7 h: puede haber hielo (Frío) /lluvia',
    iv,
    tr,
    ropa,
    gas,
    finde,
    qd,
  ]);
});

test('portada: filas con trayecto', () => {
  const c = { ahora: '2026-12-14T07:50', porZona: zonas(horas(lluvia('2026-12-14', 17, 20))), zona: BCN, trayecto: T };
  assert.deepEqual(filasPortada(c).map((f) => [f.texto, f.detalle]), [
    ['Llueve a la vuelta, de 17 a 20 h', 'Lluvia en tu trayecto'],
    ['Ida seca · vuelta con lluvia', 'Ida y vuelta'],
    ['¿Hay algo cortado?', 'Tráfico'],
    ['Qué me pongo', 'Sin datos ahora'],
    ['¿Dónde reposto barato?', 'Gasolineras'],
    ['¿Qué día salgo de curvas?', 'Ruta del finde'],
    ['¿Salís en grupo?', 'Quedadas'],
  ]);
  const frias = zonas(horas().map((h) => ({ ...h, tempC: 11 })), horas().map((h) => ({ ...h, tempC: 11 })));
  assert.deepEqual(filasPortada({ ...c, porZona: frias }).at(-4), { id: 'ropa', texto: 'Chaqueta con forro y guantes gordos', detalle: 'Qué me pongo', ruta: '/que-me-pongo' });
  assert.equal(filasPortada({ ...c, porZona: frias, frio: 'friolero' }).at(-4)!.texto, 'Chaqueta de invierno y guantes gordos');
  assert.deepEqual(filasPortada({ ...c, trafico: 'Cortada la C-58' })[2], { id: 'trafico', texto: 'Cortada la C-58', detalle: 'Tráfico en tu trayecto', ruta: '/trafico' });
  assert.equal(filasPortada({ ...c, ahora: '2026-12-14T22:00' })[0].texto, 'Mañana: seco a la ida y a la vuelta');
  assert.deepEqual(filasPortada({ ...c, trayecto: null })[1], { id: 'ida-y-vuelta', texto: 'Pon tu trayecto', detalle: 'Ida y vuelta', ruta: '/trayecto?volver=%2Fida-y-vuelta' });
  // Falta la previsión de la llegada: la de la zona sigue valiendo
  const media = filasPortada({ ...c, zona: zoneById('badalona')!, porZona: new Map([['badalona', horas()]]) });
  assert.deepEqual(media.map((f) => [f.texto, f.detalle]), [['Seco hoy y mañana', 'Lluvia hora a hora'], ['Ida y vuelta', 'Sin datos ahora'], ['¿Hay algo cortado?', 'Tráfico'], ['Qué me pongo', 'Sin datos ahora'], ['¿Dónde reposto barato?', 'Gasolineras'], ['¿Qué día salgo de curvas?', 'Ruta del finde'], ['¿Salís en grupo?', 'Quedadas']]);
});

test('portada: fuera de Cataluña salen las mismas herramientas, y el trayecto va con su hora', () => {
  const ahora = '2026-12-14T07:50';
  const de = (id: string) => filasPortada({ ahora, porZona: new Map([[id, horas()]]), zona: zoneById(id)!, trayecto: null }).filter((f) => f.id !== 'ropa').map((f) => f.detalle);
  assert.deepEqual(de('sevilla'), ['Lluvia hora a hora', 'Ida y vuelta', 'Tráfico', 'Gasolineras', 'Ruta del finde', 'Quedadas']);
  assert.deepEqual(de('girona'), ['Lluvia hora a hora', 'Ida y vuelta', 'Tráfico', 'Gasolineras', 'Ruta del finde', 'Quedadas']);
  // De viaje en Canarias a las 20:00 (21:00 aquí), con un trayecto en Barcelona que ya ha acabado: lo de mañana
  const c = { zona: zoneById('arona')!, trayecto: T, porZona: new Map([['arona', horas()], ...zonas(horas(lluvia('2026-12-15', 8, 9)))]) };
  const iv = (a: string, t: string) => filasPortada({ ...c, ahora: a, ahoraTrayecto: t }).find((f) => f.id === 'ida-y-vuelta')!.texto;
  assert.equal(iv('2026-12-14T18:50', '2026-12-14T19:50'), iv('2026-12-14T19:50', '2026-12-14T19:50'));
});

test('portada: filas sin previsión: los enlaces siguen ahí y no se inventa nada', () => {
  const c = { ahora: '2026-12-14T07:50', zona: BCN, trayecto: T };
  const esperado = [['Lluvia hora a hora', 'Sin datos ahora'], ['Ida y vuelta', 'Sin datos ahora'], ['¿Hay algo cortado?', 'Tráfico'], ['Qué me pongo', 'Sin datos ahora'], ['¿Dónde reposto barato?', 'Gasolineras'], ['¿Qué día salgo de curvas?', 'Ruta del finde'], ['¿Salís en grupo?', 'Quedadas']];
  assert.deepEqual(filasPortada({ ...c, porZona: null }).map((f) => [f.texto, f.detalle]), esperado);
  assert.deepEqual(filasPortada({ ...c, trayecto: null, porZona: zonas(horas()), ahora: '2026-12-20T07:50' }).map((f) => [f.texto, f.detalle]), [esperado[0], ['Pon tu trayecto', 'Ida y vuelta'], ...esperado.slice(2)], 'copia demasiado vieja');
});

test('portada: ?hora= para probar otra hora del día', () => {
  assert.equal(conHora('2026-12-14T07:50', '?hora=22:00'), '2026-12-14T22:00');
  assert.equal(conHora('2026-12-14T07:50', '?hora=25:00'), '2026-12-14T07:50');
  assert.equal(conHora('2026-12-14T07:50', ''), '2026-12-14T07:50');
  assert.ok(zoneById('badalona'));
});

test('portada: estado de cada herramienta (falta el trayecto, cargando, sin datos)', () => {
  const lluvia = 'lluvia';
  const iv = 'ida-y-vuelta';
  const c = { ahora: '2026-12-14T07:50', porZona: zonas(horas()), falla: false, trayecto: T, zonaLluvia: BCN, manana: false };
  assert.deepEqual(estadoHerramienta(lluvia, c), { tipo: 'ok', respuesta: { texto: 'Seco a la ida y a la vuelta', atencion: false } });
  assert.equal(estadoHerramienta(iv, c).tipo, 'ok');
  assert.equal(estadoHerramienta(iv, { ...c, trayecto: null }).tipo, 'necesita-trayecto');
  assert.equal(estadoHerramienta(lluvia, { ...c, porZona: null }).tipo, 'cargando');
  assert.equal(estadoHerramienta(lluvia, { ...c, porZona: null, falla: true }).tipo, 'sin-datos');
  assert.equal(estadoHerramienta(lluvia, { ...c, trayecto: null, ahora: '2026-12-20T07:50' }).tipo, 'sin-datos', 'previsión que no llega a hoy');
  assert.deepEqual(estadoHerramienta(lluvia, { ...c, ahora: '2026-12-21T07:50' }), { tipo: 'ok', respuesta: { texto: 'Sin previsión todavía', atencion: false } });
  assert.equal(estadoHerramienta(lluvia, { ...c, porZona: new Map([['barcelona', horas()]]) }).tipo, 'sin-datos', 'falta una zona del trayecto');
});

test('portada: zonas que hay que pedir', () => {
  assert.deepEqual(zonasNecesarias(T, BCN), ['badalona', 'barcelona']);
  assert.deepEqual(zonasNecesarias({ ...T, salida: 'barcelona' }, BCN), ['barcelona']);
  assert.deepEqual(zonasNecesarias(null, zoneById('sabadell')!), ['sabadell']);
});

test('portada: texto de tu trayecto', async () => {
  const { textoTrayecto, rutaTrayecto } = await import('../src/lib/portada.ts');
  assert.equal(textoTrayecto(T), 'Badalona → Barcelona · 8:00 y 18:30');
  assert.equal(rutaTrayecto({ salida: 'sabadell', llegada: 'sabadell' }), 'Sabadell');
});

test('portada: el día que no toca, «Hoy no tienes trayecto» y el tiempo de tu ciudad', () => {
  const soloMartes = { ...T, dias: '0100000' };
  const c = { ahora: '2026-12-14T07:50', porZona: zonas(horas(lluvia('2026-12-14', 17, 20)).map((h) => ({ ...h, tempC: 11 }))), zona: BCN, trayecto: soloMartes };
  const [ll, iv] = filasPortada(c);
  assert.deepEqual([ll.texto, ll.detalle], ['Seco hasta las 17 h', 'Lluvia hora a hora']);
  assert.equal(iv.texto, 'Hoy no tienes trayecto');
  assert.equal(filasPortada(c).find((f) => f.id === 'ropa')!.detalle, 'Qué me pongo');
  // Hasta las 20:00 es hoy, aunque las horas del trayecto ya hayan pasado; después, mañana
  assert.equal(esNoche('2026-12-14T19:30', soloMartes), false);
  assert.equal(filasPortada({ ...c, ahora: '2026-12-14T20:00' })[1].texto, 'Mañana: ida seca · vuelta seca');
  assert.equal(filasPortada({ ...c, trayecto: { ...T, dias: '1000000' }, ahora: '2026-12-14T19:30' })[1].texto, 'Mañana no tienes trayecto');
});

test('portada: con tu ciudad en otro sitio, se dice de dónde es el trayecto', () => {
  const c = { ahora: '2026-12-14T07:50', porZona: new Map([['girona', horas()], ...zonas(horas())]), zona: zoneById('girona')!, trayecto: T, trafico: 'Solo obras' };
  assert.deepEqual(filasPortada(c).slice(0, 3).map((f) => f.detalle), ['Lluvia en tu trayecto · Badalona a Barcelona', 'Ida y vuelta · Badalona a Barcelona', 'Tráfico en tu trayecto · Badalona a Barcelona']);
});

test('portada: si manda tu ciudad, lluvia y ropa son las suyas, e Ida y vuelta sigue siendo la tuya', () => {
  const c = { ahora: '2026-12-14T07:50', porZona: new Map([['girona', horas(lluvia('2026-12-14', 17, 20))], ...zonas(horas())]), zona: zoneById('girona')!, trayecto: null, guardado: T };
  assert.deepEqual(filasPortada(c).slice(0, 2).map((f) => [f.texto, f.detalle]), [
    ['Seco hasta las 17 h', 'Lluvia hora a hora'],
    ['Ida seca · vuelta seca', 'Ida y vuelta · Badalona a Barcelona'],
  ]);
});

test('partirMedidas: el número va con su unidad y el texto no cambia', async () => {
  const { partirMedidas } = await import('../src/lib/portada.ts');
  const medidas = (t: string) => partirMedidas(t).filter((x) => x.medida).map((x) => x.texto);
  const viento = 'Rachas fuertes de hasta 72 km/h hasta mañana a las 24 h';
  assert.deepEqual(medidas(viento), ['72 km/h', '24 h']);
  assert.deepEqual(medidas('Frío (-4 °C) hasta mañana a las 12 h'), ['-4 °C', '12 h']);
  assert.deepEqual(medidas('Montseny, sábado 27 hasta las 9:30'), []);
  assert.equal(partirMedidas(viento).map((x) => x.texto).join(''), viento);
});
