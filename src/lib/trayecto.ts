/**
 * «Tu trayecto» (0.21.0): salida, llegada, horas de ida y vuelta, lo que se tarda y qué días. Lo
 * comparten la portada, Ida y vuelta, Qué me pongo, Tráfico y Gasolineras. Se guarda en este navegador
 * (localStorage, TRAYECTO_KEY); si hay cuenta, también en ella (MOVE_KEYS) y, si el dispositivo tiene avisos,
 * en los avisos de la API (scripts/avisos-trayecto.ts).
 *
 * Migración: la primera vez que no hay TRAYECTO_KEY, se rellena con lo que ya guardaba Ida y vuelta
 * (`mb-ida-vuelta`: horas, minutos y zonas; `mb-avisos-dias`: días, L-V si no hay). La zona de la
 * lluvia sola (`motobrief-zona`) NO crea un trayecto: sin horas no se inventa la vuelta. Nada viejo
 * se borra y guardarTrayecto() sigue escribiendo `mb-ida-vuelta` y `mb-avisos-dias`, así que una
 * versión anterior de la web lo sigue leyendo. Quitar el trayecto deja SIN_TRAYECTO en la clave
 * (no se borra): así no vuelve a migrarse lo viejo.
 */
import { cabeTrayecto, DEFAULT_COMMUTE, MINUTES_OPTIONS, parseCommute, salidas, type Commute } from './commute.ts';
import { DEFAULT_DAYS, validDays } from './avisos.ts';
import { zoneById } from './zones.ts';

export const TRAYECTO_KEY = 'dm-trayecto';
/** Lo que había antes (Ida y vuelta) */
export const VIEJO = { trayectos: 'mb-ida-vuelta', dias: 'mb-avisos-dias' } as const;
/** Valor de TRAYECTO_KEY cuando alguien quita su trayecto */
export const SIN_TRAYECTO = 'ninguno';

export interface Trayecto {
  /** Ids de zones.ts. La ida va de `salida` a `llegada`; la vuelta, al revés */
  salida: string;
  llegada: string;
  /** "HH:MM" */
  ida: string;
  vuelta: string;
  /** Lo que se tarda en cada trayecto (MINUTES_OPTIONS) */
  minutos: number;
  /** 7 caracteres 0/1, de lunes a domingo: los días de la ida (la vuelta puede ser de madrugada, salidas()) */
  dias: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Lo guardado en TRAYECTO_KEY, si tiene buena pinta; si no, null */
export function parseTrayecto(raw: unknown): Trayecto | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { salida, llegada, ida, vuelta, minutos, dias } = raw as Record<string, unknown>;
  if (typeof salida !== 'string' || typeof llegada !== 'string' || !cabeTrayecto(salida, llegada)) return null;
  if (typeof ida !== 'string' || !TIME_RE.test(ida)) return null;
  if (typeof vuelta !== 'string' || !TIME_RE.test(vuelta)) return null;
  if (!MINUTES_OPTIONS.includes(minutos as (typeof MINUTES_OPTIONS)[number])) return null;
  if (!validDays(dias)) return null;
  return { salida, llegada, ida, vuelta, minutos: minutos as number, dias };
}

function json(value: string | null): unknown {
  if (value === null) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * El trayecto de este navegador. `migrado`: viene de lo de Ida y vuelta y hay que guardarlo
 * (guardarTrayecto) para que la próxima vez se lea de TRAYECTO_KEY.
 */
export function leerTrayecto(get: (key: string) => string | null): { trayecto: Trayecto | null; migrado: boolean } {
  const actual = get(TRAYECTO_KEY);
  // Hay clave (aunque sea SIN_TRAYECTO o esté rota): no se migra otra vez
  if (actual !== null) return { trayecto: parseTrayecto(json(actual)), migrado: false };
  const viejo = parseCommute(json(get(VIEJO.trayectos)));
  if (!viejo) return { trayecto: null, migrado: false };
  const dias = get(VIEJO.dias);
  return { trayecto: { ...deCommute(viejo), dias: validDays(dias) ? dias : DEFAULT_DAYS }, migrado: true };
}

/** Guarda el trayecto y, para lo que aún lo lee así (Ida y vuelta, versiones anteriores), el formato viejo */
export function guardarTrayecto(set: (key: string, value: string) => void, t: Trayecto): void {
  set(TRAYECTO_KEY, JSON.stringify(t));
  set(VIEJO.trayectos, JSON.stringify(aCommute(t)));
  set(VIEJO.dias, t.dias);
}

export function quitarTrayecto(set: (key: string, value: string) => void): void {
  set(TRAYECTO_KEY, SIN_TRAYECTO);
}

/** Al formato de commute.ts (Ida y vuelta, avisos) */
export function aCommute(t: Trayecto): Commute {
  return { ida: t.ida, vuelta: t.vuelta, minutes: t.minutos, from: t.salida, to: t.llegada };
}

export function deCommute(c: Commute): Omit<Trayecto, 'dias'> {
  return { salida: c.from, llegada: c.to, ida: c.ida, vuelta: c.vuelta, minutos: c.minutes };
}

/** Para empezar el formulario sin trayecto: tu ciudad en salida y llegada; si no la has elegido, vacías */
export function trayectoInicial(zonaLluvia: string | null): Trayecto {
  const zona = zoneById(zonaLluvia)?.id ?? '';
  return { ...deCommute(DEFAULT_COMMUTE), salida: zona, llegada: zona, dias: DEFAULT_DAYS };
}

/** ¿Sale algún trayecto ese día ("YYYY-MM-DD")? */
export const hayTrayecto = (day: string, t: Pick<Trayecto, 'ida' | 'vuelta' | 'dias'>): boolean => salidas(day, t, t.dias).length > 0;

/**
 * «Lo que tardas» que se propone entre dos ciudades: la primera opción en la que cabe el camino sin tráfico. `tabla`:
 * src/data/minutos-trayectos.json. null: la misma ciudad, por mar o no se sabe.
 */
export function proponerMinutos(tabla: Record<string, number>, salida: string, llegada: string): { minutos: number; sinTrafico: number } | null {
  const sinTrafico = tabla[`${salida}_${llegada}`] ?? tabla[`${llegada}_${salida}`];
  if (sinTrafico === undefined) return null;
  return { minutos: MINUTES_OPTIONS.find((m) => m >= sinTrafico) ?? MINUTES_OPTIONS.at(-1)!, sinTrafico };
}
