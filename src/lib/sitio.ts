/**
 * Nombre y dominio de la web, y la mudanza de motobrief.es a diademoto.com (0.20.0).
 *
 * Mientras dura la mudanza, motobrief.es sigue sirviendo la misma web con un aviso
 * (Mudanza.astro). Las cookies y localStorage son de cada dominio, así que el aviso lleva a
 * https://diademoto.com/mudanza con los ajustes del navegador (y, si es probador, un código de
 * un solo uso para llevarse la sesión) en el fragmento (#...): el fragmento no llega al servidor
 * ni a los logs. La página /mudanza los guarda y deja el fragmento en blanco.
 */

export const SITE_NAME = 'diademoto';
export const DOMAIN = 'diademoto.com';
/** Correo público: dudas, fallos y datos personales */
export const CONTACTO = `contacto@${DOMAIN}`;
export const OLD_DOMAIN = 'motobrief.es';

/** Lo que se guarda en localStorage y merece llevarse (zona, horas de ida y vuelta, resumen, Tu trayecto y la Ronda, Qué me pongo, Ruta del finde, Gasolineras, Mantenimiento) */
export const MOVE_KEYS = [
  'motobrief-zona',
  'mb-ida-vuelta',
  'mb-franja',
  'mb-ida-vuelta-modo',
  'mb-avisos-dias',
  'mb-resumen',
  'dm-trayecto',
  'dm-ronda',
  'dm-manda',
  'dm-ropa',
  'dm-ruta',
  'dm-gasolina',
  'dm-moto',
  'dm-quedadas',
] as const;
const MAX_VALUE = 500;
/** Mantenimiento: hasta 4 motos con su historial */
export const MAX_MOTO = 24_000;
/** Quedadas: hasta 20, con su clave (src/lib/quedadas.ts, MAX_GUARDADO) */
export const MAX_QUEDADAS = 8000;
export const maximo = (clave: string) => (clave === 'dm-moto' ? MAX_MOTO : clave === 'dm-quedadas' ? MAX_QUEDADAS : MAX_VALUE);
const CODE_RE = /^[A-Za-z0-9_-]{22}$/;

export function isOldDomain(hostname: string): boolean {
  return hostname === OLD_DOMAIN || hostname.endsWith(`.${OLD_DOMAIN}`);
}

/** Los ajustes de este navegador que se llevan (solo MOVE_KEYS, y no los vacíos) */
export function moveData(get: (key: string) => string | null): Record<string, string> {
  const data: Record<string, string> = {};
  for (const key of MOVE_KEYS) {
    const value = get(key);
    if (value && value.length <= maximo(key)) data[key] = value;
  }
  return data;
}

/** https://diademoto.com/mudanza#ruta=...&datos=...[&codigo=...] */
export function moveUrl(path: string, data: Record<string, string>, codigo?: string): string {
  const params = new URLSearchParams({ ruta: path });
  if (Object.keys(data).length) params.set('datos', JSON.stringify(data));
  if (codigo) params.set('codigo', codigo);
  return `https://${DOMAIN}/mudanza#${params}`;
}

/** Lee el fragmento de /mudanza sin fiarse de nada: ruta de esta web, claves conocidas, código válido */
export function readMoveData(hash: string): { ruta: string; datos: Record<string, string>; codigo: string | null } {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const rawPath = params.get('ruta') ?? '/';
  const ruta = /^\/(?!\/)[\w\-/]*$/.test(rawPath) ? rawPath : '/';
  const datos: Record<string, string> = {};
  try {
    const parsed = JSON.parse(params.get('datos') ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const key of MOVE_KEYS) {
        const value = parsed[key];
        if (typeof value === 'string' && value.length <= maximo(key)) datos[key] = value;
      }
    }
  } catch {
    // datos rotos: se ignoran
  }
  const codigo = params.get('codigo');
  return { ruta, datos, codigo: codigo && CODE_RE.test(codigo) ? codigo : null };
}
