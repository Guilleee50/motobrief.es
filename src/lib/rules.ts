import type { HourData } from './forecast.ts';

/**
 * Reglas del veredicto. Todos los umbrales están aquí: para ajustar cuándo
 * algo cuenta como "lluvia", se cambia THRESHOLDS y nada más.
 */
export const THRESHOLDS = {
  /** Desde estos mm en una hora, cuenta como lluvia */
  rainMm: 0.2,
  /**
   * Desde esta probabilidad (%), cuenta como lluvia aunque AROME HD no dé mm. La probabilidad
   * de best_match exagera: con AROME HD seco, de 60 a 80 % solo llovió el 15-20 % de las horas.
   * Con 90 / 40 (antes 60 / 30), de dic 2025 a nov 2026 en Barcelona: CSI de «Lluvia» 0,62
   * (antes 0,55), días con «Lluvia» sin llover 17 (antes 25), días con algún aviso sin llover
   * 33 (antes 38) y días con lluvia sin aviso 4 (antes 2; los nuevos, < 1 mm en todo el día).
   * Medido con tools/umbrales-probabilidad.py.
   */
  rainProb: 90,
  /** Desde esta probabilidad (%), "puede llover": de 30 a 50 % solo llovió el 10-15 % de las horas */
  maybeProb: 40,
  /** Si ha llovido en estas últimas horas, el suelo sigue mojado */
  wetRoadHours: 3,
  /**
   * Rachas previstas (km/h) desde las que se avisa. AROME HD exagera las rachas: con 50, avisa
   * ~47 días al año y detecta el 77 % de las horas con rachas reales de 40 o más en Barcelona,
   * con un 12 % de falsas alarmas (tools/comparar-viento.py, dic 2025 - nov 2026).
   */
  gustKmh: 50,
  /** Rachas fuertes (km/h): ~14 días al año; detecta el 80 % de las horas reales de 60 o más */
  strongGustKmh: 65,
  /**
   * Frío: puede haber hielo desde esta temperatura prevista (°C) o menos. En los valles (Sabadell,
   * Mollet, Granollers, Martorell) la previsión da las mañanas frías 1,2-2 °C más templadas de lo
   * que son; con 3 °C se cogen casi todas las mañanas con el aire a 1 °C o menos, y en las demás el
   * aire está a 1-3 °C (el asfalto, con cielo despejado, 2-3 °C más frío). En Barcelona y la costa
   * casi nunca llega. Dos inviernos, tools/comparar-hielo.py.
   */
  coldC: 3,
};

/** Umbrales de rachas (km/h). Cada zona puede tener los suyos (ver zones.ts) */
export interface GustThresholds {
  gustKmh: number;
  strongGustKmh: number;
}

export type RainLevel = 'dry' | 'maybe' | 'rain';
export type WindLevel = 'calm' | 'gusts' | 'strong';

export interface HourStatus {
  time: string;
  level: RainLevel;
  /** No llueve, pero ha llovido hace poco: asfalto, pintura y tapas resbalan */
  wetRoad: boolean;
  rainMm: number;
  rainProb: number | null;
  wind: WindLevel;
  gustKmh: number | null;
  /** Temperatura más baja de la hora (°C), si se sabe */
  tempC: number | null;
  /** Frío: puede haber hielo (tempC <= THRESHOLDS.coldC) */
  cold: boolean;
  /** Nublado (null o sin él: no se sabe). Solo cambia el dibujo de la portada (escena.ts) */
  cloudy?: boolean | null;
}

export const isCold = (tempC: number | null | undefined) => tempC != null && tempC <= THRESHOLDS.coldC;

export function rainLevel(hour: HourData): RainLevel {
  const prob = hour.rainProb ?? 0;
  if (hour.rainMm >= THRESHOLDS.rainMm || prob >= THRESHOLDS.rainProb) return 'rain';
  if (prob >= THRESHOLDS.maybeProb) return 'maybe';
  return 'dry';
}

export function windLevel(hour: HourData, gusts: GustThresholds = THRESHOLDS): WindLevel {
  const gust = hour.gustKmh ?? 0;
  if (gust >= gusts.strongGustKmh) return 'strong';
  if (gust >= gusts.gustKmh) return 'gusts';
  return 'calm';
}

