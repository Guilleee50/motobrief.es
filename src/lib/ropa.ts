/**
 * «Qué me pongo hoy» (0.31.0): la ropa para tu trayecto según la temperatura más baja, la lluvia y
 * las rachas de cada viaje. Sin DOM: lo pintan src/pages/que-me-pongo.astro y la portada.
 *
 * - Con trayecto, la ida y la vuelta (commuteView). Sin él, la mañana y la tarde de tu zona (TRAMOS).
 * - Manda el primer viaje que queda; del segundo se dice qué sobra o qué hay que llevarse (en
 *   Barcelona piden ropa distinta unos 230 días al año: histórico de Open-Meteo, 2023-2026).
 * - Los cortes (NIVELES) son un criterio nuestro, no una medida: «friolero» y «caluroso» los mueven
 *   MARGEN grados. Lo elegido se queda en el navegador (SENSIBILIDAD_KEY).
 */
import { byZone, coldTripText, commuteView, nextDay, tripStatus, windText, type TripStatus } from './commute.ts';
import type { FilaDia } from './lluvia.ts';
import type { HourStatus } from './rules.ts';
import { aCommute, hayTrayecto, type Trayecto } from './trayecto.ts';

export const SENSIBILIDAD_KEY = 'dm-ropa';
export const SENSIBILIDADES = [
  { id: 'friolero', nombre: 'Friolero' },
  { id: 'normal', nombre: 'Normal' },
  { id: 'caluroso', nombre: 'Caluroso' },
] as const;
export type Sensibilidad = (typeof SENSIBILIDADES)[number]['id'];
/** Grados que se suman a la temperatura antes de elegir la ropa */
export const MARGEN: Record<Sensibilidad, number> = { friolero: -3, normal: 0, caluroso: 3 };

export function leerSensibilidad(raw: string | null): Sensibilidad {
  return SENSIBILIDADES.find((s) => s.id === raw)?.id ?? 'normal';
}

export interface Conjunto {
  chaqueta: string;
  guantes: string;
  pantalon: string;
  /** Con su artículo, para «te sobrará la braga de cuello» */
  extras: readonly string[];
  /** Más de 25°: beber */
  calor?: boolean;
}

/** De más frío a más calor. Guantes gordos hasta 15°: con los de entretiempo a 11° el usuario se quedaba corto.
 * `hasta`: grados (redondeados), sin incluir */
export const NIVELES: readonly (Conjunto & { hasta: number })[] = [
  { hasta: 5, chaqueta: 'Chaqueta de invierno', guantes: 'guantes gordos', pantalon: 'Pantalón de moto con forro', extras: ['la térmica', 'la braga de cuello', 'el cubrepiernas'] },
  { hasta: 10, chaqueta: 'Chaqueta de invierno', guantes: 'guantes gordos', pantalon: 'Pantalón de moto con forro', extras: ['la braga de cuello'] },
  { hasta: 15, chaqueta: 'Chaqueta con forro', guantes: 'guantes gordos', pantalon: 'Pantalón de moto', extras: [] },
  { hasta: 20, chaqueta: 'Chaqueta de entretiempo', guantes: 'guantes de entretiempo', pantalon: 'Pantalón de moto', extras: [] },
  { hasta: 25, chaqueta: 'Chaqueta de verano', guantes: 'guantes finos', pantalon: 'Pantalón de moto ventilado', extras: [] },
  { hasta: Infinity, chaqueta: 'Chaqueta ventilada', guantes: 'guantes finos', pantalon: 'Pantalón de moto ventilado', extras: [], calor: true },
];

/** Se redondea antes de comparar: lo que se decide es lo mismo que se lee («10°» ya no es menos de 10) */
export function conjunto(tempC: number, s: Sensibilidad): Conjunto {
  const t = Math.round(tempC) + MARGEN[s];
  return NIVELES.find((n) => t < n.hasta)!;
}

/** Velocidad de la sensación en marcha: ciudad y rondas */
export const KMH = 50;

/** Sensación térmica en marcha (fórmula de Environment Canada, solo válida hasta 10 °C); null con más */
export function sensacion(tempC: number, kmh = KMH): number | null {
  if (Math.round(tempC) > 10) return null;
  const v = kmh ** 0.16;
  return Math.round(13.12 + 0.6215 * tempC - 11.37 * v + 0.3965 * tempC * v);
}

export interface Momento {
  kind: 'ida' | 'vuelta' | 'manana' | 'tarde';
  /** "8:00 a 8:30" */
  when: string;
  status: TripStatus | null;
}
export interface DiaRopa {
  title: 'Hoy' | 'Mañana';
  day: string;
  momentos: Momento[];
}

