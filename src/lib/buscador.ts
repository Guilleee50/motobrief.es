/**
 * Buscar una ciudad (0.43.0): por nombre, por otro nombre («Donostia») o por provincia, sin mirar
 * mayúsculas ni tildes, y la más cercana a un punto. Sin DOM: lo pinta src/scripts/buscador.ts.
 */
import { DEFAULT_ZONE, ZONES, type Zone } from './zones.ts';

export const MAX_RESULTADOS = 8;
/** A más km de la ciudad más cercana no se elige sola: se propone (el extranjero, o la ubicación falla) */
export const LEJOS_KM = 60;

/** «L'Hospitalet» → «l hospitalet» */
export const normalizar = (t: string): string =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const INDICE = ZONES.map((zone) => ({
  zone,
  nombres: [zone.name, ...(zone.alias?.split(', ') ?? [])].map(normalizar),
  provincia: normalizar(zone.provincia),
}));

/** 0: el nombre empieza así; 1: alguna de sus palabras; 2: la provincia; null: no sale */
function puesto(e: (typeof INDICE)[number], q: string): number | null {
  if (e.nombres.some((n) => n.startsWith(q))) return 0;
  if (e.nombres.some((n) => ` ${n}`.includes(` ${q}`))) return 1;
  // «alcala madrid»: el nombre y la provincia
  if (`${e.provincia}`.startsWith(q)) return 2;
  return q.includes(' ') && q.split(' ').every((p) => ` ${e.nombres.join(' ')} ${e.provincia}`.includes(` ${p}`)) ? 2 : null;
}

/** Las que casan con lo escrito, primero las que empiezan así y, dentro de cada grupo, las más grandes */
export function buscarZonas(texto: string, max = MAX_RESULTADOS): Zone[] {
  const q = normalizar(texto);
  if (!q) return [];
  return INDICE.map((e) => ({ zone: e.zone, p: puesto(e, q) }))
    .filter((r): r is { zone: Zone; p: number } => r.p !== null)
    .sort((a, b) => a.p - b.p || b.zone.hab - a.zone.hab)
    .slice(0, max)
    .map((r) => r.zone);
}

type Lugar = Pick<Zone, 'lat' | 'lon'>;
/** Km en línea recta */
export function kmEntre(a: Lugar, b: Lugar): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Las `n` más cercanas a una, sin ella */
export function cercanas(zone: Zone, n = MAX_RESULTADOS): Zone[] {
  return ZONES.filter((z) => z.id !== zone.id)
    .map((z) => ({ z, km: kmEntre(zone, z) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n)
    .map((x) => x.z);
}

export function masCercana(lugar: Lugar): { zone: Zone; km: number } {
  return ZONES.reduce((mejor, zone) => {
    const km = kmEntre(lugar, zone);
    return km < mejor.km ? { zone, km } : mejor;
  }, { zone: DEFAULT_ZONE, km: Infinity });
}

/** Con el buscador vacío: las de alrededor de la tuya o, si no has elegido, las más grandes */
export function sugerencias(actual: Zone | null, n = MAX_RESULTADOS): Zone[] {
  return actual ? cercanas(actual, n) : [...ZONES].sort((a, b) => b.hab - a.hab).slice(0, n);
}

/** La provincia, si dice algo más que el nombre */
export const detalle = (z: Zone): string => (z.provincia === z.name ? '' : z.provincia);
