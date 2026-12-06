import { dayOf, currentHour } from './time.ts';

/** "07:45" -> "las 07:45"; "01:30" -> "la 01:30" */
export function theClock(clock: string): string {
  return `${clock.startsWith('01:') ? 'la' : 'las'} ${clock}`;
}

/** "07:45" -> "a las 07:45"; "01:30" -> "a la 01:30" */
export const atClock = (clock: string) => `a ${theClock(clock)}`;

/**
 * Aviso de previsión guardada (sin conexión): de cuándo es.
 *   hoy        -> "Sin conexión · previsión de las 07:45"
 *   ayer       -> "Sin conexión · previsión de ayer a las 21:30"
 *   otro día   -> "Sin conexión · previsión del jueves a las 21:30"
 */
export function offlineStatus(savedAt: number, now: number, timezone: string): string {
  const clock = new Intl.DateTimeFormat('es-ES', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(savedAt);
  const saved = dayOf(currentHour(timezone, new Date(savedAt)));
  const today = dayOf(currentHour(timezone, new Date(now)));
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  let when: string;
  if (saved === today) when = `de ${theClock(clock)}`;
  else if (saved === yesterday.toISOString().slice(0, 10)) when = `de ayer ${atClock(clock)}`;
  else {
    const weekday = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${saved}T12:00:00Z`));
    when = `del ${weekday} ${atClock(clock)}`;
  }
  return `Sin conexión · previsión ${when}`;
}
