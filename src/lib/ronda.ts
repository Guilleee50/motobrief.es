/**
 * La Ronda de Dalt en tu trayecto (0.55.0): cómo está ahora, por tramos y sentidos (Ajuntament de Barcelona), y sus
 * cortes y obras (Trànsit, la B-20). Sin DOM; lo comparten api/trafico.ts, Tu trayecto, Tráfico y la portada.
 *
 * - Viaja entera dentro de /api/trafico/NN (Barcelona y las provincias con algún trayecto que pase), para todos: el servidor no sabe ni que vas por ella ni por qué trozo.
 * - Se marca en Tu trayecto y se guarda en RONDA_KEY con sus dos ciudades: si el trayecto cambia, deja de valer.
 * - El Ajuntament da un estado cada 5-15 min (0 sin dato, 1 muy fluido, 2 fluido, 3 denso, 4 muy denso, 5 congestión,
 *   6 cortado), sin minutos. Medido con noviembre de 2026, en laborables: en hora punta, solo 6 de 812 esperas pasaron
 *   de 15 min (la mayor, 30). Entre Foix y Carretera d'Esplugues da siempre lo mismo en los dos sentidos: no se usa.
 * - Casi a diario hay algún tramo en congestión: se dice dónde y no se pinta como un corte.
 */
import type { Trayecto } from './trayecto.ts';
import { NIVELES, titularTrafico, VIEJO_MS, type Aviso, type Sentido, type TraficoProvincia, type TraficoTrayecto, type Viaje } from './trafico.ts';

export const RONDA_KEY = 'dm-ronda';
/** Valor de RONDA_KEY al quitarla: borrada no se enteraría la cuenta */
export const SIN_RONDA = 'ninguna';
/** Un atasco de hace más no es de ahora */
export const RONDA_VIEJA_MS = 30 * 60_000;

/**
 * Del Llobregat al Besòs. `km`: el de la B-20, por los mojones de OpenStreetMap (los avisos de Trànsit vienen por km).
 * Los `id` están en los datos guardados: no cambiarlos.
 */
export const SALIDAS = [
  { id: 'diagonal', nombre: 'Diagonal', km: 4.5, lat: 41.3817, lon: 2.1016 },
  { id: 'esplugues', nombre: "Ctra. d'Esplugues", km: 5.4, lat: 41.3883, lon: 2.1069 },
  { id: 'foix', nombre: 'Foix', km: 7, lat: 41.4012, lon: 2.1142 },
  { id: 'bellesguard', nombre: 'Bellesguard', km: 8.3, lat: 41.4103, lon: 2.1257 },
  { id: 'comin', nombre: 'Pl. Alfons Comín', km: 9.5, lat: 41.4151, lon: 2.1363 },
  { id: 'jorda', nombre: 'Av. Jordà', km: 10.7, lat: 41.4247, lon: 2.1425 },
  { id: 'estatut', nombre: "Av. de l'Estatut", km: 12.4, lat: 41.4378, lon: 2.1522 },
  { id: 'karl-marx', nombre: 'Pl. Karl Marx', km: 13.3, lat: 41.44, lon: 2.1624 },
  { id: 'via-julia', nombre: 'Via Júlia', km: 14.9, lat: 41.4459, lon: 2.1793 },
  { id: 'trinitat', nombre: 'Nus de la Trinitat', km: 16.5, lat: 41.4498, lon: 2.1965 },
] as const;
export const VIA_RONDA = 'B-20';
/** Tramos del Ajuntament entre una salida y la siguiente, en el orden de SALIDAS; null: no es de fiar */
export const TRAMOS: Record<'besos' | 'llobregat', readonly (number | null)[]> = {
  besos: [517, null, 513, 511, 509, 507, 505, 503, 501],
  llobregat: [518, null, 514, 512, 510, 508, 506, 504, 502],
};

export interface AvisoRonda extends Aviso {
  /** Km de la B-20 */
  de: number;
  a: number;
  /** 1: hacia el Besòs; -1: hacia el Llobregat; 0: los dos o no se sabe */
  sentido: Sentido;
}
/** Como viaja */
export interface EstadoRonda {
  /** De cuándo es el estado de los tramos (ms) */
  el: number | null;
  /** Entre cada salida y la siguiente, de 0 a 6 */
  besos: number[];
  llobregat: number[];
  avisos: AvisoRonda[];
}

