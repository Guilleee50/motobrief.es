import type { Forecast } from './forecast.ts';
import { fromOpenMeteo } from './sources/open-meteo.ts';
import type { Zone } from './zones.ts';

/**
 * Dirección de la previsión en nuestro propio servidor. La web solo conoce esta
 * dirección: detrás puede estar el proxy de desarrollo, nginx con caché o un backend.
 */
export const API_PATH = '/api/lluvia';

export async function fetchForecast(zone: Zone): Promise<Forecast> {
  const res = await fetch(API_PATH, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`La API ha respondido ${res.status}`);
  return fromOpenMeteo(await res.json(), zone.id);
}
