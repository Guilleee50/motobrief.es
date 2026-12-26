import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cambio, conjunto, consejoRopa, diasRopa, leerSensibilidad, NIVELES, respuestaRopa, sensacion, SENSIBILIDAD_KEY } from '../src/lib/ropa.ts';
import type { HourStatus } from '../src/lib/rules.ts';
import type { Trayecto } from '../src/lib/trayecto.ts';
import { MOVE_KEYS } from '../src/lib/sitio.ts';

const T: Trayecto = { salida: 'barcelona', llegada: 'barcelona', ida: '08:00', vuelta: '18:30', minutos: 30, dias: '1111100' };
/** Dos días a `temp(hora)` grados, secos y en calma salvo `cambios` */
function datos(temp: (h: number) => number | null, cambios: Record<string, Partial<HourStatus>> = {}) {
  const out: HourStatus[] = [];
  for (const dia of ['2026-12-14', '2026-12-15'])
    for (let h = 0; h < 24; h++) {
      const time = `${dia}T${String(h).padStart(2, '0')}:00`;
      const tempC = temp(h);
      out.push({ time, level: 'dry', wetRoad: false, rainMm: 0, rainProb: 0, wind: 'calm', gustKmh: 10, tempC, cold: tempC !== null && tempC <= 3, ...cambios[time] });
    }
  return new Map([['barcelona', out]]);
}
const de = (d: ReturnType<typeof datos>, ahora = '2026-12-14T07:00', t: Trayecto | null = T) => diasRopa(d, ahora, t, 'barcelona');
const titulos = (d: ReturnType<typeof datos>, t: Trayecto | null = T) => consejoRopa(de(d, undefined, t)[0], 'normal')!.filas.map((f) => f.titulo);

test('ropa: los cortes acordados, con el borde en el nivel de más calor', () => {
  const c = (t: number) => `${conjunto(t, 'normal').chaqueta} / ${conjunto(t, 'normal').guantes} / ${conjunto(t, 'normal').extras.length}`;
  assert.equal(c(-4), 'Chaqueta de invierno / guantes gordos / 3');
  assert.equal(c(4), 'Chaqueta de invierno / guantes gordos / 3');
  assert.equal(c(5), 'Chaqueta de invierno / guantes gordos / 1');
  assert.equal(c(9.4), 'Chaqueta de invierno / guantes gordos / 1');
  assert.equal(c(9.6), 'Chaqueta con forro / guantes gordos / 0', 'se lee «10°»: cuenta como 10');
  assert.equal(c(14.4), 'Chaqueta con forro / guantes gordos / 0');
  assert.equal(c(15), 'Chaqueta de entretiempo / guantes de entretiempo / 0');
  assert.equal(c(20), 'Chaqueta de verano / guantes finos / 0');
  assert.equal(c(25), 'Chaqueta ventilada / guantes finos / 0');
  assert.ok(conjunto(40, 'caluroso').calor);
});

test('ropa: friolero y caluroso mueven los cortes 3 grados', () => {
  assert.equal(conjunto(17, 'friolero').guantes, 'guantes gordos');
  assert.equal(conjunto(18, 'friolero').guantes, 'guantes de entretiempo');
  assert.equal(conjunto(12, 'caluroso').guantes, 'guantes de entretiempo');
  assert.equal(conjunto(11, 'caluroso').guantes, 'guantes gordos');
  assert.equal(leerSensibilidad('friolero'), 'friolero');
  for (const mal of [null, '', 'otro']) assert.equal(leerSensibilidad(mal), 'normal');
  assert.ok((MOVE_KEYS as readonly string[]).includes(SENSIBILIDAD_KEY), 'se lleva en la mudanza');
});

test('ropa: sensación en marcha, solo donde vale la fórmula', () => {
  assert.equal(sensacion(5), -1);
  assert.equal(sensacion(0), -8);
  assert.equal(sensacion(10), 5);
  assert.equal(sensacion(11), null);
});

test('ropa: sales con frío y vuelves con menos', () => {
  const [hoy, manana] = de(datos((h) => (h < 12 ? 6 : 14)));
  const c = consejoRopa(hoy, 'normal')!;
  assert.equal(c.titular, 'Chaqueta de invierno y guantes gordos');
  assert.equal(c.detalle, 'A la ida (8:00 a 8:30), 6° como mínimo. En marcha, a 50 km/h, se sienten como 0°.');
  assert.deepEqual(c.filas.at(-1), {
    icono: 'reloj', tono: 'ida', titulo: 'A la vuelta, 14°',
    horas: 'Te sobrará la braga de cuello. Abre las cremalleras de la chaqueta o quítale el forro.',
  });
  assert.equal(manana.title, 'Mañana');
});

