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
 * - La temperatura (para el aviso de frío), de AROME HD y si no, de best_match.
 * - Las nubes (solo para el dibujo de la portada), de best_match: AROME HD no las da.
 * Donde AROME HD no llega (Zone.arome), solo best_match, también para los mm, las rachas y la temperatura.
 * Comparación con lo observado por Meteocat: tools/comparar-modelos.py (lluvia),
 * tools/comparar-viento.py (rachas) y tools/comparar-hielo.py (temperatura de las mañanas).
 */
const MAIN = 'meteofrance_arome_france_hd';
const DEFAULT = 'best_match';

/**
 * weather_code (tabla de la OMM): 0 despejado, 1 casi despejado, 2 parcialmente nublado, 3 cubierto
 * y, de ahí en adelante, niebla, lluvia, nieve o tormenta. Desde 2 es «nublado»: la clasificación
 * es la de Open-Meteo, sin umbral propio. Las de tormenta (95-99) no se usan: no se ha medido si
 * aciertan.
 */
const CLOUDY_FROM = 2;

/**
 * Consulta a Open-Meteo para una zona (ruta + parámetros, sin el dominio).
 * - past_days=1: incluye ayer, para saber si el suelo sigue mojado justo después de medianoche
 * - forecast_days=3: aunque la respuesta esté en caché unos minutos, "mañana" siempre está completo
 */
export function openMeteoPath(zone: Zone): string {
  const params = new URLSearchParams({
    latitude: String(zone.lat),
    longitude: String(zone.lon),
    hourly: 'precipitation,precipitation_probability,wind_gusts_10m,temperature_2m,weather_code',
    models: zone.arome ? `${DEFAULT},${MAIN}` : DEFAULT,
    timezone: zone.timezone,
    past_days: '1',
    forecast_days: '3',
  });
  return `/v1/forecast?${params}`;
}

/** Con varios modelos, Open-Meteo añade el nombre del modelo a cada variable; con uno solo, no */
type Series = (number | null)[];
type OpenMeteoHourly = { time: string[] } & Record<string, Series | undefined>;

const isSeries = (s: unknown, length: number): s is Series => Array.isArray(s) && s.length === length;

/**
 * Traduce una respuesta de Open-Meteo al formato propio. Lanza un error si no tiene la forma esperada.
 *
 * Open-Meteo da la lluvia (mm y probabilidad) y la racha máxima de la hora ANTERIOR a cada marca:
 * el dato de las 18:00 es de 17 a 18 h. El formato propio la etiqueta con la hora en que empieza
 * (17:00), así que aquí se resta una hora a cada marca. La temperatura, en cambio, es la del
 * momento de la marca: la de la hora de 17 a 18 h es la más baja de las 17:00 y las 18:00. Las nubes
 * también son del momento: las de 17 a 18 h son las de las 17:00.
 */
export function fromOpenMeteo(raw: unknown, zoneId: string): Forecast {
  const hourly = (raw as { hourly?: OpenMeteoHourly } | null)?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error('Respuesta de Open-Meteo con formato inesperado');

  const n = hourly.time.length;
  const mainMm = hourly[`precipitation_${MAIN}`];
  const porDefecto = (name: string) => hourly[`${name}_${DEFAULT}`] ?? hourly[name];
  const defaultMm = porDefecto('precipitation');
  const prob = porDefecto('precipitation_probability');
  if (!isSeries(defaultMm, n) || !isSeries(prob, n)) {
    throw new Error('Respuesta de Open-Meteo con formato inesperado');
  }
  // Si algún día falta AROME HD o las rachas, se sigue sin ellos
  const main = isSeries(mainMm, n) ? mainMm : [];
  const series = (s: Series | undefined): Series => (isSeries(s, n) ? s : []);
  const mainGust = series(hourly[`wind_gusts_10m_${MAIN}`]);
  const defaultGust = series(porDefecto('wind_gusts_10m'));
  const mainTemp = series(hourly[`temperature_2m_${MAIN}`]);
  const defaultTemp = series(porDefecto('temperature_2m'));
  const code = series(porDefecto('weather_code'));
  const cloudy = (i: number): boolean | null => (code[i] == null ? null : code[i] >= CLOUDY_FROM);
  const temp = (i: number): number | null => (i < 0 ? null : mainTemp[i] ?? defaultTemp[i] ?? null);
  const lowest = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

  const hours: HourData[] = hourly.time.map((time, i) => ({
    time: previousHour(time),
    rainMm: main[i] ?? defaultMm[i] ?? 0,
    rainProb: prob[i] ?? null,
    gustKmh: mainGust[i] ?? defaultGust[i] ?? null,
    tempC: lowest(temp(i - 1), temp(i)),
    cloudy: cloudy(i - 1),
  }));

  return { zoneId, hours };
}
