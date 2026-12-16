import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dibujo, disfraz, escena, momento, paleta, titular } from '../src/lib/escena.ts';
import { assess, type HourStatus } from '../src/lib/rules.ts';
import { DEFAULT_ZONE } from '../src/lib/zones.ts';

const HOY = '2026-12-14';
const MANANA = '2026-12-15';
const SOL = { salida: '08:08', puesta: '17:23' };

/** Horas del lunes 14 y el martes 15 de diciembre, secas, en calma y a 12 °C salvo lo que se cambie */
function horas(cambios: Record<string, Partial<HourStatus>> = {}): HourStatus[] {
  return [HOY, MANANA].flatMap((dia) =>
    Array.from({ length: 24 }, (_, h): HourStatus => {
      const time = `${dia}T${String(h).padStart(2, '0')}:00`;
      return { time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC: 12, cold: false, cloudy: false, ...cambios[time] };
    }),
  );
}
/** El mismo cambio de `desde` a `hasta` (sin incluirla) */
function tramo(dia: string, desde: number, hasta: number, cambio: Partial<HourStatus>): Record<string, Partial<HourStatus>> {
  return Object.fromEntries(
    Array.from({ length: hasta - desde }, (_, i) => [`${dia}T${String(desde + i).padStart(2, '0')}:00`, cambio]),
  );
}
const LLUVIA = { level: 'rain', rainMm: 1 } as const;
const QUIZAS = { level: 'maybe', rainProb: 50 } as const;
const a = (hhmm: string, cambios: Record<string, Partial<HourStatus>> = {}) => escena(horas(cambios), DEFAULT_ZONE, `${HOY}T${hhmm}`);
const texto = (hhmm: string, cambios: Record<string, Partial<HourStatus>> = {}) => {
  const e = a(hhmm, cambios);
  return `${e.titular} | ${e.cuando}`;
};

test('momento: atardecer desde 45 min antes de la puesta hasta 30 después', () => {
  const casos: [string, string][] = [
    ['00:00', 'noche'], ['08:07', 'noche'], ['08:08', 'dia'], ['13:00', 'dia'], ['16:37', 'dia'],
    ['16:38', 'atardecer'], ['17:23', 'atardecer'], ['17:52', 'atardecer'], ['17:53', 'noche'], ['23:59', 'noche'],
  ];
  for (const [hora, esperado] of casos) assert.equal(momento(hora, SOL), esperado, hora);
});

test('paleta: la lluvia manda de día y al atardecer; de noche, colores de noche', () => {
  assert.equal(paleta('dia', true), 'lluvia');
  assert.equal(paleta('atardecer', true), 'lluvia');
  assert.equal(paleta('noche', true), 'noche');
  for (const m of ['dia', 'atardecer', 'noche'] as const) assert.equal(paleta(m, false), m);
});

test('disfraz: gorro del 1 de diciembre al 6 de enero, ambos incluidos', () => {
  for (const f of ['2026-12-01', '2026-12-31', '2027-01-01', '2027-01-06']) assert.equal(disfraz(f), 'navidad', f);
  for (const f of ['2026-11-30', '2027-01-07', '2027-06-15']) assert.equal(disfraz(f), 'normal', f);
});

test('dibujo: gana lo más peligroso (hielo, lluvia, viento fuerte, nubes, despejado)', () => {
  const todo = {
    [`${HOY}T09:00`]: { cold: true, tempC: 1 },
    [`${HOY}T10:00`]: LLUVIA,
    [`${HOY}T11:00`]: { wind: 'strong', gustKmh: 70 },
    ...tramo(HOY, 12, 24, { cloudy: true }),
  } as Record<string, Partial<HourStatus>>;
  const desde = (h: number) => horas(todo).slice(h, 24);
  assert.equal(dibujo(desde(9), SOL, false), 'hielo');
  assert.equal(dibujo(desde(10), SOL, false), 'lluvia');
  assert.equal(dibujo(desde(11), SOL, false), 'viento');
  assert.equal(dibujo(desde(12), SOL, false), 'nubes-dia');
  assert.equal(dibujo(desde(20), SOL, true), 'nubes-noche');
  assert.equal(dibujo(horas().slice(12, 24), SOL, false), 'dia');
  assert.equal(dibujo(horas().slice(20, 24), SOL, true), 'noche');
});

