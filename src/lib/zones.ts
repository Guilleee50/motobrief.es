/** Zonas disponibles. Añadir una zona = añadir una entrada aquí. */
export interface Zone {
  id: string;
  name: string;
  lat: number;
  lon: number;
  timezone: string;
}

export const ZONES: Zone[] = [
  { id: 'barcelona', name: 'Barcelona', lat: 41.39, lon: 2.17, timezone: 'Europe/Madrid' },
];

export const DEFAULT_ZONE = ZONES[0];
