/**
 * Estado de la carretera en las rutas de Ruta del finde y Quedadas (0.50.0): cortes, nieve y obras de la DGT y, en
 * Cataluña, del Servei Català de Trànsit. Los descarga y resume motobrief-trafico (api/trafico.ts); aquí, lo que
 * comparten con él las páginas. Sin DOM.
 *
 * - Que no haya avisos no quiere decir que la carretera esté abierta: nunca se dice eso.
 * - Un corte en la propia ruta cambia la respuesta de HOY a «Mejor no»; con nieve o un corte dudoso (`ojo`), como mucho
 *   «Con pegas». Los demás días solo se avisa: puede abrirse antes.
 * - Corte dudoso: obras que la DGT da como «calzada cortada» en los dos sentidos. Hay unas 25 a la vez, alguna en autovías y
 *   durante meses (2026-12-25): muchas son cortes a ratos, y los datos no lo dicen.
 * - Datos de hace más de VIEJO_MS no se enseñan como si fueran de ahora.
 */
import { savedAt } from './api.ts';
import type { ZonaRuta } from './rutas.ts';

export const TRAFICO_API = '/api/trafico/rutas';
/** Se descarga cada 5 min: con más de esto, algo falla */
export const VIEJO_MS = 45 * 60_000;

/** De peor a mejor. `corte`: no se pasa (o piden cadenas); `ojo`: nieve, hielo o corte dudoso; `obras`: molesta, pero se pasa */
export const NIVELES = ['corte', 'ojo', 'pega', 'obras'] as const;
export type Nivel = (typeof NIVELES)[number];

export interface Aviso {
  nivel: Nivel;
  /** «A-136» */
  via: string;
  /** «Cortada por nieve» */
  texto: string;
  /** «Sallent de Gállego, km 0 a 5» */
  lugar: string;
  /** Desde cuándo está (ISO) */
  desde: string | null;
}
export type Fuente = 'dgt' | 'sct';
export interface Trafico {
  /** De cuándo son los datos de cada una (ms); null: aún no ha llegado ninguno */
  fuentes: Record<Fuente, number | null>;
  /** Por ruta (id); lo peor primero */
  rutas: Record<string, Aviso[]>;
}

export const fuenteDe = (zona: ZonaRuta): Fuente => (zona === 'cataluna' ? 'sct' : 'dgt');
export const NOMBRE_FUENTE: Record<Fuente, string> = { dgt: 'la DGT', sct: 'Trànsit' };

const texto = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');

/** La respuesta de TRAFICO_API, sin fiarse de su forma */
export function leerTrafico(raw: unknown): Trafico {
  const r = raw as Partial<Trafico> | null;
  if (!r || typeof r !== 'object' || !r.fuentes || !r.rutas || typeof r.rutas !== 'object') throw new Error('Respuesta de tráfico con formato inesperado');
  const cuando = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return {
    fuentes: { dgt: cuando(r.fuentes.dgt), sct: cuando(r.fuentes.sct) },
    rutas: Object.fromEntries(
      Object.entries(r.rutas).map(([id, xs]) => [
        id,
        (Array.isArray(xs) ? xs : []).flatMap((a: Partial<Aviso>) =>
          a && NIVELES.includes(a.nivel as Nivel)
            ? [{ nivel: a.nivel as Nivel, via: texto(a.via, 20), texto: texto(a.texto, 120), lugar: texto(a.lugar, 120), desde: texto(a.desde, 40) || null }]
            : [],
        ),
      ]),
    ),
  };
}

export async function pedirTrafico(): Promise<Trafico> {
  const res = await fetch(TRAFICO_API, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Tráfico ha respondido ${res.status}`);
  const t = leerTrafico(await res.json());
  // La copia guardada sin conexión: su hora es la de los datos, que ya va dentro
  if (savedAt(res.headers) !== null) console.info('Estado de la carretera guardado');
  return t;
}

/** Los avisos de una ruta, o null si no hay datos de ahora */
export function avisosDe(t: Trafico | null, ruta: { id: string; zona: ZonaRuta }, ahora: number): Aviso[] | null {
  const el = t?.fuentes[fuenteDe(ruta.zona)];
  if (!t || !el || ahora - el > VIEJO_MS) return null;
  return t.rutas[ruta.id] ?? [];
}

export const hayCorte = (avisos: readonly Aviso[] | null | undefined): Aviso | undefined => avisos?.find((a) => a.nivel === 'corte');
export const hayOjo = (avisos: readonly Aviso[] | null | undefined): Aviso | undefined => avisos?.find((a) => a.nivel === 'ojo');

/** «A-136 cortada por nieve.» */
export const fraseAviso = (a: Aviso): string => `${a.via ? `${a.via}: ` : ''}${a.via ? a.texto.charAt(0).toLowerCase() + a.texto.slice(1) : a.texto}.`;

/** «desde hoy», «desde el 20 de diciembre», «desde junio de 2025» */
export function desdeCuando(a: Aviso, ahora: number): string {
  const t = a.desde ? Date.parse(a.desde) : NaN;
  if (Number.isNaN(t) || t > ahora) return '';
  const f = (o: Intl.DateTimeFormatOptions) => (x: number) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...o }).format(x);
  const dia = f({ day: 'numeric', month: 'long', year: 'numeric' });
  if (dia(t) === dia(ahora)) return 'desde hoy';
  if (dia(t) === dia(ahora - 86_400_000)) return 'desde ayer';
  return ahora - t > 300 * 86_400_000 ? `desde ${f({ month: 'long', year: 'numeric' })(t)}` : `desde el ${f({ day: 'numeric', month: 'long' })(t)}`;
}