// ---- Lo que se marca en Tu trayecto ----

export interface Ronda {
  /** Posición en SALIDAS, a la ida; la vuelta, al revés */
  entra: number;
  sale: number;
}
type Ciudades = Pick<Trayecto, 'salida' | 'llegada'>;
const posicion = (id: unknown) => SALIDAS.findIndex((s) => s.id === id);

/** La marcada para este trayecto; null si no hay o es de otro */
export function leerRonda(raw: string | null, t: Ciudades | null): Ronda | null {
  if (!raw || !t) return null;
  let r: Record<string, unknown> | null;
  try {
    r = JSON.parse(raw);
  } catch {
    return null; // SIN_RONDA o roto
  }
  if (!r || typeof r !== 'object' || r.salida !== t.salida || r.llegada !== t.llegada) return null;
  const [entra, sale] = [posicion(r.entra), posicion(r.sale)];
  return entra < 0 || sale < 0 || entra === sale ? null : { entra, sale };
}
export const textoRonda = (t: Ciudades, entra: string, sale: string): string => JSON.stringify({ salida: t.salida, llegada: t.llegada, entra, sale });

/** ¿El camino más rápido entre dos ciudades toca una ronda? `caminos`: api/carreteras-trayectos.json */
type Caminos = Record<string, { t?: [string, (readonly [number, number])[]][] }>;
/**
 * Trayectos en los que se pregunta por la Ronda: los de Barcelona y los que, según el mapa, van por una de las dos rondas
 * (también la Litoral: quien va de Badalona a Sant Boi puede ir por cualquiera).
 */
export function paresRonda(caminos: Caminos): string[] {
  const cerca = ([lat, lon]: readonly [number, number]) => lat > 41.34 && lat < 41.46 && lon > 2.1 && lon < 2.21;
  const pares = Object.entries(caminos).filter(([k, c]) => k.split('_').includes('barcelona') || c.t?.some(([via, ps]) => (via === 'B-20' || via === 'B-10') && ps.some(cerca)));
  return ['barcelona_barcelona', ...pares.map(([k]) => k)];
}

// ---- Leer la respuesta ----

export function leerEstado(raw: unknown): EstadoRonda | null {
  const r = raw as Partial<EstadoRonda> | null | undefined;
  if (!r || typeof r !== 'object') return null;
  const estados = (x: unknown) => TRAMOS.besos.map((_, i) => (Array.isArray(x) && Number.isInteger(x[i]) && x[i] >= 0 && x[i] <= 6 ? (x[i] as number) : 0));
  const texto = (x: unknown) => (typeof x === 'string' ? x.slice(0, 120) : '');
  return {
    el: typeof r.el === 'number' && Number.isFinite(r.el) ? r.el : null,
    besos: estados(r.besos),
    llobregat: estados(r.llobregat),
    avisos: (Array.isArray(r.avisos) ? r.avisos : []).flatMap((a): AvisoRonda[] =>
      a && NIVELES.includes(a.nivel) && Number.isFinite(a.de) && Number.isFinite(a.a) && [1, -1, 0].includes(a.sentido)
        ? [{ nivel: a.nivel, via: VIA_RONDA, texto: texto(a.texto), lugar: texto(a.lugar), desde: texto(a.desde) || null, de: a.de, a: a.a, sentido: a.sentido }]
        : [],
    ),
  };
}

// ---- Tu trozo ----

/** Lo peor de un viaje: 6 cortada, 5 atasco, 4 muy densa, 3 densa, 1 fluida, 0 no se sabe */
export type Peor = 0 | 1 | 3 | 4 | 5 | 6;
export interface ViajeRonda {
  viaje: Viaje;
  /** «De Diagonal a Pl. Karl Marx» */
  camino: string;
  peor: Peor;
  /** «Atasco de Pl. Karl Marx a Av. Jordà» */
  estado: string;
  /** Lo demás del trozo: «Tráfico denso de… Sin dato de…» */
  detalle: string;
  /** Cortes y obras de tu trozo y tu sentido, lo peor primero */
  avisos: Aviso[];
}

