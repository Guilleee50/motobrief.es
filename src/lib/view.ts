import type { ColdSpell, HourStatus, Spell, WindSpell } from './rules.ts';
import { coldSpells, spells, windSpells } from './rules.ts';
import { dayOf, hourOf } from './time.ts';

/**
 * Debajo de «Mañana» (portada e «Ida y vuelta»): la previsión hecha la víspera acierta bastante
 * menos que la del mismo día (CSI 0,44-0,54 frente a 0,60-0,66; unos 15 días al año llueve sin
 * aviso, frente a 10). Medido con tools/comparar-manana.py. Texto, no solo color.
 */
export const TOMORROW_NOTE = 'Falla más que la de hoy: vuelve a mirarla por la mañana.';

/** Primera hora que se muestra para mañana (antes casi nadie sale) */
export const FIRST_HOUR = 6;

export interface ForecastView {
  current: HourStatus;
  today: { day: string; hours: HourStatus[] };
  tomorrow?: { day: string; hours: HourStatus[] };
  /** Todas las horas de hoy (desde ahora) y de mañana, también la madrugada, que no se enseña */
  ahead: HourStatus[];
  /** Próximo tramo con lluvia o posible lluvia después de la hora actual */
  upcoming?: Spell;
  /** Próximo tramo con aviso de viento después de la hora actual */
  upcomingWind?: WindSpell;
  /** Próximo tramo con frío después de la hora actual */
  upcomingCold?: ColdSpell;
}

/** Elige qué horas se enseñan: desde ahora hasta las 23 h de hoy, y mañana de 6 a 23 h. */
export function selectView(statuses: HourStatus[], now: string): ForecastView {
  const currentIndex = statuses.findIndex((s) => s.time === now);
  if (currentIndex === -1) throw new Error('La previsión no incluye la hora actual');

  const today = dayOf(now);
  const fromNow = statuses.slice(currentIndex);
  const tomorrowDay = fromNow.map((s) => dayOf(s.time)).find((d) => d !== today);
  // Sin pasado mañana: la fuente trae horas de más y un aviso suyo se diría "mañana"
  const ahead = fromNow.filter((s) => dayOf(s.time) === today || dayOf(s.time) === tomorrowDay);

  const view: ForecastView = {
    current: statuses[currentIndex],
    today: { day: today, hours: ahead.filter((s) => dayOf(s.time) === today) },
    ahead,
    upcoming: spells(ahead.slice(1))[0],
    upcomingWind: windSpells(ahead.slice(1))[0],
    upcomingCold: coldSpells(ahead.slice(1))[0],
  };
  if (tomorrowDay) {
    const hours = ahead.filter((s) => dayOf(s.time) === tomorrowDay && hourOf(s.time) >= FIRST_HOUR);
    if (hours.length > 0) view.tomorrow = { day: tomorrowDay, hours };
  }
  return view;
}
