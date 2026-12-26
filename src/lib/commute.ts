/**
 * «Ida y vuelta», con dos modos, para hoy y mañana:
 * - Ida y vuelta: con la hora de ida, la de vuelta y lo que se tarda, qué tiempo hace en cada trayecto.
 * - Franja: desde una hora hasta otra (8:00 a 16:00), qué tiempo hace en cada tramo.
 * Sin DOM: lo pinta commute-render.ts.
 *
 * Un trayecto toca todas las horas en las que va en moto: salir a las 8:45 y tardar 30 min
 * mira las de 8 y 9 h. De esas horas se queda con lo peor (lluvia > puede llover > suelo mojado
 * > seco, y la racha más fuerte), con las mismas reglas que la portada (rules.ts).
 */
import {
  coldSpells,
  degrees,
  isCold,
  segments,
  windSpells,
  type ColdSpell,
  type HourStatus,
  type RainLevel,
  type Segment,
  type WindLevel,
  type WindSpell,
} from './rules.ts';
import { DEFAULT_ZONE, kmEntre, zoneById } from './zones.ts';

export interface Commute {
  /** "HH:MM" */
  ida: string;
  vuelta: string;
  /** Lo que se tarda en cada trayecto */
  minutes: number;
  /** Zona de salida (la ida va de `from` a `to`; la vuelta, al revés). Ids de zones.ts */
  from: string;
  to: string;
}

/** Hasta 150: el par más lento a MAX_KM o menos son 148 min sin tráfico (src/data/minutos-trayectos.json) */
export const MINUTES_OPTIONS = [15, 30, 45, 60, 75, 90, 120, 150] as const;
export const DEFAULT_COMMUTE: Commute = { ida: '08:00', vuelta: '18:00', minutes: 30, from: DEFAULT_ZONE.id, to: DEFAULT_ZONE.id };

/**
 * Lo más lejos que pueden estar la salida y la llegada, en línea recta: solo se mira el tiempo en las dos
 * puntas, y en un trayecto más largo no se vería la lluvia de en medio. De paso, ninguno mezcla dos horas:
 * de Canarias a la Península hay más (lo comprueba un test).
 */
export const MAX_KM = 100;

/** Km entre dos ciudades por su id; si alguna no existe, infinito */
export function kmTrayecto(from: string, to: string): number {
  const [a, b] = [zoneById(from), zoneById(to)];
  return a && b ? kmEntre(a, b) : Infinity;
}
export const cabeTrayecto = (from: string, to: string): boolean => kmTrayecto(from, to) <= MAX_KM;