/** Sin trayecto: a qué horas se mira tu zona (hasta las 20, cuando la portada pasa a mañana) */
export const TRAMOS = [
  { kind: 'manana', desde: 7, hasta: 14 },
  { kind: 'tarde', desde: 14, hasta: 20 },
] as const;

/** Hoy (lo que queda) y mañana. `ahora`: "YYYY-MM-DDTHH:MM". Los días sin trayecto, la mañana y la tarde de `zona` (tu ciudad) */
export function diasRopa(porZona: Map<string, HourStatus[]>, ahora: string, trayecto: Trayecto | null, zona: string): DiaRopa[] {
  const viajes = trayecto ? commuteView(byZone(porZona), ahora, aCommute(trayecto), trayecto.dias) : [];
  const horas = new Map((porZona.get(zona) ?? []).map((h) => [h.time, h]));
  const hoy = ahora.slice(0, 10);
  const dias: DiaRopa[] = [];
  for (const [title, day] of [['Hoy', hoy], ['Mañana', nextDay(hoy)]] as const) {
    if (trayecto && hayTrayecto(day, trayecto)) {
      const v = viajes.find((d) => d.day === day);
      if (v) dias.push({ title, day, momentos: v.trips });
      continue;
    }
    const ya = title === 'Hoy' ? Number(ahora.slice(11, 13)) : 0;
    const momentos = TRAMOS.filter((t) => t.hasta > ya).map((t) => {
      const desde = Math.max(t.desde, ya);
      const tramo = Array.from({ length: t.hasta - desde }, (_, i) => `${day}T${String(desde + i).padStart(2, '0')}:00`);
      return { kind: t.kind, when: `${desde} a ${t.hasta} h`, status: tripStatus(horas, tramo) };
    });
    if (momentos.length) dias.push({ title, day, momentos });
  }
  return dias;
}

const CUANDO = { ida: 'a la ida', vuelta: 'a la vuelta', manana: 'por la mañana', tarde: 'por la tarde' } as const;
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const lista = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : (xs[0] ?? ''));
const sinArticulo = (s: string) => s.replace(/^(la|el) /, '');
const grados = (t: number) => `${Math.round(t)}°`;

type Sabido = Momento & { status: TripStatus & { minTemp: number } };
const sabidos = (d: DiaRopa) => d.momentos.filter((m): m is Sabido => m.status?.minTemp != null);

export interface ConsejoRopa {
  /** «Chaqueta de invierno y guantes gordos» */
  titular: string;
  /** Con cuántos grados sales y cómo se sienten en marcha */
  detalle: string;
  filas: FilaDia[];
}

/** Del segundo viaje: qué sobra, qué falta o que vale lo mismo */
export function cambio(antes: Conjunto, luego: Conjunto): string {
  const a = NIVELES.indexOf(antes as (typeof NIVELES)[number]);
  const b = NIVELES.indexOf(luego as (typeof NIVELES)[number]);
  if (a === b) return 'Te vale la misma ropa.';
  if (b < a) {
    const mas = [
      ...(luego.chaqueta !== antes.chaqueta ? [minuscula(luego.chaqueta)] : []),
      ...(luego.guantes !== antes.guantes ? [luego.guantes] : []),
      ...luego.extras.filter((x) => !antes.extras.includes(x)).map(sinArticulo),
    ];
    return mas.length ? `Más frío. Te hará falta: ${lista(mas)}.` : 'Algo más de frío, pero te vale la misma ropa.';
  }
  const frases: string[] = [];
  const sobra = antes.extras.filter((x) => !luego.extras.includes(x));
  if (sobra.length) frases.push(`Te sobrará${sobra.length > 1 ? 'n' : ''} ${lista(sobra)}.`);
  if (luego.guantes !== antes.guantes) frases.push(`Mejor con ${luego.guantes}.`);
  if (luego.chaqueta !== antes.chaqueta) frases.push(/invierno|forro/.test(antes.chaqueta) ? 'Abre las cremalleras de la chaqueta o quítale el forro.' : 'Abre las cremalleras de la chaqueta.');
  return frases.join(' ') || 'Algo más de calor, pero te vale la misma ropa.';
}

