import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  conHora,
  enumerar,
  esNoche,
  estadoHerramienta,
  zonasNecesarias,
  fechaCorta,
  fechaLarga,
  manana,
  respuestaIdaVuelta,
  respuestaLluvia,
  resumenDia,
  textoCasilla,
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

test('portada: las casillas dicen lo que pide atención, por nombre', () => {
  assert.equal(textoCasilla([], 'Barcelona: seco hoy'), 'Barcelona: seco hoy');
  assert.equal(textoCasilla(['Lluvia'], ''), 'Atención: Lluvia');
  assert.equal(textoCasilla(['Lluvia', 'Qué me pongo', 'Tráfico'], ''), 'Atención: Lluvia, Qué me pongo y Tráfico');
  assert.equal(textoCasilla(['Lluvia', 'Qué me pongo', 'Tráfico', 'ZBE'], ''), 'Atención: Lluvia, Qué me pongo y 2 más');
  assert.equal(enumerar(['Lluvia', 'Qué me pongo', 'Ida y vuelta']), 'Lluvia, Qué me pongo e Ida y vuelta');
  assert.equal(enumerar(['Lluvia', 'Hilo']), 'Lluvia e Hilo');
  assert.equal(enumerar(['Lluvia', 'Hielo']), 'Lluvia y Hielo', '«hie-» suena a «ye»');
});

test('portada: fecha de la cabecera y de «Para mañana»', () => {
  assert.equal(fechaCorta('2026-12-14T07:50'), 'Lun 14 · 7:50');
  assert.equal(fechaLarga('2026-12-14T07:50'), 'Lunes 14 de diciembre · 7:50');
  assert.equal(fechaCorta('2026-12-20T22:05'), 'Dom 20 · 22:05');
  assert.equal(manana('2026-12-14T22:00'), 'martes 15');
  assert.equal(manana('2026-12-31T22:00'), 'viernes 1');
});

test('portada: ?hora= para probar otra hora del día', () => {
  assert.equal(conHora('2026-12-14T07:50', '?hora=22:00'), '2026-12-14T22:00');
  assert.equal(conHora('2026-12-14T07:50', '?hora=25:00'), '2026-12-14T07:50');
  assert.equal(conHora('2026-12-14T07:50', ''), '2026-12-14T07:50');
  assert.ok(zoneById('badalona'));
});

test('portada: estado de cada herramienta (candado, falta el trayecto, cargando, sin datos)', () => {
  const lluvia = { id: 'lluvia', estado: 'lista' as const };
  const iv = { id: 'ida-y-vuelta', estado: 'probadores' as const };
  const c = { ahora: '2026-12-14T07:50', porZona: zonas(horas()), falla: false, probador: true, trayecto: T, zonaLluvia: BCN, manana: false };
  assert.deepEqual(estadoHerramienta(lluvia, c), { tipo: 'ok', respuesta: { texto: 'Seco a la ida y a la vuelta', atencion: false } });
  assert.equal(estadoHerramienta(iv, c).tipo, 'ok');
  assert.equal(estadoHerramienta(iv, { ...c, probador: false }).tipo, 'bloqueada', 'sin invitación, candado aunque haya datos');
  assert.equal(estadoHerramienta(iv, { ...c, probador: null }).tipo, 'cargando', 'aún no se sabe si es probador');
  assert.equal(estadoHerramienta(iv, { ...c, trayecto: null }).tipo, 'necesita-trayecto');
  assert.equal(estadoHerramienta(lluvia, { ...c, porZona: null }).tipo, 'cargando');
  assert.equal(estadoHerramienta(lluvia, { ...c, porZona: null, falla: true }).tipo, 'sin-datos');
  assert.equal(estadoHerramienta(lluvia, { ...c, trayecto: null, ahora: '2026-12-20T07:50' }).tipo, 'sin-datos', 'previsión que no llega a hoy');
  assert.deepEqual(estadoHerramienta(lluvia, { ...c, ahora: '2026-12-20T07:50' }), { tipo: 'ok', respuesta: { texto: 'Sin previsión todavía', atencion: false } });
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
