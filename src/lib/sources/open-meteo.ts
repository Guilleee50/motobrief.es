import type { Forecast, HourData } from '../forecast.ts';
import { previousHour } from '../time.ts';
import type { Zone } from '../zones.ts';

export const OPEN_METEO_ORIGIN = 'https://api.open-meteo.com';

/**
 * Modelos que se piden, en una sola consulta:
 * - AROME HD (Météo-France, 1,5 km): los mm de lluvia y las rachas de viento. Acierta más en
 *   Barcelona, pero no da probabilidad y solo llega a unas 42-48 h vista.
 * - best_match (el modelo por defecto de Open-Meteo): la probabilidad, y los mm y las rachas
 *   de las horas que AROME HD no cubre.
 * Comparación con lo observado por Meteocat: tools/comparar-modelos.py (lluvia) y
 * tools/comparar-viento.py (rachas).
 */
const MAIN = 'meteofrance_arome_france_hd';
const DEFAULT = 'best_match';

/**
 * Consulta a Open-Meteo para una zona (ruta + parámetros, sin el dominio).
 * - past_days=1: incluye ayer, para saber si el suelo sigue mojado justo después de medianoche
 * - forecast_days=3: aunque la respuesta esté en caché unos minutos, "mañana" siempre está completo
 */
export function openMeteoPath(zone: Zone): string {
  const params = new URLSearchParams({
    latitude: String(zone.lat),
    longitude: String(zone.lon),
    hourly: 'precipitation,precipitation_probability,wind_gusts_10m',
    models: `${DEFAULT},${MAIN}`,
    timezone: zone.timezone,
    past_days: '1',
    forecast_days: '3',
  });
  return `/v1/forecast?${params}`;
}

/** Con varios modelos, Open-Meteo añade el nombre del modelo a cada variable */
type Series = (number | null)[];
type OpenMeteoHourly = { time: string[] } & Record<string, Series | undefined>;

const isSeries = (s: unknown, length: number): s is Series => Array.isArray(s) && s.length === length;

/**
 * Traduce una respuesta de Open-Meteo al formato propio. Lanza un error si no tiene la forma esperada.
 *
 * Open-Meteo da la lluvia (mm y probabilidad) y la racha máxima de la hora ANTERIOR a cada marca:
 * el dato de las 18:00 es de 17 a 18 h. El formato propio la etiqueta con la hora en que empieza
 * (17:00), así que aquí se resta una hora a cada marca.
 */
export function fromOpenMeteo(raw: unknown, zoneId: string): Forecast {
  const hourly = (raw as { hourly?: OpenMeteoHourly } | null)?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error('Respuesta de Open-Meteo con formato inesperado');

  const n = hourly.time.length;
  const mainMm = hourly[`precipitation_${MAIN}`];
  const defaultMm = hourly[`precipitation_${DEFAULT}`];
  const prob = hourly[`precipitation_probability_${DEFAULT}`];
  if (!isSeries(defaultMm, n) || !isSeries(prob, n)) {
    throw new Error('Respuesta de Open-Meteo con formato inesperado');
  }
  // Si algún día falta AROME HD o las rachas, se sigue sin ellos
  const main = isSeries(mainMm, n) ? mainMm : [];
  const series = (name: string): Series => {
    const s = hourly[name];
    return isSeries(s, n) ? s : [];
  };
  const mainGust = series(`wind_gusts_10m_${MAIN}`);
  const defaultGust = series(`wind_gusts_10m_${DEFAULT}`);

  const hours: HourData[] = hourly.time.map((time, i) => ({
    time: previousHour(time),
    rainMm: main[i] ?? defaultMm[i] ?? 0,
    rainProb: prob[i] ?? null,
    gustKmh: mainGust[i] ?? defaultGust[i] ?? null,
  }));

  return { zoneId, hours };
}