const NOMBRE: Record<number, string> = { 6: 'Cortada', 5: 'Atasco', 4: 'Tráfico muy denso', 3: 'Tráfico denso', 0: 'Sin dato' };
const unir = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
/** De 22 a 6, lo que Trànsit llama horario nocturno: ¿lo pisa el viaje? */
const deNoche = (sale: string, tarda: number) => [0, tarda].some((m) => (minutos(sale) + m) % 1440 >= 22 * 60 || (minutos(sale) + m) % 1440 < 6 * 60);
/** Cortada solo de noche (api/trafico.ts, leerSct) */
export const CORTE_NOCHE = 'Cortada por las noches por obras';

/** De km a salidas, que es lo que se conoce: «Entre Pl. Alfons Comín y Av. Jordà» */
function entre(de: number, a: number): string {
  const x = SALIDAS.findLast((s, i) => s.km <= de && i < SALIDAS.length - 1) ?? SALIDAS[0];
  const y = SALIDAS.find((s) => s.km >= a && s.km > x.km) ?? SALIDAS[SALIDAS.length - 1];
  return `Entre ${x.nombre} y ${y.nombre}`;
}

export function viajeRonda(e: EstadoRonda, r: Ronda, viaje: Viaje, t: Pick<Trayecto, 'ida' | 'vuelta' | 'minutos'>, ahora: number, sctReciente: boolean): ViajeRonda {
  const [de, a] = viaje === 'ida' ? [r.entra, r.sale] : [r.sale, r.entra];
  const paso = a > de ? 1 : -1;
  const reciente = e.el !== null && ahora - e.el <= RONDA_VIEJA_MS;
  const sentido = paso === 1 ? e.besos : e.llobregat;
  /** Tramos seguidos con el mismo estado, en el orden en que se pasa por ellos */
  const grupos: { estado: number; de: number; a: number }[] = [];
  for (let i = de; i !== a; i += paso) {
    const bruto = reciente ? sentido[paso === 1 ? i : i - 1] : 0;
    const estado = bruto === 1 ? 2 : bruto;
    const ultimo = grupos.at(-1);
    if (ultimo?.estado === estado) ultimo.a = i + paso;
    else grupos.push({ estado, de: i, a: i + paso });
  }
  const donde = (n: number) => {
    const suyos = grupos.filter((g) => g.estado === n);
    return suyos.length && grupos.length === 1 ? 'en todo tu trozo' : unir(suyos.map((g) => `de ${SALIDAS[g.de].nombre} a ${SALIDAS[g.a].nombre}`));
  };
  const estados = [6, 5, 4, 3].filter((n) => grupos.some((g) => g.estado === n));
  const sabemos = grupos.some((g) => g.estado > 0);
  const [primero, ...otros] = estados;
  const [desdeKm, hastaKm] = [Math.min(SALIDAS[de].km, SALIDAS[a].km), Math.max(SALIDAS[de].km, SALIDAS[a].km)];
  const avisos = sctReciente
    ? e.avisos
        .filter((x) => x.a >= desdeKm && x.de <= hastaKm && (x.sentido === 0 || x.sentido === paso))
        .map(({ de: x0, a: x1, sentido: _, ...x }): Aviso => ({ ...x, lugar: entre(x0, x1), nivel: x.texto === CORTE_NOCHE && deNoche(t[viaje], t.minutos) ? 'ojo' : x.nivel }))
        .sort((x, y) => NIVELES.indexOf(x.nivel) - NIVELES.indexOf(y.nivel))
    : [];
  return {
    viaje,
    camino: `De ${SALIDAS[de].nombre} a ${SALIDAS[a].nombre}`,
    peor: (primero ?? (sabemos ? 1 : 0)) as Peor,
    estado: primero ? `${NOMBRE[primero]} ${donde(primero)}` : sabemos ? 'Tráfico fluido' : 'Ahora no sabemos cómo está',
    detalle: [...otros, ...(sabemos && grupos.some((g) => g.estado === 0) ? [0] : [])].map((n) => `${NOMBRE[n]} ${donde(n)}.`).join(' '),
    avisos,
  };
}

export interface TraficoRonda {
  /** El que toca ahora primero */
  viajes: [ViajeRonda, ViajeRonda];
  /** De cuándo es el estado; null: no hay de ahora */
  el: number | null;
  /** Faltan los cortes y obras de Trànsit */
  sinAvisos: boolean;
}

/** El viaje que acaba antes a partir de `hora` («HH:MM»): el que estás haciendo o el siguiente */
export function viajeQueToca(t: Pick<Trayecto, 'ida' | 'vuelta' | 'minutos'>, hora: string): Viaje {
  const falta = (v: Viaje) => (minutos(t[v]) + t.minutos - minutos(hora) + 2880) % 1440;
  return falta('ida') <= falta('vuelta') ? 'ida' : 'vuelta';
}

