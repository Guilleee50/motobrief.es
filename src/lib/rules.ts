import type { HourData } from './forecast.ts';

/**
 * Reglas del veredicto. Todos los umbrales están aquí: para ajustar cuándo
 * algo cuenta como "lluvia", se cambia THRESHOLDS y nada más.
 */
export const THRESHOLDS = {
  /** Desde estos mm en una hora, cuenta como lluvia */
  rainMm: 0.2,
  /** Desde esta probabilidad (%), cuenta como lluvia */
  rainProb: 60,
  /** Desde esta probabilidad (%), "puede llover" */
  maybeProb: 30,
  /** Si ha llovido en estas últimas horas, el suelo sigue mojado */
  wetRoadHours: 3,
};

export type RainLevel = 'dry' | 'maybe' | 'rain';

export interface HourStatus {
  time: string;
  level: RainLevel;
  /** No llueve, pero ha llovido hace poco: asfalto, pintura y tapas resbalan */
  wetRoad: boolean;
  rainMm: number;
  rainProb: number | null;
}

export function rainLevel(hour: HourData): RainLevel {
  const prob = hour.rainProb ?? 0;
  if (hour.rainMm >= THRESHOLDS.rainMm || prob >= THRESHOLDS.rainProb) return 'rain';
  if (prob >= THRESHOLDS.maybeProb) return 'maybe';
  return 'dry';
}

/** Evalúa cada hora. Las primeras horas solo pueden ver hacia atrás lo que haya en la lista. */
export function assess(hours: HourData[]): HourStatus[] {
  return hours.map((hour, i) => {
    const level = rainLevel(hour);
    const previous = hours.slice(Math.max(0, i - THRESHOLDS.wetRoadHours), i);
    const wetRoad = level !== 'rain' && previous.some((h) => h.rainMm >= THRESHOLDS.rainMm);
    return { time: hour.time, level, wetRoad, rainMm: hour.rainMm, rainProb: hour.rainProb };
  });
}

/** Tramo seguido de horas con el mismo nivel de lluvia. `to` es la hora en que termina (exclusiva). */
export interface Spell {
  level: Exclude<RainLevel, 'dry'>;
  from: string;
  to: string;
}

/** Agrupa horas consecutivas con lluvia o posible lluvia: "lluvia de 18 a 20 h". */
export function spells(statuses: HourStatus[]): Spell[] {
  const result: Spell[] = [];
  for (const s of statuses) {
    const last = result.at(-1);
    if (s.level === 'dry') continue;
    if (last && last.level === s.level && last.to === s.time) {
      last.to = nextHour(s.time);
    } else {
      result.push({ level: s.level, from: s.time, to: nextHour(s.time) });
    }
  }
  return result;
}

/** "2026-11-28T23:00" -> "2026-11-29T00:00" (sin depender de la zona horaria del navegador). */
export function nextHour(time: string): string {
  const d = new Date(`${time}:00Z`);
  d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString().slice(0, 16);
}