/** El traje de agua: puesto si llueve en el viaje con el que sales; si no, guardado */
function agua(ms: Sabido[]): { puesto: boolean; fila: FilaDia } | null {
  const con = (nivel: TripStatus['level']) => ms.filter((m) => m.status.level === nivel);
  const llueve = con('rain');
  const quizas = con('maybe');
  if (!llueve.length && !quizas.length) return null;
  // Sin trayecto son muchas horas: no se sabe si te pillará
  const puesto = llueve[0] === ms[0] && ms[0]?.kind !== 'manana' && ms[0]?.kind !== 'tarde';
  const partes = [
    ...(llueve.length ? [`llueve ${lista(llueve.map((m) => CUANDO[m.kind]))}`] : []),
    ...(quizas.length ? [`puede llover ${lista(quizas.map((m) => CUANDO[m.kind]))}`] : []),
  ];
  return {
    puesto,
    fila: {
      icono: 'gota',
      tono: llueve.length ? 'lluvia' : 'puede',
      titulo: puesto ? 'Traje de agua puesto' : 'Llévate el traje de agua',
      horas: `${mayuscula(lista(partes))}.${llueve.length ? ' Y guantes impermeables.' : ''}`,
    },
  };
}

export function consejoRopa(d: DiaRopa, s: Sensibilidad): ConsejoRopa | null {
  const ms = sabidos(d);
  if (!ms.length) return null;
  const [sale, luego] = ms;
  const ropa = conjunto(sale.status.minTemp, s);
  const lluvia = agua(ms);
  const piezas = [ropa.chaqueta, ropa.guantes, ...(lluvia?.puesto ? ['traje de agua'] : [])];
  const siente = sensacion(sale.status.minTemp);

  const filas: FilaDia[] = [
    { icono: 'ropa', tono: 'ropa', titulo: ropa.chaqueta, horas: 'Con protecciones.' },
    { icono: 'guantes', tono: 'ropa', titulo: mayuscula(ropa.guantes), horas: ropa.guantes === 'guantes finos' ? 'Siempre, también en verano.' : 'Las manos son lo primero que se enfría.' },
    { icono: 'pantalon', tono: 'ropa', titulo: ropa.pantalon, horas: 'Con protecciones en las rodillas.' },
  ];
  if (ropa.extras.length) {
    filas.push({ icono: 'termometro', tono: 'frio', titulo: mayuscula(lista(ropa.extras.map(sinArticulo))), horas: 'Contra el frío.' });
  }
  if (lluvia) filas.push(lluvia.fila);
  if (ropa.calor) filas.push({ icono: 'gota', tono: 'rachas', titulo: 'Agua para beber', horas: 'Con calor te deshidratas antes de notarlo.' });
  if (luego) {
    filas.push({
      icono: 'reloj',
      tono: 'ida',
      titulo: `${mayuscula(CUANDO[luego.kind])}, ${grados(luego.status.minTemp)}`,
      horas: cambio(ropa, conjunto(luego.status.minTemp, s)),
    });
  }
  const viento = ms.find((m) => m.status.wind === 'strong') ?? ms.find((m) => m.status.wind !== 'calm');
  if (viento) {
    filas.push({
      icono: 'rachas',
      tono: viento.status.wind === 'strong' ? 'fuertes' : 'rachas',
      titulo: 'Nada suelto',
      horas: `${windText(viento.status)} ${CUANDO[viento.kind]}.`,
    });
  }
  const hielo = ms.filter((m) => m.status.cold).sort((a, b) => a.status.minTemp - b.status.minTemp)[0];
  if (hielo) filas.push({ icono: 'helada', tono: 'frio', titulo: 'Ojo con el hielo', horas: `${coldTripText(hielo.status)} ${CUANDO[hielo.kind]}.` });

  return {
    titular: lista(piezas),
    detalle:
      `${mayuscula(CUANDO[sale.kind])} (${sale.when}), ${grados(sale.status.minTemp)} como mínimo.` +
      (siente === null ? '' : ` En marcha, a ${KMH} km/h, se sienten como ${grados(siente)}.`),
    filas,
  };
}

/** La respuesta corta, para la portada y el titular. `manana`: ya ha pasado el último viaje de hoy */
export function respuestaRopa(dias: DiaRopa[], s: Sensibilidad, manana: boolean): { texto: string; dia: DiaRopa | null } {
  const dia = dias.find((d) => d.title === (manana ? 'Mañana' : 'Hoy')) ?? null;
  const c = dia && consejoRopa(dia, s);
  if (!c) return { texto: manana ? 'Mañana: sin previsión todavía' : 'Sin previsión todavía', dia };
  return { texto: manana ? `Mañana: ${minuscula(c.titular)}` : c.titular, dia };
}
