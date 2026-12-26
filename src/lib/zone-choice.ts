import { leerTrayecto } from './trayecto.ts';
import { DEFAULT_ZONE, enArea, zoneById, type Zone } from './zones.ts';

/** Zona guardada en este navegador (localStorage), la «tuya» */
export const ZONE_KEY = 'motobrief-zona';
/**
 * Dónde está la zona guardada, para que public/portada.js ponga su hora, su sol y su paisaje antes de pintar
 * sin cargar la lista de ciudades. Sale de ZONE_KEY: no viaja con la cuenta (se rehace al abrir la portada).
 */
export const SOL_KEY = 'dm-zona-sol';

/** «id|lat|lon|zona horaria|paisaje», en SOL_KEY y en data-zona de <html> en la página de cada ciudad */
export const solDe = (z: Zone): string => [z.id, z.lat, z.lon, z.timezone, paisajeDe(z)].join('|');
/** Collserola en Barcelona y alrededores; en las demás, el de ciudad (paisaje.css) */
export const paisajeDe = (z: Zone): 'barcelona' | 'ciudad' => (enArea(z.id) ? 'barcelona' : 'ciudad');

/** Hacerla la de este navegador */
export function guardarZona(set: (key: string, value: string) => void, z: Zone): void {
  set(ZONE_KEY, z.id);
  set(SOL_KEY, solDe(z));
}

/**
 * La zona de este navegador: la elegida o, si no ha elegido ninguna, la salida de su trayecto. La
 * usan la portada y /lluvia, para que las dos hablen del mismo sitio. null: ni una ni otra.
 */
export function zonaPropia(get: (key: string) => string | null): Zone | null {
  const elegida = zoneById(get(ZONE_KEY)) ?? null;
  const salida = zoneById(leerTrayecto(get).trayecto?.salida) ?? null;
  // Manda lo último que se eligió (MANDA_KEY, manda.ts); sin saberlo, el trayecto
  return get('dm-manda') === 'ciudad' ? (elegida ?? salida) : (salida ?? elegida);
}

/**
 * Qué zona enseñar y si guardarla como la de este navegador.
 * - /lluvia (`home`): la guardada (zonaPropia), o Barcelona. Así la app instalada (que abre la portada) va a tu zona.
 * - Página de una zona: esa zona. Se guarda solo si no había ninguna: quien llega por primera
 *   vez a /sabadell (desde un buscador) e instala la app, la tiene en Sabadell; un enlace de
 *   otra zona que te pasen no cambia la tuya. Para cambiarla, el selector (que siempre guarda).
 */
export function chooseZone(pageZoneId: string, home: boolean, savedId: string | null): { zone: Zone; save: boolean } {
  const saved = zoneById(savedId);
  if (home) return { zone: saved ?? DEFAULT_ZONE, save: false };
  const zone = zoneById(pageZoneId) ?? DEFAULT_ZONE;
  return { zone, save: !saved };
}
