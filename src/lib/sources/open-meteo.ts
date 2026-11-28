import type { Forecast, HourData } from '../forecast';

/** Lo que usamos de la respuesta de https://api.open-meteo.com/v1/forecast */
interface OpenMeteoHourly {
  time: string[];
  precipitation: (number | null)[];
  precipitation_probability: (number | null)[];
}

/** Traduce una respuesta de Open-Meteo al formato propio. Lanza un error si no tiene la forma esperada. */
export function fromOpenMeteo(raw: unknown, zoneId: string): Forecast {
  const hourly = (raw as { hourly?: OpenMeteoHourly } | null)?.hourly;
  if (
    !hourly ||
    !Array.isArray(hourly.time) ||
    !Array.isArray(hourly.precipitation) ||
    !Array.isArray(hourly.precipitation_probability) ||
    hourly.precipitation.length !== hourly.time.length ||
    hourly.precipitation_probability.length !== hourly.time.length
  ) {
    throw new Error('Respuesta de Open-Meteo con formato inesperado');
  }

  const hours: HourData[] = hourly.time.map((time, i) => ({
    time,
    rainMm: hourly.precipitation[i] ?? 0,
    rainProb: hourly.precipitation_probability[i] ?? null,
  }));

  return { zoneId, hours };
}