/**
 * Evalúa cada hora. Las primeras horas solo pueden ver hacia atrás lo que haya en la lista.
 * `gusts`: los umbrales de rachas de la zona, si tiene propios (Zone.gusts).
 */
export function assess(hours: HourData[], gusts: GustThresholds = THRESHOLDS): HourStatus[] {
  return hours.map((hour, i) => {
    const level = rainLevel(hour);
    const previous = hours.slice(Math.max(0, i - THRESHOLDS.wetRoadHours), i);
    const wetRoad = level !== 'rain' && previous.some((h) => h.rainMm >= THRESHOLDS.rainMm);
    return {
      time: hour.time,
      level,
      wetRoad,
      rainMm: hour.rainMm,
      rainProb: hour.rainProb,
      wind: windLevel(hour, gusts),
      gustKmh: hour.gustKmh,
      tempC: hour.tempC ?? null,
      cold: isCold(hour.tempC),
      cloudy: hour.cloudy ?? null,
    };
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

/** Tramo seguido de horas iguales (mismo nivel de lluvia y mismo suelo), también las secas. */
export interface Segment {
  level: RainLevel;
  wetRoad: boolean;
  from: string;
  to: string;
  /** Lluvia total del tramo, en mm */
  rainMm: number;
  /** Probabilidad más alta del tramo */
  maxProb: number;
}

/** Parte un día en tramos para la barra y su lista. */
export function segments(statuses: HourStatus[]): Segment[] {
  const result: Segment[] = [];
  for (const s of statuses) {
    const last = result.at(-1);
    if (last && last.level === s.level && last.wetRoad === s.wetRoad && last.to === s.time) {
      last.to = nextHour(s.time);
      last.rainMm += s.rainMm;
      last.maxProb = Math.max(last.maxProb, s.rainProb ?? 0);
    } else {
      result.push({ level: s.level, wetRoad: s.wetRoad, from: s.time, to: nextHour(s.time), rainMm: s.rainMm, maxProb: s.rainProb ?? 0 });
    }
  }
  return result;
}

/** Tramo seguido de horas con aviso de viento. `maxGust`: la racha más fuerte del tramo, en km/h. */
export interface WindSpell {
  level: Exclude<WindLevel, 'calm'>;
  from: string;
  to: string;
  maxGust: number;
}

/**
 * Agrupa horas seguidas con aviso de viento: "rachas de hasta 52 km/h de 14 a 17 h".
 * Rachas y rachas fuertes seguidas van en el mismo tramo, que toma el nivel más alto.
 */
export function windSpells(statuses: HourStatus[]): WindSpell[] {
  const result: WindSpell[] = [];
  for (const s of statuses) {
    if (s.wind === 'calm') continue;
    const last = result.at(-1);
    const gust = s.gustKmh ?? 0;
    if (last && last.to === s.time) {
      last.to = nextHour(s.time);
      last.maxGust = Math.max(last.maxGust, gust);
      if (s.wind === 'strong') last.level = 'strong';
    } else {
      result.push({ level: s.wind, from: s.time, to: nextHour(s.time), maxGust: gust });
    }
  }
  return result;
}

/** Tramo seguido de horas con frío. `minTemp`: la temperatura más baja del tramo, en °C. */
export interface ColdSpell {
  from: string;
  to: string;
  minTemp: number;
}

/** Agrupa horas seguidas con frío: "hasta 1 °C de 5 a 9 h" */
export function coldSpells(statuses: HourStatus[]): ColdSpell[] {
  const result: ColdSpell[] = [];
  for (const s of statuses) {
    if (!s.cold || s.tempC === null) continue;
    const last = result.at(-1);
    if (last && last.to === s.time) {
      last.to = nextHour(s.time);
      last.minTemp = Math.min(last.minTemp, s.tempC);
    } else {
      result.push({ from: s.time, to: nextHour(s.time), minTemp: s.tempC });
    }
  }
  return result;
}

/** "-1 °C", "2 °C" (sin decimales ni "-0") */
export const degrees = (t: number) => `${Math.round(t) || 0} °C`;

/** "2026-11-28T23:00" -> "2026-11-29T00:00" (sin depender de la zona horaria del navegador). */
export function nextHour(time: string): string {
  const d = new Date(`${time}:00Z`);
  d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString().slice(0, 16);
}
