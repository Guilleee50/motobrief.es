import type { Forecast } from './forecast.ts';
import { fromOpenMeteo } from './sources/open-meteo.ts';
import { zoneApiPath, type Zone } from './zones.ts';

/**
 * Dirección de la previsión en nuestro propio servidor: la de Barcelona; las demás ciudades
 * cuelgan de ella (/api/lluvia/<zona>, ver zoneApiPath). Detrás puede estar el proxy de
 * desarrollo, nginx con caché o un backend.
 */
export const API_PATH = '/api/lluvia';

/**
 * Cabecera que pone el service worker (public/sw.js) en la previsión guardada: el momento
 * (ms) en que llegó del servidor. Si la respuesta la lleva, es una copia de antes, sin conexión.
 */
export const SAVED_HEADER = 'X-Motobrief-Guardada';

export interface ForecastResult {
  forecast: Forecast;
  /** Si es la copia guardada (sin conexión), cuándo llegó; si es nueva, null */
  savedAt: number | null;
}

export async function fetchForecast(zone: Zone): Promise<ForecastResult> {
  const res = await fetch(zoneApiPath(zone), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`La API ha respondido ${res.status}`);
  return { forecast: fromOpenMeteo(await res.json(), zone.id), savedAt: savedAt(res.headers) };
}

export function savedAt(headers: Headers): number | null {
  const t = Number(headers.get(SAVED_HEADER));
  return headers.has(SAVED_HEADER) && Number.isFinite(t) && t > 0 ? t : null;
}
