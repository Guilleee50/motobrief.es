/**
 * «Ida y vuelta» (probadores): con la hora de ida, la de vuelta y lo que se tarda, qué tiempo
 * hace en cada trayecto hoy y mañana. Sin DOM: lo pinta commute-render.ts.
 *
 * Un trayecto toca todas las horas en las que va en moto: salir a las 8:45 y tardar 30 min
 * mira las de 8 y 9 h. De esas horas se queda con lo peor (lluvia > puede llover > suelo mojado
 * > seco, y la racha más fuerte), con las mismas reglas que la portada (rules.ts).
 */
import { type HourStatus, type RainLevel, type WindLevel } from './rules.ts';

export interface Commute {
  /** "HH:MM" */
  ida: string;
  vuelta: string;
  /** Lo que se tarda en cada trayecto */
  minutes: number;
}

export const MINUTES_OPTIONS = [15, 30, 45, 60] as const;
export const DEFAULT_COMMUTE: Commute = { ida: '08:00', vuelta: '18:00', minutes: 30 };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Lo guardado en el navegador, si tiene buena pinta; si no, null */
export function parseCommute(raw: unknown): Commute | null {
  if (!raw || typeof raw !== 'object') return null;
  const { ida, vuelta, minutes } = raw as Record<string, unknown>;
  if (typeof ida !== 'string' || !TIME_RE.test(ida)) return null;
  if (typeof vuelta !== 'string' || !TIME_RE.test(vuelta)) return null;
  if (!MINUTES_OPTIONS.includes(minutes as (typeof MINUTES_OPTIONS)[number])) return null;
  return { ida, vuelta, minutes: minutes as number };
}

// Las horas son locales de la zona ("2026-12-03T08:45"); para sumar minutos se tratan como UTC,
// así no influye la zona horaria del navegador.
const toMinutes = (dayTime: string) => Date.parse(`${dayTime}:00Z`) / 60_000;
const fromMinutes = (m: number) => new Date(m * 60_000).toISOString().slice(0, 16);

/** "2026-12-03" -> "2026-12-04" */
export const nextDay = (day: string) => fromMinutes(toMinutes(`${day}T00:00`) + 24 * 60).slice(0, 10);

/** "8:45" (sin cero delante, como el resto de la web) */
const clock = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1');

/** Horas ("YYYY-MM-DDTHH:00") que toca un trayecto que sale ese día a esa hora */
export function tripHours(day: string, time: string, minutes: number): string[] {
  const start = toMinutes(`${day}T${time}`);
  const end = start + minutes;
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
  return {
    level,
    wetRoad: level !== 'rain' && all.some((h) => h.wetRoad),
    rainMm: Math.round(all.reduce((sum, h) => sum + h.rainMm, 0) * 10) / 10,
    maxProb: Math.max(...all.map((h) => h.rainProb ?? 0)),
    wind: worst(WIND_ORDER, all.map((h) => h.wind)),
    maxGust: gusts.length ? Math.max(...gusts) : null,
  };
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
 * con minutos ("YYYY-MM-DDTHH:MM"). Si hoy ya no queda ninguno, solo mañana.
 */
export function commuteView(statuses: HourStatus[], now: string, c: Commute): CommuteDay[] {
  const byTime = new Map(statuses.map((s) => [s.time, s]));
  const nowMin = toMinutes(now);
  const today = now.slice(0, 10);
  const days: CommuteDay[] = [];
  for (const [title, day] of [['Hoy', today], ['Mañana', nextDay(today)]] as const) {
    const trips: Trip[] = [];
    for (const kind of ['ida', 'vuelta'] as const) {
      const start = toMinutes(`${day}T${c[kind]}`);
      if (start + c.minutes <= nowMin) continue; // ya ha terminado
      const end = fromMinutes(start + c.minutes).slice(11, 16);
      trips.push({
        kind,
        when: `${clock(c[kind])} a ${clock(end)}`,
        status: tripStatus(byTime, tripHours(day, c[kind], c.minutes)),
      });
    }
    // Primero el que antes sale (puede ser la vuelta si se trabaja de noche)
    trips.sort((a, b) => toMinutes(`${day}T${c[a.kind]}`) - toMinutes(`${day}T${c[b.kind]}`));
    if (trips.length) days.push({ title, day, trips, headline: headline(trips) });
  }
  return days;
}

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

/** Cómo se ve un trayecto: nombre corto y el dato que lo explica */
export function tripText(s: TripStatus): { label: string; detail: string } {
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
  return { label, detail };
}

/** Racha del trayecto si hay aviso: "Rachas de 55 km/h" */
export function windText(s: TripStatus): string | null {
  if (s.wind === 'calm' || s.maxGust === null) return null;
  return `${s.wind === 'strong' ? 'Rachas fuertes' : 'Rachas'} de ${Math.round(s.maxGust)} km/h`;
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