test('ropa: qué cambia en el segundo viaje', () => {
  const n = NIVELES;
  assert.equal(cambio(n[1], n[1]), 'Te vale la misma ropa.');
  assert.equal(cambio(n[2], n[0]), 'Más frío. Te hará falta: chaqueta de invierno, térmica, braga de cuello y cubrepiernas.');
  assert.equal(cambio(n[1], n[0]), 'Más frío. Te hará falta: térmica y cubrepiernas.');
  assert.equal(cambio(n[0], n[1]), 'Te sobrarán la térmica y el cubrepiernas.');
  assert.equal(cambio(n[4], n[5]), 'Abre las cremalleras de la chaqueta.');
  for (const a of n) for (const b of n) assert.ok(cambio(a, b).length > 10);
});

test('ropa: el traje de agua, puesto solo si llueve en el viaje con el que sales', () => {
  const llueve = { level: 'rain', rainMm: 1, rainProb: 90 } as const;
  const ida = datos(() => 12, { '2026-12-14T08:00': llueve });
  assert.equal(consejoRopa(de(ida)[0], 'normal')!.titular, 'Chaqueta con forro, guantes gordos y traje de agua');
  assert.ok(titulos(ida).includes('Traje de agua puesto'));
  const vuelta = datos(() => 12, { '2026-12-14T18:00': llueve });
  assert.equal(consejoRopa(de(vuelta)[0], 'normal')!.titular, 'Chaqueta con forro y guantes gordos');
  const fila = consejoRopa(de(vuelta)[0], 'normal')!.filas.find((f) => f.icono === 'gota')!;
  assert.deepEqual([fila.titulo, fila.horas], ['Llévate el traje de agua', 'Llueve a la vuelta. Y guantes impermeables.']);
  const quizas = datos(() => 12, { '2026-12-14T08:00': { level: 'maybe', rainProb: 50 } });
  assert.ok(titulos(quizas).includes('Llévate el traje de agua'));
  assert.ok(titulos(ida, null).includes('Llévate el traje de agua'), 'sin trayecto no se sabe si te pillará');
  assert.ok(!titulos(datos(() => 12)).some((t) => /agua/.test(t)));
});

test('ropa: hielo, rachas y calor', () => {
  assert.ok(titulos(datos(() => 2)).includes('Ojo con el hielo'));
  assert.ok(titulos(datos(() => 12, { '2026-12-14T18:00': { wind: 'gusts', gustKmh: 55 } })).includes('Nada suelto'));
  assert.ok(titulos(datos(() => 30)).includes('Agua para beber'));
});

test('ropa: sin trayecto, la mañana y la tarde que quedan', () => {
  const d = datos((h) => h);
  const [hoy] = de(d, '2026-12-14T06:10', null);
  assert.deepEqual(hoy.momentos.map((m) => [m.kind, m.when, m.status?.minTemp]), [['manana', '7 a 14 h', 7], ['tarde', '14 a 20 h', 14]]);
  assert.deepEqual(de(d, '2026-12-14T16:40', null)[0].momentos.map((m) => m.when), ['16 a 20 h']);
  assert.deepEqual(de(d, '2026-12-14T20:00', null).map((x) => x.title), ['Mañana']);
});

test('ropa: la respuesta corta, de noche la de mañana, y sin temperatura no se inventa nada', () => {
  const d = datos(() => 6);
  assert.equal(respuestaRopa(de(d), 'normal', false).texto, 'Chaqueta de invierno y guantes gordos');
  assert.equal(respuestaRopa(de(d, '2026-12-14T22:00'), 'normal', true).texto, 'Mañana: chaqueta de invierno y guantes gordos');
  assert.equal(respuestaRopa(de(datos(() => null)), 'normal', false).texto, 'Sin previsión todavía');
  assert.equal(respuestaRopa(de(new Map()), 'normal', false).texto, 'Sin previsión todavía');
});

test('ropa: el día sin trayecto, la mañana y la tarde de tu ciudad', () => {
  const dias = diasRopa(datos(() => 12), '2026-12-14T07:00', { ...T, dias: '0100000' }, 'barcelona');
  assert.deepEqual(dias.map((d) => d.momentos.map((m) => m.kind)), [['manana', 'tarde'], ['ida', 'vuelta']]);
});
