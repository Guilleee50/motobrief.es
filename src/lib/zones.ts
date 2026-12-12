import type { GustThresholds } from './rules.ts';

/**
 * Zonas disponibles. Añadir una zona = añadir una entrada aquí y su línea en el `map` de
 * deploy/nginx.conf (un test comprueba que coinciden).
 *
 * - `id`: su dirección (diademoto.com/<id>) y la de su previsión (/api/lluvia/<id>). Barcelona
 *   está en la portada y en /api/lluvia, como antes de que hubiera zonas.
 * - `lat`/`lon`: el centro del municipio, con dos decimales (~1 km; AROME HD tiene 1,5 km).
 * - `gusts`: umbrales de rachas propios, si los de THRESHOLDS no le sirven. Medido con
 *   tools/comparar-zonas.py (un año, una estación de Meteocat por zona): en Terrassa (YK),
 *   Mollet (Parets, XG) y Martorell/Rubí (Castellbisbal, XC) AROME HD da rachas más flojas de
 *   las medidas y con 50/65 solo detectaba el 61-66 % de las horas con rachas de 40 o más.
 *   Con 45/60 detecta el 79-85 %, como Barcelona con 50/65.
 */
export interface Zone {
  id: string;
  name: string;
  lat: number;
  lon: number;
  timezone: string;
  gusts?: GustThresholds;
}

const TZ = 'Europe/Madrid';
const WINDY: GustThresholds = { gustKmh: 45, strongGustKmh: 60 };

export const ZONES: Zone[] = [
  { id: 'barcelona', name: 'Barcelona', lat: 41.39, lon: 2.17, timezone: TZ },
  { id: 'hospitalet', name: "L'Hospitalet", lat: 41.36, lon: 2.1, timezone: TZ },
  { id: 'badalona', name: 'Badalona', lat: 41.45, lon: 2.25, timezone: TZ },
  { id: 'santa-coloma', name: 'Santa Coloma', lat: 41.45, lon: 2.21, timezone: TZ },
  { id: 'cornella', name: 'Cornellà', lat: 41.36, lon: 2.07, timezone: TZ },
  { id: 'sant-boi', name: 'Sant Boi', lat: 41.34, lon: 2.04, timezone: TZ },
  { id: 'el-prat', name: 'El Prat', lat: 41.33, lon: 2.1, timezone: TZ },
  { id: 'castelldefels', name: 'Castelldefels', lat: 41.28, lon: 1.98, timezone: TZ },
  { id: 'molins-de-rei', name: 'Molins de Rei', lat: 41.41, lon: 2.02, timezone: TZ },
  { id: 'sant-cugat', name: 'Sant Cugat', lat: 41.47, lon: 2.08, timezone: TZ },
  { id: 'rubi', name: 'Rubí', lat: 41.49, lon: 2.03, timezone: TZ, gusts: WINDY },
  { id: 'martorell', name: 'Martorell', lat: 41.47, lon: 1.93, timezone: TZ, gusts: WINDY },
  { id: 'sabadell', name: 'Sabadell', lat: 41.55, lon: 2.11, timezone: TZ },
  { id: 'terrassa', name: 'Terrassa', lat: 41.56, lon: 2.01, timezone: TZ, gusts: WINDY },
  { id: 'mollet', name: 'Mollet', lat: 41.54, lon: 2.21, timezone: TZ, gusts: WINDY },
  { id: 'granollers', name: 'Granollers', lat: 41.61, lon: 2.29, timezone: TZ },
  { id: 'mataro', name: 'Mataró', lat: 41.54, lon: 2.44, timezone: TZ },
];

export const DEFAULT_ZONE = ZONES[0];

export function zoneById(id: string | null | undefined): Zone | undefined {
  return ZONES.find((z) => z.id === id);
}

/** Página de la zona: Barcelona en /lluvia (que enseña la zona guardada, si la hay), el resto en /<id> */
export function zonePath(zone: Zone): string {
  return zone === DEFAULT_ZONE ? '/lluvia' : `/${zone.id}`;
}

/** Previsión de la zona en nuestro servidor (nginx con caché). Barcelona, en la de siempre */
export function zoneApiPath(zone: Zone): string {
  return zone === DEFAULT_ZONE ? '/api/lluvia' : `/api/lluvia/${zone.id}`;
}

/** Zonas en orden alfabético, para el selector (Barcelona la primera) */
export function zonesForPicker(): Zone[] {
  const rest = ZONES.filter((z) => z !== DEFAULT_ZONE).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return [DEFAULT_ZONE, ...rest];
}