test('dibujo: las rachas que no son fuertes no cambian el dibujo; «puede llover», con nubes', () => {
  assert.equal(dibujo(horas({ [`${HOY}T12:00`]: { wind: 'gusts', gustKmh: 55 } }).slice(9, 24), SOL, false), 'dia');
  assert.equal(dibujo(horas({ [`${HOY}T12:00`]: QUIZAS }).slice(9, 24), SOL, false), 'nubes-dia');
});

test('dibujo: de día, las nubes son las de las horas de sol; sin datos, despejado', () => {
  assert.equal(dibujo(horas(tramo(HOY, 18, 24, { cloudy: true })).slice(14, 24), SOL, false), 'dia', 'se nubla de noche');
  assert.equal(dibujo(horas(tramo(HOY, 14, 17, { cloudy: true })).slice(14, 24), SOL, false), 'nubes-dia');
  assert.equal(dibujo(horas(tramo(HOY, 0, 24, { cloudy: null })).slice(9, 24), SOL, false), 'dia');
});

test('titular: seco', () => {
  assert.equal(texto('13:00'), 'Seco | hoy y mañana');
  assert.equal(texto('13:00', tramo(MANANA, 12, 15, LLUVIA)), 'Seco | hoy; mañana, lluvia de 12 a 15 h');
  assert.equal(texto('13:00', tramo(MANANA, 12, 15, QUIZAS)), 'Seco | hoy; mañana puede llover de 12 a 15 h');
  assert.equal(texto('13:00', tramo(MANANA, 2, 4, LLUVIA)), 'Seco | hoy; mañana, lluvia de 2 a 4 h', 'también la madrugada, como /lluvia');
  assert.equal(texto('13:00', tramo(HOY, 8, 11, LLUVIA)), 'Seco | hoy y mañana', 'la lluvia que ya pasó no cuenta');
  assert.deepEqual(titular(horas().slice(13, 24), []), { titular: 'Seco', cuando: 'hoy' });
});

test('titular: lluvia', () => {
  assert.equal(texto('13:00', tramo(HOY, 17, 20, LLUVIA)), 'Lluvia | hoy, de 17 a 20 h');
  assert.equal(texto('18:40', tramo(HOY, 17, 20, LLUVIA)), 'Lluvia | hoy, hasta las 20 h');
  assert.equal(texto('00:10', tramo(HOY, 0, 1, LLUVIA)), 'Lluvia | hoy, hasta la 1 h');
  assert.equal(texto('13:00', { ...tramo(HOY, 14, 15, LLUVIA), ...tramo(HOY, 19, 21, LLUVIA) }), 'Lluvia | hoy, de 14 a 15 h y más tarde');
  // Mañana a ratos: sin horas, para que quepa en dos líneas
  assert.equal(texto('13:00', { ...tramo(MANANA, 8, 10, LLUVIA), ...tramo(MANANA, 16, 18, LLUVIA) }), 'Seco | hoy; mañana, lluvia');
  assert.equal(texto('22:00', { ...tramo(HOY, 23, 24, LLUVIA), ...tramo(MANANA, 0, 3, LLUVIA) }), 'Lluvia | hoy, de 23 a 24 h');
  assert.equal(texto('13:00', { ...tramo(HOY, 14, 17, QUIZAS), ...tramo(HOY, 17, 20, LLUVIA) }), 'Lluvia | hoy, de 17 a 20 h', 'la lluvia manda sobre «puede llover»');
});

