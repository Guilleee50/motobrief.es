/** Hora actual en la zona horaria indicada, en el mismo formato que las previsiones: "YYYY-MM-DDTHH:00". */
export function currentHour(timezone: string, now: Date = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:00`;
}

/** "2026-11-28T18:00" -> "2026-11-28" */
export const dayOf = (time: string) => time.slice(0, 10);

/** "2026-11-28T18:00" -> 18 */
export const hourOf = (time: string) => Number(time.slice(11, 13));

/** "2026-11-28" -> "sábado 28 de noviembre" */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${day}T12:00:00Z`));
}

/** "2026-11-29T00:00" -> "2026-11-28T23:00" (sin depender de la zona horaria del navegador). */
export function previousHour(time: string): string {
  const d = new Date(`${time}:00Z`);
  d.setUTCHours(d.getUTCHours() - 1);
  return d.toISOString().slice(0, 16);
}
