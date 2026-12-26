/**
 * De qué sitio habla la web (0.53.0): manda lo último que se elige, tu ciudad o tu trayecto, y vale en todas las
 * páginas. Se guarda en este navegador (MANDA_KEY) y, con cuenta, en ella (MOVE_KEYS). Sin nada guardado, como antes:
 * el trayecto, si lo hay.
 *
 * - Elegir ciudad (el botón de arriba a la derecha o la portada) la pone también en las herramientas que recuerdan su
 *   propio sitio: Gasolineras, la franja de Ida y vuelta y la ruta de Ruta del finde. El trayecto no se toca, ni los
 *   avisos, que lo leen por su lado.
 * - Elegir el trayecto (o guardarlo) hace de su salida tu ciudad: así Lluvia y la portada también hablan de él.
 */
import { parseSpan } from './commute.ts';
import { GASOLINA_KEY, leerAjustes } from './gasolineras.ts';
import type { Trayecto } from './trayecto.ts';
import { guardarZona } from './zone-choice.ts';
import { zoneById, type Zone } from './zones.ts';

export const MANDA_KEY = 'dm-manda';
export const FRANJA_KEY = 'mb-franja';
type Get = (clave: string) => string | null;
type Set = (clave: string, valor: string) => void;

export const mandaCiudad = (get: Get): boolean => get(MANDA_KEY) === 'ciudad';

function json(s: string | null): unknown {
  try {
    return JSON.parse(s ?? 'null');
  } catch {
    return null;
  }
}

function poner(get: Get, set: Set, z: Zone, gasolina: string): void {
  guardarZona(set, z);
  set(GASOLINA_KEY, JSON.stringify({ tipo: leerAjustes(get(GASOLINA_KEY), () => true).tipo, donde: gasolina }));
  const franja = parseSpan(json(get(FRANJA_KEY)));
  if (franja) set(FRANJA_KEY, JSON.stringify({ ...franja, zone: z.id }));
  // No es ninguna ruta: sale la más cercana. Vacío no valdría, no viaja con la cuenta
  if (get('dm-ruta')) set('dm-ruta', 'cerca');
}

export function elegirCiudad(get: Get, set: Set, z: Zone): void {
  poner(get, set, z, `zona:${z.id}`);
  set(MANDA_KEY, 'ciudad');
}

export function elegirTrayecto(get: Get, set: Set, t: Trayecto): void {
  poner(get, set, zoneById(t.salida)!, 'trayecto');
  set(MANDA_KEY, 'trayecto');
}
