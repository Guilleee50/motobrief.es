/**
 * Kilómetros y minutos por carretera de «Cerca de mí» (0.48.0). El navegador elige unas cuantas gasolineras en
 * línea recta (candidatas) y manda la posición y esas gasolineras a CARRETERA_API; el contenedor
 * motobrief-gasolineras (api/carretera.ts) se lo pregunta a motobrief-carretera (OSRM con el mapa de
 * OpenStreetMap). La posición va en el cuerpo y no en la dirección: así no queda en los registros. No se guarda.
 */
import type { Gasolinera, Punto } from './gasolineras.ts';

export const CARRETERA_API = '/api/carretera';
/** Las más baratas (las que salen en la lista) y las más cercanas en línea recta que se miden. En Madrid, con 12 cercanas se escapaba la primera en el 2,7 % de los sitios */
export const BARATAS = 12;
export const CERCANAS = 28;
export const MAX_DESTINOS = BARATAS + CERCANAS;
/** Por muy barata que sea, más lejos no compensa: en el valle de Boí, la barata estaba a 57 min por ahorrar 1,73 € */
export const MAX_MIN = 30;
/** Más lejos de cualquier carretera (metros), no hay camino que valga */
export const LEJOS_M = 2000;

/** Por carretera, en coche o moto y sin tráfico */
export interface Tramo {
  km: number;
  min: number;
}
/** Uno por destino, en su orden; null: no se llega */
export type Tramos = readonly (Tramo | null)[];

/** España con margen: lo demás no está en el mapa */
const enEspana = (x: unknown): x is Punto =>
  Array.isArray(x) && x.length === 2 && x.every((n) => typeof n === 'number' && Number.isFinite(n)) && x[0] > 27 && x[0] < 44.5 && x[1] > -19 && x[1] < 5;

/** Lo que manda el navegador, si vale; si no, null */
export function leerPeticion(raw: unknown): { de: Punto; a: Punto[] } | null {
  const { de, a } = (raw ?? {}) as Record<string, unknown>;
  if (!enEspana(de) || !Array.isArray(a) || !a.length || a.length > MAX_DESTINOS || !a.every(enEspana)) return null;
  return { de, a };
}

/** La consulta a OSRM: del primer punto a los demás */
export function consulta(de: Punto, a: readonly Punto[]): string {
  const puntos = [de, ...a].map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(';');
  return `/table/v1/driving/${puntos}?sources=0&annotations=duration,distance`;
}
/** La respuesta de OSRM; null si la posición está lejos de cualquier carretera. Lanza si no tiene buena pinta */
export function leerTabla(raw: unknown, n: number): Tramos | null {
  const r = raw as { code?: unknown; sources?: { distance?: unknown }[]; distances?: (number | null)[][]; durations?: (number | null)[][] } | null;
  const [m, s] = [r?.distances?.[0], r?.durations?.[0]];
  const alaCarretera = r?.sources?.[0]?.distance;
  if (r?.code !== 'Ok' || !Array.isArray(m) || !Array.isArray(s) || m.length !== n + 1 || s.length !== n + 1 || typeof alaCarretera !== 'number') throw new Error('Respuesta de OSRM con formato inesperado');
  if (alaCarretera > LEJOS_M) return null;
  return m.slice(1).map((x, i) => {
    const t = s[i + 1];
    return typeof x === 'number' && typeof t === 'number' ? { km: Number((x / 1000).toFixed(2)), min: Number((t / 60).toFixed(1)) } : null;
  });
}

// ---- En el navegador ----

/** Las que se miden: las más baratas y las más cercanas en línea recta (`lista` viene por precio) */
export function candidatas(lista: readonly Gasolinera[]): Gasolinera[] {
  return [...new Set([...lista.slice(0, BARATAS), ...[...lista].sort((a, b) => a.km - b.km).slice(0, CERCANAS)])];
}
const clave = (g: Pick<Gasolinera, 'lat' | 'lon'>) => `${g.lat},${g.lon}`;
export type PorCarretera = ReadonlyMap<string, Tramo>;

/** Mide esas gasolineras. Null si no puede (sin conexión, sin calculador, lejos de una carretera): queda la línea recta */
export async function medir([lat, lon]: Punto, gs: readonly Gasolinera[], pedir: typeof fetch = fetch): Promise<PorCarretera | null> {
  if (!gs.length) return null;
  try {
    // Con cuatro decimales (unos 10 m) sobra
    const de = [Number(lat.toFixed(4)), Number(lon.toFixed(4))];
    const res = await pedir(CARRETERA_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ de, a: gs.map((g) => [g.lat, g.lon]) }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const { tramos } = (await res.json()) as { tramos: Tramos | null };
    if (!Array.isArray(tramos) || tramos.length !== gs.length) return null;
    const mapa = new Map(tramos.flatMap((t, i): [string, Tramo][] => (t ? [[clave(gs[i]), t]] : [])));
    return mapa.size ? mapa : null;
  } catch {
    return null;
  }
}
export const tramoDe = (por: PorCarretera | null, g: Gasolinera): Tramo | null => por?.get(clave(g)) ?? null;

/** Con la carretera medida, las que están a MAX_MIN o menos; si no hay ninguna, todas las medidas. Sin medir, tal cual */
export function aMano(lista: readonly Gasolinera[], por: PorCarretera | null): readonly Gasolinera[] {
  const medidas = por ? lista.filter((g) => tramoDe(por, g)) : [];
  if (!medidas.length) return lista;
  const cerca = medidas.filter((g) => tramoDe(por, g)!.min <= MAX_MIN);
  return cerca.length ? cerca : medidas;
}
/** A la que antes se llega: por carretera si se ha medido y, si no, en línea recta */
export function laPrimera(lista: readonly Gasolinera[], por: PorCarretera | null): Gasolinera | null {
  const medidas = por ? lista.filter((g) => tramoDe(por, g)) : [];
  const coste = (g: Gasolinera) => tramoDe(por, g)?.min ?? g.km;
  // Al empatar, la más barata: la lista viene por precio
  return (medidas.length ? medidas : lista).reduce<Gasolinera | null>((m, g) => (m && coste(m) <= coste(g) ? m : g), null);
}
export const minutos = (min: number): string => (min < 60 ? `${Math.max(1, Math.round(min))} min` : `${Math.floor(Math.round(min) / 60)} h ${Math.round(min) % 60} min`);