/** `hora`: la de Barcelona. null: no hay nada de ahora (o la respuesta es de una versión anterior) */
export function traficoRonda(p: TraficoProvincia | null, r: Ronda | null, t: Trayecto | null, ahora: number, hora: string): TraficoRonda | null {
  if (!p?.ronda || !r || !t) return null;
  const e = p.ronda;
  const sct = p.fuentes.sct !== null && ahora - p.fuentes.sct <= VIEJO_MS;
  const el = e.el !== null && ahora - e.el <= RONDA_VIEJA_MS ? e.el : null;
  if (el === null && !sct) return null;
  const primero = viajeQueToca(t, hora);
  const de = (v: Viaje) => viajeRonda(e, r, v, t, ahora, sct);
  return { viajes: [de(primero), de(primero === 'ida' ? 'vuelta' : 'ida')], el, sinAvisos: !sct };
}

/**
 * Los avisos de la B-20 en la Ronda se dan con ella, en tu trozo y tu sentido: fuera de la lista general. Si la Ronda no
 * ha llegado, se quedan en ella
 */
export function sinRonda<T extends TraficoTrayecto | null>(t: T, r: TraficoRonda | null): T {
  if (!t || !r || r.sinAvisos) return t;
  const fin = SALIDAS.at(-1)!.km;
  const deRonda = (a: Aviso) => {
    const kms = /km (\d+)(?: a (\d+))?$/.exec(a.lugar);
    return a.via === VIA_RONDA && !!kms && Number(kms[1]) >= Math.floor(SALIDAS[0].km) && Number(kms[2] ?? kms[1]) <= fin;
  };
  return { ...t, avisos: t.avisos.filter((a) => !deRonda(a)) };
}

const AVISO_CORTO: [RegExp, string][] = [[/^Accidente/, 'Accidente'], [/^Retenciones/, 'Retenciones'], [/^Niebla/, 'Niebla'], [/^Agua/, 'Agua'], [/nieve/i, 'Nieve'], [/^Hielo/, 'Hielo']];
const VIAJE: Record<Viaje, string> = { ida: 'A la ida', vuelta: 'A la vuelta' };
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * El titular de Tráfico y de la portada con la Ronda marcada: el del viaje que toca. Un corte o nieve en el resto del
 * camino va antes que un atasco. Sin nada que decir de la Ronda, el de siempre.
 */
export function titularConRonda(t: TraficoTrayecto | null, r: TraficoRonda | null, ahora: number): { texto: string; detalle: string; viaje: Viaje | null } | null {
  const general = t && { ...titularTrafico(t, ahora), viaje: null };
  if (!r) return general;
  const v = r.viajes[0];
  const con = (texto: string, detalle: string) => ({ texto, detalle: `${VIAJE[v.viaje]}, ${minuscula(detalle)}.`, viaje: v.viaje });
  const peor = v.avisos[0];
  if (peor?.nivel === 'corte') return con('Cortada la Ronda', peor.texto);
  if (v.peor === 6) return con('Cortada la Ronda', v.estado);
  if (general && /^(Cortada|Cadenas|Nieve|Hielo|Quitanieves)/.test(general.texto)) return general;
  if (peor && peor.nivel !== 'obras') return con(`${AVISO_CORTO.find(([re]) => re.test(peor.texto))?.[1] ?? 'Ojo'} en la Ronda`, peor.texto);
  if (v.peor === 5) return con('Atasco en la Ronda', v.estado);
  if (general && !/^(Sin avisos|Solo obras|Nada nuevo|Faltan datos)$/.test(general.texto)) return general;
  if (v.peor === 4) return con('Ronda muy densa', v.estado);
  if (v.peor === 3) return con('Ronda densa', v.estado);
  // «Fluida» solo si se sabe de todo lo demás: con datos que faltan, se dice lo que falta
  if (v.peor === 1 && general?.texto !== 'Faltan datos' && !r.sinAvisos) return con('Ronda fluida', [v.estado, v.detalle.replace(/\.$/, '')].filter(Boolean).join('. '));
  if (general?.texto === 'Sin avisos' && peor) return con('Obras en la Ronda', peor.texto);
  return general;
}
