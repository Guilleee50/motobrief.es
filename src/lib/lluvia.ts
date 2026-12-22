/**
 * La página Lluvia (0.23.0): qué enseña cada tarjeta de día (Hoy y Mañana). Sin DOM: lo pinta
 * src/lib/render.ts. Los umbrales son los de rules.ts; aquí no hay ninguno nuevo.
 *
 * - Línea del día: un trozo por tramo (lluvia, puede llover, suelo mojado, seco), con su anchura en
 *   horas, y debajo una franja fina con las rachas (de aviso o fuertes).
 * - Lista: los tramos con algo que decir, las rachas y el frío. Un día seco entero, una línea.
 * - Hora a hora: una columna por hora con la probabilidad, la temperatura y la racha; al tocarla,
 *   su detalle.
 */
import { coldSpells, degrees, segments, THRESHOLDS, windSpells, type HourStatus, type Segment } from './rules.ts';
import { dayLabel, hourOf } from './time.ts';
import { coldText, endHour, gustText } from './verdict.ts';

/** Cómo se pinta cada cosa (clases c-* de interior.css) */
export type Tono = 'lluvia' | 'puede' | 'mojado' | 'seco' | 'rachas' | 'fuertes' | 'frio';

export interface Trozo {
  tono: Tono;
  /** Dónde empieza y cuánto ocupa, de 0 a 1 en el ancho del día */
  desde: number;
  ancho: number;
}

export interface FilaDia {
  /** Clase c-* del círculo (interior.css); «ropa» e «ida», en Qué me pongo */
  tono: Tono | 'ropa' | 'ida' | 'frio' | 'fuertes';
  /** Icono (src/components/interfaz/iconos.ts); reloj, en Ida y vuelta, si la previsión no llega */
  icono: 'gota' | 'puede-llover' | 'suelo-mojado' | 'sol' | 'rachas' | 'helada' | 'reloj' | 'ropa' | 'guantes' | 'pantalon' | 'termometro';
  /** Sin datos: círculo gris (Ida y vuelta) */
  apagada?: boolean;
  titulo: string;
  /** «19 a 20 h» */
  horas: string;
  /** A la derecha: «1,5 mm», «60 %» */
  extra?: string;
}

export interface Columna {
  /** "2026-12-19T19:00" */
  time: string;
  hora: string;
  tono: Tono;
  estado: string;
  /** «53 %» o «–» */
  probabilidad: string;
  /** Alto de la barra, de 0 a 1 (la probabilidad; sin ella, nada) */
  alto: number;
  /** «13°» o «–» */
  temperatura: string;
  /** «57» o «–» */
  racha: string;
  /** La racha lleva aviso: rachas o fuertes */
  viento: Exclude<Tono, 'lluvia' | 'puede' | 'mojado' | 'seco' | 'frio'> | null;
  /** Para el lector de pantalla: «19 h, Lluvia, 53 %, 13 °C, racha de 57 km/h» */
  etiqueta: string;
  detalle: { lluvia: string; probabilidad: string; racha: string; minima: string };
}

export interface TarjetaDia {
  dia: string;
  /** «sábado, 19 de diciembre» */
  fecha: string;
  primera: number;
  linea: Trozo[];
  viento: Trozo[];
  /** Horas debajo de la línea: 19 h ... 24 h */
  marcas: number[];
  filas: FilaDia[];
  columnas: Columna[];
  /** Para el lector de pantalla, lo que dice la línea */
  resumen: string;
}

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function tono(s: Pick<HourStatus, 'level' | 'wetRoad'>): Tono {
  if (s.level === 'rain') return 'lluvia';
  if (s.level === 'maybe') return 'puede';
  return s.wetRoad ? 'mojado' : 'seco';
}

/** Nombre de un tramo o de una hora */
export function estado(s: Pick<HourStatus, 'level' | 'wetRoad'>): string {
  if (s.level === 'rain') return 'Lluvia';
  if (s.level === 'maybe') return s.wetRoad ? 'Suelo mojado, puede llover' : 'Puede llover';
  return s.wetRoad ? 'Suelo mojado' : 'Seco';
}

/** «19 a 20 h»; las 00:00 en que termina un tramo son las 24 h */
const horas = (t: { from: string; to: string }) => `${hourOf(t.from)} a ${endHour(t.to)} h`;