test('titular: puede llover y suelo mojado', () => {
  assert.equal(texto('13:00', tramo(HOY, 17, 20, QUIZAS)), 'Puede llover | hoy, de 17 a 20 h');
  assert.equal(texto('17:00', tramo(HOY, 17, 20, QUIZAS)), 'Puede llover | hoy, hasta las 20 h');
  assert.equal(texto('13:00', tramo(HOY, 13, 15, { wetRoad: true })), 'Suelo mojado | hoy, hasta las 15 h');
  assert.equal(texto('22:00', tramo(HOY, 22, 24, { wetRoad: true })), 'Suelo mojado | lo que queda de hoy');
  assert.equal(texto('13:00', { ...tramo(HOY, 13, 15, { wetRoad: true }), ...tramo(HOY, 18, 19, LLUVIA) }), 'Lluvia | hoy, de 18 a 19 h');
});

test('escena: los colores siguen al sol de la zona y a la lluvia que queda hoy', () => {
  assert.equal(a('13:00').paleta, 'dia');
  assert.equal(a('17:15').paleta, 'atardecer');
  assert.equal(a('21:00').paleta, 'noche');
  const llueve = tramo(HOY, 17, 20, LLUVIA);
  assert.equal(a('13:00', llueve).paleta, 'lluvia');
  assert.equal(a('20:30', llueve).paleta, 'noche', 'ya ha pasado');
  assert.deepEqual([a('18:30', llueve).paleta, a('18:30', llueve).dibujo], ['noche', 'lluvia'], 'lluvia de noche');
  assert.equal(a('13:00', tramo(HOY, 17, 20, QUIZAS)).paleta, 'dia', '«puede llover» no pone el paisaje de lluvia');
  assert.equal(a('13:00', tramo(MANANA, 9, 12, LLUVIA)).paleta, 'dia', 'la de mañana, tampoco');
});

test('escena: carteles con la temperatura de ahora y la máxima de mañana', () => {
  const e = a('21:00', {
    [`${HOY}T21:00`]: { tempC: 10.6 },
    [`${MANANA}T14:00`]: { tempC: 13.4 },
    ...tramo(MANANA, 8, 18, { cloudy: true, tempC: 13 }),
  });
  assert.deepEqual(e.hoy, { estado: 'Seco', temperatura: '11°', dibujo: 'noche' });
  assert.deepEqual(e.manana, { estado: 'Seco', temperatura: '13°', dibujo: 'nubes-dia' }, 'mañana, siempre con el dibujo de día');
  assert.equal(a('13:00', { [`${HOY}T13:00`]: { tempC: -0.3 } }).hoy.temperatura, '0°', 'sin «-0°»');
  assert.equal(a('13:00', { [`${HOY}T13:00`]: { tempC: null } }).hoy.temperatura, null);
  assert.equal(a('13:00', tramo(MANANA, 9, 12, LLUVIA)).manana!.estado, 'Lluvia');
});

test('escena: sin previsión de mañana, sin cartel; sin la hora actual, error', () => {
  const e = escena(horas().slice(0, 24), DEFAULT_ZONE, `${HOY}T13:00`);
  assert.equal(e.manana, null);
  assert.equal(e.cuando, 'hoy');
  assert.throws(() => escena(horas(), DEFAULT_ZONE, '2026-12-20T13:00'));
});

test('escena: con los umbrales de rules.ts, no otros', () => {
  const con = (mm: number, prob: number) =>
    escena(
      assess(horas().map((h) => ({ time: h.time, rainMm: h.time === `${HOY}T17:00` ? mm : 0, rainProb: h.time === `${HOY}T17:00` ? prob : 0, gustKmh: 10, tempC: 12 }))),
      DEFAULT_ZONE,
      `${HOY}T13:00`,
    ).titular;
  assert.deepEqual([con(0.1, 39), con(0, 40), con(0.2, 0), con(0, 90)], ['Seco', 'Puede llover', 'Lluvia', 'Lluvia']);
});
