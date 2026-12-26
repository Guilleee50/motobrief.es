/**
 * Tráfico en tu trayecto (0.51.0, al final) y estado de la carretera en las rutas de Ruta del finde y Quedadas (0.50.0): cortes, nieve y obras de la DGT y, en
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
import { leerEstado, type EstadoRonda } from './ronda.ts';
import type { ZonaRuta } from './rutas.ts';
import { ZONES, type Zone } from './zones.ts';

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

function leerAviso(raw: unknown): Aviso | null {
  const a = raw as Partial<Aviso> | null;
  if (!a || !NIVELES.includes(a.nivel as Nivel)) return null;
  return { nivel: a.nivel as Nivel, via: texto(a.via, 20), texto: texto(a.texto, 120), lugar: texto(a.lugar, 120), desde: texto(a.desde, 40) || null };
}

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
        (Array.isArray(xs) ? xs : []).flatMap((a) => leerAviso(a) ?? []),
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

// ---- Tráfico en tu trayecto (0.51.0) ----
//
// motobrief-trafico cruza los avisos con las carreteras de todos los pares de ciudades a 100 km o menos (el camino
// de OpenStreetMap, api/carreteras-trayectos.json) y los da por provincias: el navegador pide la de tu trayecto, y el
// servidor sabe la provincia, no el trayecto. Sin camino (una sola ciudad, o se va por mar), lo de CERCA_KM alrededor.

export const CERCA_KM = 5;
/** Quién avisa en una provincia; null: el País Vasco, sin datos (= tools/generar-trayectos.py) */
export const fuenteProv = (prov: string): Fuente | null => (['08', '17', '25', '43'].includes(prov) ? 'sct' : ['01', '20', '48'].includes(prov) ? null : 'dgt');

/** 1: solo en el sentido de `clave` («a_b», de a hacia b); -1: solo al revés; 0: en los dos o no se sabe */
export type Sentido = 1 | -1 | 0;
/** Lo de un par de ciudades, como viaja */
export interface CaminoTrafico {
  /** Por dónde se va, en el sentido de la clave; sin ello, se ha mirado alrededor de las ciudades */
  v?: string[];
  /** Quién avisa por donde pasa */
  f: Fuente[];
  /** Una parte va por el País Vasco */
  sin?: 1;
  /** Se va por mar */
  mar?: 1;
  /** Número del aviso en `avisos` y su sentido; lo peor primero */
  a: [number, Sentido][];
}
export interface TraficoProvincia {
  fuentes: Record<Fuente, number | null>;
  avisos: (Aviso & { fuente: Fuente })[];
  /** «a_b», o «a_a» alrededor de una ciudad */
  caminos: Record<string, CaminoTrafico>;
  /** Solo en Barcelona y en las que tienen algún trayecto que pase (0.55.0, src/lib/ronda.ts) */
  ronda?: EstadoRonda | null;
}

/** Se guarda un solo sentido, en el orden de ZONES y en la provincia de la primera */
export function claveTrayecto(salida: Zone, llegada: Zone): { prov: string; clave: string; alReves: boolean } {
  const alReves = ZONES.indexOf(salida) > ZONES.indexOf(llegada);
  const [a, b] = alReves ? [llegada, salida] : [salida, llegada];
  return { prov: a.prov, clave: `${a.id}_${b.id}`, alReves };
}

export function leerProvincia(raw: unknown): TraficoProvincia {
  const r = raw as TraficoProvincia | null;
  if (!r || typeof r !== 'object' || !r.fuentes || !Array.isArray(r.avisos) || !r.caminos || typeof r.caminos !== 'object') throw new Error('Respuesta de tráfico con formato inesperado');
  const cuando = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const avisos = r.avisos.map((a) => ({ ...(leerAviso(a) ?? { nivel: 'obras' as const, via: '', texto: '', lugar: '', desde: null }), fuente: a?.fuente === 'sct' ? ('sct' as const) : ('dgt' as const) }));
  return { fuentes: { dgt: cuando(r.fuentes.dgt), sct: cuando(r.fuentes.sct) }, avisos, caminos: r.caminos, ronda: leerEstado(r.ronda) };
}

export async function pedirProvincia(prov: string): Promise<TraficoProvincia> {
  const res = await fetch(`/api/trafico/${prov}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Tráfico ha respondido ${res.status}`);
  return leerProvincia(await res.json());
}

export type Viaje = 'ida' | 'vuelta';
export interface AvisoTrayecto extends Aviso {
  /** Solo te pilla en uno; null: en los dos o no se sabe */
  viaje: Viaje | null;
}
export interface TraficoTrayecto {
  avisos: AvisoTrayecto[];
  /** Por dónde se ha mirado, en el sentido de la ida; vacío: alrededor de las ciudades */
  vias: string[];
  /** De quién son los datos y de cuándo son los más viejos */
  fuentes: Fuente[];
  el: number;
  /** Faltan los de ahora de estas: lo que hay no es todo */
  faltan: Fuente[];
  paisVasco: boolean;
  mar: boolean;
}