function trozos<T extends { from: string; to: string }>(tramos: T[], primera: number, tonoDe: (t: T) => Tono): Trozo[] {
  const total = 24 - primera;
  return tramos.map((t) => ({
    tono: tonoDe(t),
    desde: (hourOf(t.from) - primera) / total,
    ancho: (endHour(t.to) - hourOf(t.from)) / total,
  }));
}

/** Marcas debajo de la línea: la primera, 12 y 18 si caben, y 24 */
export function marcas(primera: number): number[] {
  return [primera, ...[12, 18].filter((h) => h >= primera + 3 && h <= 21), 24];
}

function filas(segs: Segment[], dia: HourStatus[]): FilaDia[] {
  const result: FilaDia[] = [];
  for (const s of segs) {
    const seco = s.level === 'dry' && !s.wetRoad;
    if (seco && segs.length > 1) continue;
    if (seco) {
      result.push({ tono: 'seco', icono: 'sol', titulo: 'Sin lluvia prevista', horas: horas(s) });
      continue;
    }
    const t = tono(s);
    const icono = t === 'lluvia' ? 'gota' : t === 'puede' ? 'puede-llover' : 'suelo-mojado';
    const extra = s.level === 'rain' && s.rainMm > 0 ? `${mm.format(s.rainMm)} mm` : s.level === 'maybe' ? `${s.maxProb} %` : undefined;
    result.push({ tono: t, icono, titulo: estado(s), horas: horas(s), extra });
  }
  for (const w of windSpells(dia)) {
    result.push({ tono: w.level === 'strong' ? 'fuertes' : 'rachas', icono: 'rachas', titulo: gustText(w), horas: horas(w) });
  }
  for (const c of coldSpells(dia)) {
    result.push({ tono: 'frio', icono: 'helada', titulo: `${coldText(c)}: puede haber hielo`, horas: horas(c) });
  }
  return result;
}

export function columna(s: HourStatus): Columna {
  const hora = `${hourOf(s.time)} h`;
  const viento = s.wind === 'strong' ? 'fuertes' : s.wind === 'gusts' ? 'rachas' : null;
  const racha = s.gustKmh === null ? null : Math.round(s.gustKmh);
  const e = estado(s);
  const partes = [
    hora,
    e,
    s.rainProb === null ? '' : `${s.rainProb} %`,
    s.tempC === null ? '' : degrees(s.tempC),
    racha === null ? '' : `racha de ${racha} km/h`,
  ];
  return {
    time: s.time,
    hora,
    tono: tono(s),
    estado: e,
    probabilidad: s.rainProb === null ? '–' : `${s.rainProb} %`,
    alto: (s.rainProb ?? 0) / 100,
    temperatura: s.tempC === null ? '–' : `${Math.round(s.tempC) || 0}°`,
    racha: racha === null ? '–' : String(racha),
    viento,
    etiqueta: partes.filter(Boolean).join(', '),
    detalle: {
      lluvia: s.rainMm > 0 ? `${mm.format(s.rainMm)} mm` : 'sin lluvia',
      probabilidad: s.rainProb === null ? '–' : `${s.rainProb} %`,
      racha: racha === null ? '–' : `${racha} km/h`,
      minima: s.tempC === null ? '–' : degrees(s.tempC),
    },
  };
}

/** Todo lo de la tarjeta de un día. `dia`: sus horas, desde la primera que se enseña */
export function tarjetaDia(day: string, dia: HourStatus[]): TarjetaDia {
  const primera = hourOf(dia[0].time);
  const segs = segments(dia);
  const ventosos = windSpells(dia);
  const lista = filas(segs, dia);
  return {
    dia: day,
    fecha: dayLabel(day),
    primera,
    linea: trozos(segs, primera, tono),
    viento: trozos(ventosos, primera, (w) => (w.level === 'strong' ? 'fuertes' : 'rachas')),
    marcas: marcas(primera),
    filas: lista,
    columnas: dia.map(columna),
    resumen: `De ${primera} a 24 h: ${lista.map((f) => `${f.titulo[0].toLowerCase()}${f.titulo.slice(1)}, de ${f.horas}`).join('; ')}`,
  };
}

/** Texto sobre las columnas: dónde está la línea discontinua */
export const PISTA_HORAS = `Toca una hora para ver el detalle. La línea marca el ${THRESHOLDS.maybeProb} %: desde ahí, «Puede llover».`;

/** Altura de la línea discontinua, de 0 a 1 */
export const LINEA_PUEDE = THRESHOLDS.maybeProb / 100;