/** Zona válida; sin zona (lo guardado antes de la 0.13.0), Barcelona; una que no existe, null */
function zoneId(raw: unknown): string | null {
  if (raw === undefined) return DEFAULT_ZONE.id;
  return typeof raw === 'string' && zoneById(raw) ? raw : null;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Lo guardado en el navegador, si tiene buena pinta; si no, null */
export function parseCommute(raw: unknown): Commute | null {
  if (!raw || typeof raw !== 'object') return null;
  const { ida, vuelta, minutes } = raw as Record<string, unknown>;
  if (typeof ida !== 'string' || !TIME_RE.test(ida)) return null;
  if (typeof vuelta !== 'string' || !TIME_RE.test(vuelta)) return null;
  if (!MINUTES_OPTIONS.includes(minutes as (typeof MINUTES_OPTIONS)[number])) return null;
  const from = zoneId((raw as Record<string, unknown>).from);
  const to = zoneId((raw as Record<string, unknown>).to);
  if (!from || !to || !cabeTrayecto(from, to)) return null;
  return { ida, vuelta, minutes: minutes as number, from, to };
}

/** Zonas que mira cada trayecto: la ida, de `from` a `to`; la vuelta, de `to` a `from` */
export function tripZones(c: Pick<Commute, 'from' | 'to'>, kind: 'ida' | 'vuelta'): string[] {
  const zones = kind === 'ida' ? [c.from, c.to] : [c.to, c.from];
  return zones[0] === zones[1] ? [zones[0]] : zones;
}

// Las horas son locales de la zona ("2026-12-03T08:45"); para sumar minutos se tratan como UTC,
// así no influye la zona horaria del navegador.
const toMinutes = (dayTime: string) => Date.parse(`${dayTime}:00Z`) / 60_000;
const fromMinutes = (m: number) => new Date(m * 60_000).toISOString().slice(0, 16);

/** "2026-12-03" -> "2026-12-04" */
export const nextDay = (day: string) => fromMinutes(toMinutes(`${day}T00:00`) + 24 * 60).slice(0, 10);

/** "8:45" (sin cero delante, como el resto de la web) */
const clock = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1');

/** 0 = lunes ... 6 = domingo */
export const weekday = (day: string): number => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
const TODOS = '1111111';

/** La vuelta antes que la ida (turno de noche): es del día siguiente */
export const vuelveOtroDia = (c: Pick<Commute, 'ida' | 'vuelta'>): boolean => c.vuelta < c.ida;

/**
 * Qué trayectos salen ese día. `dias` (7 caracteres 0/1, de lunes a domingo) son los de la ida: con la vuelta de
 * madrugada, la del viernes sale el sábado, y el lunes no hay ninguna si el domingo no se va.
 */
export function salidas(day: string, c: Pick<Commute, 'ida' | 'vuelta'>, dias: string = TODOS): Trip['kind'][] {
  const hoy = weekday(day);
  const deLaVuelta = vuelveOtroDia(c) ? (hoy + 6) % 7 : hoy;
  return [...(dias[hoy] === '1' ? (['ida'] as const) : []), ...(dias[deLaVuelta] === '1' ? (['vuelta'] as const) : [])];
}

/** Horas ("YYYY-MM-DDTHH:00") que toca un trayecto que sale ese día a esa hora */
export function tripHours(day: string, time: string, minutes: number): string[] {
  const start = toMinutes(`${day}T${time}`);
  return hoursBetween(start, start + minutes);
}

/** Horas que toca el intervalo [start, end) (en minutos) */
function hoursBetween(start: number, end: number): string[] {
  const hours: string[] = [];
  for (let h = Math.floor(start / 60) * 60; h < end; h += 60) hours.push(`${fromMinutes(h).slice(0, 13)}:00`);
  return hours;
}

export interface TripStatus {
  level: RainLevel;
  /** No llueve en el trayecto, pero el suelo sigue mojado */
  wetRoad: boolean;
  rainMm: number;
  maxProb: number;
  wind: WindLevel;
  maxGust: number | null;
  /** Temperatura más baja del trayecto (°C), si se sabe */
  minTemp: number | null;
  /** Frío: puede haber hielo */
  cold: boolean;
  /**
   * Con dos zonas, el nombre de la única en la que está lo peor (lluvia, puede llover o suelo
   * mojado): «Llueve en Sabadell». Sin él, es igual en las dos (o solo hay una zona).
   */
  where?: string;
}

/** Previsión de cada zona: id de zona -> hora -> estado */
export type ZoneStatuses = Map<string, Map<string, HourStatus>>;

export function byZone(statuses: Map<string, HourStatus[]>): ZoneStatuses {
  return new Map([...statuses].map(([zone, hs]) => [zone, new Map(hs.map((h) => [h.time, h]))]));
}

const RAIN_ORDER: RainLevel[] = ['dry', 'maybe', 'rain'];
const WIND_ORDER: WindLevel[] = ['calm', 'gusts', 'strong'];
const worst = <T>(order: T[], values: T[]) => order[Math.max(...values.map((v) => order.indexOf(v)))];

/** Lo peor de las horas del trayecto; null si la previsión no las tiene todas */
export function tripStatus(byTime: Map<string, HourStatus>, hours: string[]): TripStatus | null {
  const hs = hours.map((h) => byTime.get(h));
  if (hs.length === 0 || hs.some((h) => !h)) return null;
  const all = hs as HourStatus[];
  const level = worst(RAIN_ORDER, all.map((h) => h.level));
  const gusts = all.map((h) => h.gustKmh).filter((g): g is number => g !== null);
  const temps = all.map((h) => h.tempC).filter((t): t is number => t != null);
  const minTemp = temps.length ? Math.min(...temps) : null;
  return {
    level,
    wetRoad: level !== 'rain' && all.some((h) => h.wetRoad),
    rainMm: Math.round(all.reduce((sum, h) => sum + h.rainMm, 0) * 10) / 10,
    maxProb: Math.max(...all.map((h) => h.rainProb ?? 0)),
    wind: worst(WIND_ORDER, all.map((h) => h.wind)),
    maxGust: gusts.length ? Math.max(...gusts) : null,
    minTemp,
    cold: isCold(minTemp),
  };
}

/** Cuánto molesta la lluvia de un trayecto: lluvia > puede llover > suelo mojado > seco */
const rainRank = (s: TripStatus) => (s.level === 'rain' ? 3 : s.level === 'maybe' ? 2 : s.wetRoad ? 1 : 0);

/**
 * Lo peor del trayecto en todas sus zonas (las horas del trayecto en cada una): no se sabe en
 * qué punto del camino te pilla. null si a alguna zona le falta previsión para esas horas.
 */
export function tripStatusIn(zones: ZoneStatuses, ids: string[], hours: string[]): TripStatus | null {
  const each = ids.map((id) => {
    const byTime = zones.get(id);
    return byTime ? tripStatus(byTime, hours) : null;
  });
  if (each.length === 0 || each.some((s) => !s)) return null;
  const all = each as TripStatus[];
  if (all.length === 1) return all[0];
  const top = Math.max(...all.map(rainRank));
  const worstOnes = all.filter((s) => rainRank(s) === top);
  const level = worst(RAIN_ORDER, all.map((s) => s.level));
  const gusts = all.map((s) => s.maxGust).filter((g): g is number => g !== null);
  const temps = all.map((s) => s.minTemp).filter((t): t is number => t !== null);
  const minTemp = temps.length ? Math.min(...temps) : null;
  const merged: TripStatus = {
    level,
    wetRoad: level !== 'rain' && all.some((s) => s.wetRoad),
    rainMm: Math.max(...all.map((s) => s.rainMm)),
    maxProb: Math.max(...all.map((s) => s.maxProb)),
    wind: worst(WIND_ORDER, all.map((s) => s.wind)),
    maxGust: gusts.length ? Math.max(...gusts) : null,
    minTemp,
    cold: isCold(minTemp),
  };
  if (top > 0 && worstOnes.length === 1) merged.where = zoneById(ids[all.indexOf(worstOnes[0])])?.name;
  return merged;
}

export interface Trip {
  kind: 'ida' | 'vuelta';
  /** "8:45 a 9:15" */
  when: string;
  /** null: la previsión no llega a esas horas */
  status: TripStatus | null;
}

export interface CommuteDay {
  title: 'Hoy' | 'Mañana';
  day: string;
  trips: Trip[];
  headline: string;
}

/**
 * Hoy (solo los trayectos que no han terminado) y mañana. `now` es la hora local de la zona
 * con minutos ("YYYY-MM-DDTHH:MM"). Un día sin trayectos (o en el que ya no queda ninguno) no sale. `dias`, como en salidas().
 */
export function commuteView(zones: ZoneStatuses, now: string, c: Commute, dias: string = TODOS): CommuteDay[] {
  const nowMin = toMinutes(now);
  const today = now.slice(0, 10);
  const days: CommuteDay[] = [];
  for (const [title, day] of [['Hoy', today], ['Mañana', nextDay(today)]] as const) {
    const trips: Trip[] = [];
    for (const kind of salidas(day, c, dias)) {
      const start = toMinutes(`${day}T${c[kind]}`);
      if (start + c.minutes <= nowMin) continue; // ya ha terminado
      const end = fromMinutes(start + c.minutes).slice(11, 16);
      trips.push({
        kind,
        when: `${clock(c[kind])} a ${clock(end)}`,
        status: tripStatusIn(zones, tripZones(c, kind), tripHours(day, c[kind], c.minutes)),
      });
    }
    // Primero el que antes sale (puede ser la vuelta si se trabaja de noche)
    trips.sort((a, b) => toMinutes(`${day}T${c[a.kind]}`) - toMinutes(`${day}T${c[b.kind]}`));
    if (trips.length) days.push({ title, day, trips, headline: headline(trips) });
  }
  return days;
}

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

/** Cómo se ve un trayecto o un tramo: nombre corto y el dato que lo explica */
export function tripText(s: Pick<TripStatus, 'level' | 'wetRoad' | 'rainMm' | 'maxProb' | 'where'>): { label: string; detail: string } {
  let label: string;
  let detail = '';
  if (s.level === 'rain') {
    label = 'Llueve';
    detail = s.rainMm > 0 ? `${mm.format(s.rainMm)} mm` : `${s.maxProb} %`;
  } else if (s.level === 'maybe') {
    label = s.wetRoad ? 'Puede llover, suelo mojado' : 'Puede llover';
    detail = `${s.maxProb} %`;
  } else {
    label = s.wetRoad ? 'Suelo mojado' : 'Seco';
  }
  if (s.where) label += ` en ${s.where}`;
  return { label, detail };
}

/** Racha del trayecto si hay aviso: "Rachas de 55 km/h" */
export function windText(s: TripStatus): string | null {
  if (s.wind === 'calm' || s.maxGust === null) return null;
  return `${s.wind === 'strong' ? 'Rachas fuertes' : 'Rachas'} de ${Math.round(s.maxGust)} km/h`;
}

/** Frío del trayecto si hay aviso: "Frío (1 °C): puede haber hielo" */
export function coldTripText(s: Pick<TripStatus, 'cold' | 'minTemp'>): string | null {
  if (!s.cold || s.minTemp === null) return null;
  return `Frío (${degrees(s.minTemp)}): puede haber hielo`;
}

const which = (kinds: Trip['kind'][]) =>
  kinds.length === 2 ? 'a la ida y a la vuelta' : kinds[0] === 'ida' ? 'a la ida' : 'a la vuelta';

/** La frase del día: "Te mojas a la vuelta", "No te mojas"... */
export function headline(trips: Trip[]): string {
  const known = trips.filter((t) => t.status) as (Trip & { status: TripStatus })[];
  if (known.length === 0) return 'Sin previsión todavía';
  const kinds = (test: (s: TripStatus) => boolean) => known.filter((t) => test(t.status)).map((t) => t.kind);
  const rain = kinds((s) => s.level === 'rain');
  if (rain.length) return `Te mojas ${which(rain)}`;
  const maybe = kinds((s) => s.level === 'maybe');
  if (maybe.length) return `Puede que te mojes ${which(maybe)}`;
  const wet = kinds((s) => s.wetRoad);
  if (wet.length) return `Seco, pero con suelo mojado ${which(wet)}`;
  return known.length === trips.length ? 'No te mojas' : 'No te mojas (de momento)';
}

// ---- Franja ----

export interface Span {
  /** "HH:MM"; si `hasta` es antes que `desde`, la franja termina al día siguiente */
  desde: string;
  hasta: string;
  /** Dónde (id de zones.ts) */
  zone: string;
}

export const DEFAULT_SPAN: Span = { desde: '08:00', hasta: '16:00', zone: DEFAULT_ZONE.id };

export function parseSpan(raw: unknown): Span | null {
  if (!raw || typeof raw !== 'object') return null;
  const { desde, hasta } = raw as Record<string, unknown>;
  if (typeof desde !== 'string' || !TIME_RE.test(desde)) return null;
  if (typeof hasta !== 'string' || !TIME_RE.test(hasta) || hasta === desde) return null;
  const zone = zoneId((raw as Record<string, unknown>).zone);
  if (!zone) return null;
  return { desde, hasta, zone };
}

export interface SpanDay {
  title: 'Hoy' | 'Mañana';
  day: string;
  /** "8:00 a 16:00"; hoy, desde ahora si ya ha empezado */
  when: string;
  /** Tramos seguidos de horas iguales (seco, suelo mojado, puede llover, lluvia) */
  parts: Segment[];
  winds: WindSpell[];
  colds: ColdSpell[];
  /** La previsión no llega al final de la franja */
  incomplete: boolean;
  headline: string;
}

const hourRange = (s: { from: string; to: string }) => `${Number(s.from.slice(11, 13))} a ${Number(s.to.slice(11, 13)) || 24} h`;
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0]);