/** Lo de un trayecto (o de una ciudad: salida = llegada); null si no hay nada de ahora */
export function traficoTrayecto(t: TraficoProvincia | null, salida: Zone, llegada: Zone, ahora: number): TraficoTrayecto | null {
  const { clave, alReves } = claveTrayecto(salida, llegada);
  const c = t?.caminos[clave];
  if (!t || !c || !Array.isArray(c.a)) return null;
  const reciente = (f: Fuente) => t.fuentes[f] !== null && ahora - t.fuentes[f] <= VIEJO_MS;
  const suyas = c.f.filter((f) => f === 'dgt' || f === 'sct');
  const fuentes = suyas.filter(reciente);
  if (suyas.length && !fuentes.length) return null;
  const avisos = c.a.flatMap(([n, sentido]): AvisoTrayecto[] => {
    const a = t.avisos[n];
    if (!a?.texto || !reciente(a.fuente)) return [];
    const { fuente: _, ...resto } = a;
    return [{ ...resto, viaje: sentido === 0 ? null : (sentido === 1) === !alReves ? 'ida' : 'vuelta' }];
  });
  const vias = (c.v ?? []).map((v) => texto(v, 20));
  return {
    avisos,
    vias: alReves ? vias.reverse() : vias,
    fuentes,
    el: Math.min(...fuentes.map((f) => t.fuentes[f]!)),
    faltan: suyas.filter((f) => !reciente(f)),
    paisVasco: c.sin === 1,
    mar: c.mar === 1,
  };
}

const VIAJE: Record<Viaje, string> = { ida: 'A la ida', vuelta: 'A la vuelta' };
export const nombreViaje = (v: Viaje | null): string => (v ? VIAJE[v] : '');

/**
 * Lo que lleva así más de un mes: quien va por ahí ya lo sabe, o el aviso se ha quedado viejo (el 2026-12-26 la DGT daba
 * por cortada en un sentido la A-381, una autovía, desde febrero y sin tocarlo). Se enseña con su fecha, sin gritarlo.
 * Un accidente o una retención, con un día basta: había uno de hacía cuatro semanas.
 */
const DIA_MS = 24 * 60 * 60_000;
export const esAntiguo = (a: Aviso, ahora: number): boolean => a.desde !== null && ahora - Date.parse(a.desde) > (/accidente|retenciones/i.test(a.texto) ? 1 : 30) * DIA_MS;

/** Lo que importa (primero lo reciente) y lo demás, que va plegado: obras y pegas antiguas */
export function reparte(avisos: readonly AvisoTrayecto[], ahora: number): { importantes: AvisoTrayecto[]; resto: AvisoTrayecto[] } {
  const viejo = (a: AvisoTrayecto) => esAntiguo(a, ahora);
  const aparte = (a: AvisoTrayecto) => a.nivel === 'obras' || (a.nivel === 'pega' && viejo(a));
  const si = avisos.filter((a) => !aparte(a));
  return { importantes: [...si.filter((a) => !viejo(a)), ...si.filter(viejo)], resto: avisos.filter(aparte) };
}

const CORTO: [RegExp, string][] = [
  [/nieve en/i, 'Nieve'], [/^Hielo/, 'Hielo'], [/^Quitanieves/, 'Quitanieves'], [/^Accidente/, 'Accidente'], [/^Retenciones/, 'Retenciones'], [/^Niebla/, 'Niebla'], [/^Desprend/, 'Desprendimientos'], [/^Agua/, 'Agua'], [/obras/, 'Obras'],
];
/** Lo primero que hay que saber: el titular de la página y la fila de la portada. Nunca «abierta» ni «sin tráfico» */
export function titularTrafico(t: TraficoTrayecto, ahora: number): { texto: string; detalle: string } {
  if (!t.fuentes.length) return { texto: 'Sin datos aquí', detalle: 'Del País Vasco no tenemos avisos.' };
  const { importantes, resto } = reparte(t.avisos, ahora);
  const peor = importantes[0];
  if (!peor) {
    // Falta una parte: «Sin avisos» se entendería como que se sabe de todo el camino
    const falta = [t.paisVasco && 'del País Vasco', ...t.faltan.map((f) => `de ${NOMBRE_FUENTE[f]}`)].filter(Boolean).join(' ni ');
    if (falta) return { texto: 'Faltan datos', detalle: `Ningún corte, accidente ni nieve en lo que sabemos, pero no tenemos avisos ${falta}.` };
    if (!resto.length) return { texto: 'Sin avisos', detalle: '' };
    return { texto: resto.every((a) => a.nivel === 'obras') ? 'Solo obras' : 'Nada nuevo', detalle: 'Ningún corte, accidente ni nieve en los avisos de ahora.' };
  }
  const antiguo = esAntiguo(peor, ahora);
  const que = peor.nivel === 'corte' && !antiguo ? (/^Cadenas/.test(peor.texto) ? 'Cadenas en' : 'Cortada') : `${(!antiguo && CORTO.find(([re]) => re.test(peor.texto))?.[1]) || 'Ojo'} en`;
  const frase = peor.viaje ? `${nombreViaje(peor.viaje)}, ${peor.texto.charAt(0).toLowerCase()}${peor.texto.slice(1)}` : peor.texto;
  const mas = importantes.length - 1;
  return {
    texto: `${que} la ${peor.via}`,
    detalle: [`${[peor.lugar ? `${frase} (${peor.lugar})` : frase, antiguo && desdeCuando(peor, ahora)].filter(Boolean).join(', ')}.`, mas ? `Y ${mas === 1 ? 'otro aviso' : `otros ${mas} avisos`} por el camino.` : ''].filter(Boolean).join(' '),
  };
}
