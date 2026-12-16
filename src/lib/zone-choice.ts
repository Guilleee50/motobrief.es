import { leerTrayecto } from './trayecto.ts';
import { DEFAULT_ZONE, zoneById, type Zone } from './zones.ts';

/** Zona guardada en este navegador (localStorage), la «tuya» */
export const ZONE_KEY = 'motobrief-zona';

/**
 * La zona de este navegador: la elegida o, si no ha elegido ninguna, la salida de su trayecto. La
 * usan la portada y /lluvia, para que las dos hablen del mismo sitio. null: ni una ni otra.
 */
export function zonaPropia(get: (key: string) => string | null): Zone | null {
  return zoneById(get(ZONE_KEY)) ?? zoneById(leerTrayecto(get).trayecto?.salida) ?? null;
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