/** La frase de la franja: "Llueve de 12 a 14 h", "No llueve"... */
export function spanHeadline(parts: Segment[], incomplete: boolean): string {
  if (parts.length === 0) return 'Sin previsión todavía';
  const of = (test: (p: Segment) => boolean) => parts.filter(test).map((p) => `de ${hourRange(p)}`);
  const rain = of((p) => p.level === 'rain');
  if (rain.length) return `Llueve ${list(rain)}`;
  const maybe = of((p) => p.level === 'maybe');
  if (maybe.length) return `Puede llover ${list(maybe)}`;
  const wet = of((p) => p.wetRoad);
  if (wet.length) return `Seco, pero con suelo mojado ${list(wet)}`;
  return incomplete ? 'No llueve (de momento)' : 'No llueve';
}

/** Hoy (lo que queda de la franja) y mañana. `now`: "YYYY-MM-DDTHH:MM" de la zona. */
export function spanView(statuses: HourStatus[], now: string, span: Span): SpanDay[] {
  const byTime = new Map(statuses.map((s) => [s.time, s]));
  const nowMin = toMinutes(now);
  const today = now.slice(0, 10);
  const days: SpanDay[] = [];
  for (const [title, day] of [['Hoy', today], ['Mañana', nextDay(today)]] as const) {
    let start = toMinutes(`${day}T${span.desde}`);
    let end = toMinutes(`${day}T${span.hasta}`);
    if (end <= start) end += 24 * 60;
    if (end <= nowMin) continue; // ya ha terminado
    start = Math.max(start, nowMin);
    const hours = hoursBetween(start, end);
    const known = hours.map((h) => byTime.get(h)).filter((h): h is HourStatus => !!h);
    const parts = segments(known);
    const incomplete = known.length < hours.length;
    days.push({
      title,
      day,
      when: `${clock(fromMinutes(start).slice(11, 16))} a ${clock(fromMinutes(end).slice(11, 16))}`,
      parts,
      winds: windSpells(known),
      colds: coldSpells(known),
      incomplete,
      headline: spanHeadline(parts, incomplete),
    });
  }
  return days;
}

/** "Rachas de hasta 55 km/h de 14 a 16 h" */
export function spanWindText(w: WindSpell): string {
  return `${w.level === 'strong' ? 'Rachas fuertes' : 'Rachas'} de hasta ${Math.round(w.maxGust)} km/h, de ${hourRange(w)}`;
}

/** "Frío (1 °C) de 6 a 9 h: puede haber hielo" */
export function spanColdText(c: ColdSpell): string {
  return `Frío (${degrees(c.minTemp)}) de ${hourRange(c)}: puede haber hielo`;
}

/** "de 12 a 14 h" de un tramo */
export const partRange = hourRange;

/** Hora local de la zona con minutos: "YYYY-MM-DDTHH:MM" */
export function nowInZone(timezone: string, now: Date = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
