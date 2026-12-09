import type { ForecastView } from './view.ts';
import {
  coldSpells,
  degrees,
  spells,
  windSpells,
  type ColdSpell,
  type HourStatus,
  type RainLevel,
  type Spell,
  type WindLevel,
  type WindSpell,
} from './rules.ts';
import { dayOf, hourOf } from './time.ts';

/** Textos de la pantalla principal: la respuesta, en una frase, y qué hacer. */
export interface Verdict {
  /** Color de la pantalla */
  level: RainLevel;
  headline: string;
  detail: string;
  /** Rachas de ahora o las próximas, si hay aviso */
  wind?: string;
  /** Consejo, solo si hay rachas ahora mismo (según lo peor del tramo, como el texto) */
  windAdvice?: string;
  /** Frío (puede haber hielo) de ahora o el próximo */
  cold?: string;
  /** Consejo, solo si hace frío ahora mismo */
  coldAdvice?: string;
}

export const COLD_ADVICE = 'Puede haber hielo en zonas de sombra, puentes y rotondas: frena y tumba con suavidad.';

/** "Frío (1 °C)", con la más baja del tramo */
export function coldText(spell: Pick<ColdSpell, 'minTemp'>): string {
  return `Frío (${degrees(spell.minTemp)})`;
}

const WIND_TEXT: Record<Exclude<WindLevel, 'calm'>, string> = {
  gusts: 'Rachas',
  strong: 'Rachas fuertes',
};

const WIND_ADVICE: Record<Exclude<WindLevel, 'calm'>, string> = {
  gusts: 'Cuidado al adelantar camiones y en zonas abiertas: puentes, rondas y frente al mar.',
  strong: 'En una moto ligera, piénsate si salir. Si sales, más despacio, agarre firme y lejos de camiones.',
};

/** Las 00:00 en que termina un tramo se dicen "24 h" para que "de 22 a 24 h" se entienda */
export function endHour(to: string): number {
  return hourOf(to) || 24;
}

/** "de 19 a 22 h" */
export function range(spell: { from: string; to: string }): string {
  return `de ${hourOf(spell.from)} a ${endHour(spell.to)} h`;
}

/** "Rachas de hasta 52 km/h" */
export function gustText(spell: WindSpell): string {
  return `${WIND_TEXT[spell.level]} de hasta ${Math.round(spell.maxGust)} km/h`;
}

/** "las 18 h", "la 1 h", "mañana a las 14 h". Con `end`, las 00:00 son las 24 h del día anterior. */
function at(time: string, today: string, end = false): string {
  const midnight = end && hourOf(time) === 0;
  const hour = midnight ? 24 : hourOf(time);
  const day = midnight ? dayOf(new Date(Date.parse(`${time}:00Z`) - 3_600_000).toISOString()) : dayOf(time);
  const clock = `${hour === 1 ? 'la' : 'las'} ${hour} h`;
  return day === today ? clock : `mañana a ${clock}`;
}

/** Frases sobre la próxima lluvia, solo del día en que empieza */
function rainAhead(next: Spell, all: Spell[], today: string): string {
  const day = dayOf(next.from);
  const isToday = day === today;
  const rain = all.find((s) => s.level === 'rain' && s.from >= next.from && dayOf(s.from) === day);
  const when = isToday ? '' : 'Mañana, ';
  let text: string;
  if (next.level === 'rain') {
    text = `${when}${isToday ? 'Lluvia' : 'lluvia'} ${range(next)}.`;
  } else {
    text = `${isToday ? 'Puede' : 'Mañana puede'} llover ${range(next)}${rain ? `, y lluvia ${range(rain)}` : ''}.`;
  }
  if (!isToday) return text;
  return `${text} Lleva el traje de agua${rain ? '' : ' por si acaso'}.`;
}

/** Qué decir del momento actual, a partir de las horas de hoy y mañana. */
export function verdict(view: ForecastView): Verdict {
  const { current, ahead, upcoming, upcomingWind, upcomingCold } = view;
  const today = dayOf(current.time);
  const all = spells(ahead);
  const result: Verdict = { level: current.level, ...rainVerdict(view, all, upcoming, today) };

  if (current.wind !== 'calm') {
    const now = windSpells(ahead)[0];
    result.wind = `${gustText(now)} hasta ${at(now.to, today, true)}`;
    result.windAdvice = WIND_ADVICE[now.level];
  } else if (upcomingWind) {
    const day = dayOf(upcomingWind.from) === today ? '' : 'mañana ';
    result.wind = `${gustText(upcomingWind)} ${day}${range(upcomingWind)}`;
  }

  if (current.cold) {
    const now = coldSpells(ahead)[0];
    result.cold = `${coldText(now)} hasta ${at(now.to, today, true)}`;
    result.coldAdvice = COLD_ADVICE;
  } else if (upcomingCold) {
    const day = dayOf(upcomingCold.from) === today ? '' : 'mañana ';
    result.cold = `${coldText(upcomingCold)} ${day}${range(upcomingCold)}: puede haber hielo`;
  }
  return result;
}

function rainVerdict(
  { current, ahead, tomorrow }: ForecastView,
  all: Spell[],
  upcoming: Spell | undefined,
  today: string,
): Pick<Verdict, 'headline' | 'detail'> {
  if (current.level === 'rain') {
    const now = all[0];
    const after: HourStatus | undefined = ahead.find((s) => s.time === now.to);
    let then = '';
    if (after?.level === 'maybe') then = after.wetRoad ? ' Después aún puede llover y el suelo sigue mojado.' : ' Después aún puede llover.';
    else if (after?.wetRoad) then = ' Después, el suelo sigue mojado.';
    return {
      headline: `Lluvia hasta ${at(now.to, today, true)}`,
      detail: `Traje de agua, más distancia de frenado y cuidado con la pintura del suelo.${then}`,
    };
  }

  if (current.level === 'maybe') {
    const rain = all.find((s) => s.level === 'rain' && dayOf(s.from) === today);
    return {
      headline: 'Puede llover',
      detail: [
        `Probabilidad del ${current.rainProb ?? 0} % esta hora.`,
        current.wetRoad ? 'El suelo está mojado.' : '',
        rain ? `Lluvia ${range(rain)}: lleva el traje de agua.` : 'Lleva el traje de agua por si acaso.',
      ].filter(Boolean).join(' '),
    };
  }

  if (current.wetRoad) {
    return {
      headline: 'Suelo mojado',
      detail: [
        'No llueve, pero las líneas blancas, los pasos de cebra y las tapas metálicas resbalan.',
        upcoming ? rainAhead(upcoming, all, today) : '',
      ].filter(Boolean).join(' '),
    };
  }

  if (upcoming) {
    return { headline: `Seco hasta ${at(upcoming.from, today)}`, detail: rainAhead(upcoming, all, today) };
  }
  return { headline: tomorrow ? 'Seco hoy y mañana' : 'Seco hoy', detail: 'Deja el traje de agua en casa.' };
}
