import type { Forecast, HourData } from '../forecast.ts';
import type { Zone } from '../zones.ts';

export const OPEN_METEO_ORIGIN = 'https://api.open-meteo.com';

/**
 * Consulta a Open-Meteo para una zona (ruta + parámetros, sin el dominio).
 * - past_days=1: incluye ayer, para saber si el suelo sigue mojado justo después de medianoche
 * - forecast_days=3: aunque la respuesta esté en caché unos minutos, "mañana" siempre está completo
 */
export function openMeteoPath(zone: Zone): string {
  const params = new URLSearchParams({
    latitude: String(zone.lat),
    longitude: String(zone.lon),
    hourly: 'precipitation,precipitation_probability',
    timezone: zone.timezone,
    past_days: '1',
    forecast_days: '3',
  });
  return `/v1/forecast?${params}`;
}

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
