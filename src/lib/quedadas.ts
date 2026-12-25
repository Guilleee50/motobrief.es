/**
 * Quedadas (0.40.0): una de las rutas de Ruta del finde, un día y las horas de salida y de vuelta,
 * en un enlace corto (/q/<código>) que se comparte. Cada uno ve la previsión de esa ruta a esas
 * horas y, si quiere, la de su camino hasta allí. Quien la crea la puede cambiar o cancelar.
 *
 * - Se guarda en la API (api/quedadas.ts): ruta, día, horas, el cambio anterior y si está cancelada.
 *   Nada de nombres ni texto libre, a propósito: así nadie puede usar un enlace de diademoto.com
 *   para enseñar lo que quiera.
 * - Para cambiarla hace falta su clave, que solo tiene el navegador que la creó (y la cuenta, si la
 *   hay: va en QUEDADAS_KEY, que se sincroniza). En la base de datos, solo su SHA-256.
 * - Se borra al día siguiente de la quedada.
 *
 * Sin DOM ni base de datos: lo usan la API y las páginas.
 */
import { coldTripText, tripHours, tripStatus, tripText, windText } from './commute.ts';
import { conCarretera, horaEn, notaHora, motivo, rutaPorId, type Horas, type Nota } from './rutas.ts';
import { sol } from './sol.ts';
import { hourOf } from './time.ts';
import type { HourStatus } from './rules.ts';
import { fraseAviso, type Aviso } from './trafico.ts';

export const QUEDADAS_API = '/api/quedadas';
/** Tus quedadas (las que creas y las que abres), en el navegador y en la cuenta */
export const QUEDADAS_KEY = 'dm-quedadas';
export const TZ = 'Europe/Madrid';
/** Sin los que se confunden (0/O, 1/I/L, U): se puede dictar por teléfono */
export const ALFABETO = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
/** 10 de 30: unos 6·10^14 códigos, imposible dar con uno a ciegas */
export const LARGO_CODIGO = 10;
export const CODIGO_RE = new RegExp(`^[${ALFABETO}]{${LARGO_CODIGO}}$`);
/** La clave para cambiarla: 32 bytes al azar en base64url */
export const CLAVE_RE = /^[A-Za-z0-9_-]{43}$/;
/** Hasta cuántos días antes se puede crear */
export const MAX_DIAS_ANTES = 60;
/** Lo mínimo que dura (minutos) */
export const MINIMO_MIN = 30;
/** Cuántas se guardan en «Tus quedadas» */
export const MAX_MIAS = 20;
/** Lo que ocupan en el navegador como mucho: lo comprueba también la cuenta (src/lib/sitio.ts) */
export const MAX_GUARDADO = 8000;
/** Días de previsión de Ruta del finde (hoy y 4 más) y de las zonas (hoy, mañana y pasado) */
/** «Avísame» (0.42.0): el aviso de la víspera, a esta hora (api/quedada-avisos.ts) */
export const HORA_VISPERA = '20:00';
const DIAS_RUTA = 5;
const DIAS_ZONA = 3;
/** Desde estos días vista, «orientativo» (como Ruta del finde) */
const LEJANO_DESDE = 3;

export interface Datos {
  ruta: string;
  /** "2026-12-27" */
  dia: string;
  /** "09:30" */
  salida: string;
  vuelta: string;
}

export interface Quedada extends Datos {
  codigo: string;
  cancelada: boolean;
  /** Cómo era antes del último cambio (null si no ha cambiado) */
  antes: Datos | null;
  /** Cuándo cambió por última vez (ISO) */
  cambiada: string | null;
}

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** Una fecha que existe (no el 31 de febrero) */
function diaValido(dia: unknown): dia is string {
  if (typeof dia !== 'string' || !DIA_RE.test(dia)) return false;
  const d = new Date(`${dia}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dia;
}

/** `dia` + n días (n puede ser negativo) */
export function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Días que faltan de `desde` a `hasta` (negativo si ya pasó) */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);
}

/**
 * Lo que manda quien la crea o la cambia, sin fiarse de nada: una de las rutas, un día de hoy a
 * MAX_DIAS_ANTES y la vuelta después de la salida (el mismo día). `hoy`, en Madrid. Si no vale, null
 */
export function leerDatos(raw: unknown, hoy: string): Datos | null {
  const r = raw as Partial<Record<keyof Datos, unknown>> | null;
  if (!r || typeof r !== 'object') return null;
  const { ruta, dia, salida, vuelta } = r;
  if (typeof ruta !== 'string' || !rutaPorId(ruta)) return null;
  if (!diaValido(dia)) return null;
  const faltan = diasEntre(hoy, dia);
  if (faltan < 0 || faltan > MAX_DIAS_ANTES) return null;
  if (typeof salida !== 'string' || typeof vuelta !== 'string' || !HORA_RE.test(salida) || !HORA_RE.test(vuelta)) return null;
  if (minutos(vuelta) - minutos(salida) < MINIMO_MIN) return null;
  return { ruta, dia, salida, vuelta };
}

/** La respuesta de la API (o lo guardado en el navegador): misma forma o null */
export function leerQuedada(raw: unknown): Quedada | null {
  const r = raw as Partial<Record<keyof Quedada, unknown>> | null;
  if (!r || typeof r !== 'object' || typeof r.codigo !== 'string' || !CODIGO_RE.test(r.codigo)) return null;
  const datos = leerGuardados(r);
  if (!datos) return null;
  const antes = r.antes == null ? null : leerGuardados(r.antes);
  if (r.antes != null && !antes) return null;
  return {
    codigo: r.codigo,
    ...datos,
    cancelada: r.cancelada === true,
    antes,
    cambiada: typeof r.cambiada === 'string' ? r.cambiada : null,
  };
}

/** Como leerDatos, sin mirar si el día ya ha pasado: lo guardado puede ser de antes */
function leerGuardados(raw: unknown): Datos | null {
  const r = raw as Partial<Record<keyof Datos, unknown>> | null;
  if (!r || typeof r !== 'object') return null;
  if (!diaValido(r.dia)) return null;
  return leerDatos(r, r.dia);
}

// ── Textos ──

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const formato = (dia: string, op: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', ...op }).format(new Date(`${dia}T12:00:00Z`));

/** «9:30» */
export const hora = (h: string) => h.replace(/^0(\d)/, '$1');

/** «hoy», «mañana», «sábado 27» o, a más de una semana, «sábado 10 de enero» */
export function cuando(dia: string, hoy: string): string {
  const n = diasEntre(hoy, dia);
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  const semana = formato(dia, { weekday: 'long' });
  const numero = Number(dia.slice(8));
  return n > 1 && n < 7 ? `${semana} ${numero}` : `${semana} ${numero} de ${formato(dia, { month: 'long' })}`;
}

/** «Montseny, sábado 27» */
export function titulo(q: Datos, hoy: string): string {
  return `${rutaPorId(q.ruta)?.nombre ?? 'Ruta'}, ${cuando(q.dia, hoy)}`;
}

/** «Salida a las 9:30, vuelta a las 14:00» (a la 1: «a la 1:00») */
export function horario(q: Pick<Datos, 'salida' | 'vuelta'>): string {
  const a = (h: string) => `${h.startsWith('01:') ? 'a la' : 'a las'} ${hora(h)}`;
  return `Salida ${a(q.salida)}, vuelta ${a(q.vuelta)}`;
}

/** Qué cambió respecto a antes: «Antes era el viernes 26 a las 10:00» */
export function textoCambio(q: Quedada, hoy: string): string | null {
  const a = q.antes;
  if (!a) return null;
  const partes: string[] = [];
  if (a.ruta !== q.ruta) partes.push(`en ${rutaPorId(a.ruta)?.nombre ?? 'otra ruta'}`);
  if (a.dia !== q.dia) partes.push(cuando(a.dia, hoy));
  if (a.salida !== q.salida || a.vuelta !== q.vuelta) partes.push(`de ${hora(a.salida)} a ${hora(a.vuelta)}`);
  return partes.length ? `Antes era ${partes.join(', ')}.` : null;
}

/** El texto que acompaña al enlace al compartir (WhatsApp lo enseña tal cual) */
export function textoCompartir(q: Quedada, hoy: string, url: string): string {
  const fecha = `${cuando(q.dia, hoy)}${diasEntre(hoy, q.dia) > 1 && diasEntre(hoy, q.dia) < 7 ? ` de ${formato(q.dia, { month: 'long' })}` : ''}`;
  const ruta = rutaPorId(q.ruta);
  return `Quedada en moto: ${ruta?.nombre ?? 'ruta'} (${ruta?.km ?? '?'} km), ${fecha}. ${horario(q)}. Mira la previsión: ${url}`;
}

// ── Tus quedadas (navegador y cuenta) ──

export interface Mia {
  codigo: string;
  /** Solo si la creaste tú: para cambiarla */
  clave?: string;
  /** Lo último que se supo de ella, para la lista y sin conexión */
  q: Quedada;
  /** `cambiada` la última vez que abriste su página: si ha cambiado después, la lista lo marca */
  visto?: string | null;
}

export function leerMias(raw: string | null): Mia[] {
  if (!raw || raw.length > MAX_GUARDADO) return [];
  try {
    const xs = JSON.parse(raw);
    if (!Array.isArray(xs)) return [];
    return xs.flatMap((x): Mia[] => {
      const q = leerQuedada(x?.q);
      if (!q || x.codigo !== q.codigo) return [];
      const clave = typeof x.clave === 'string' && CLAVE_RE.test(x.clave) ? x.clave : undefined;
      const visto = typeof x.visto === 'string' && x.visto.length <= 30 ? x.visto : x.visto === null ? null : undefined;
      return [{ codigo: q.codigo, ...(clave ? { clave } : {}), q, ...(visto !== undefined ? { visto } : {}) }];
    });
  } catch {
    return [];
  }
}

/**
 * Añade o actualiza una (sin perder su clave), quita las que ya pasaron y deja las MAX_MIAS más
 * próximas. Ordenadas por día y hora. Si no cabe en MAX_GUARDADO, se quitan las últimas
 */
export function conMia(mias: Mia[], nueva: Mia | null, hoy: string): Mia[] {
  const otras = mias.filter((m) => m.codigo !== nueva?.codigo);
  const antes = mias.find((m) => m.codigo === nueva?.codigo);
  const clave = nueva?.clave ?? antes?.clave;
  const visto = nueva?.visto !== undefined ? nueva.visto : antes?.visto;
  const todas = nueva ? [...otras, { ...nueva, ...(clave ? { clave } : {}), ...(visto !== undefined ? { visto } : {}) }] : otras;
  let xs = todas
    .filter((m) => diasEntre(hoy, m.q.dia) >= 0)
    .sort((a, b) => `${a.q.dia}${a.q.salida}`.localeCompare(`${b.q.dia}${b.q.salida}`))
    .slice(0, MAX_MIAS);
  while (xs.length && JSON.stringify(xs).length > MAX_GUARDADO) xs = xs.slice(0, -1);
  return xs;
}

export const sinMia = (mias: Mia[], codigo: string, hoy: string) => conMia(mias.filter((m) => m.codigo !== codigo), null, hoy);

/** La próxima que no está cancelada (para la portada) */
export function proxima(mias: Mia[], ahora: string): Mia | null {
  const hoy = ahora.slice(0, 10);
  const hh = ahora.slice(11, 16);
  return mias.find((m) => !m.q.cancelada && (m.q.dia > hoy || (m.q.dia === hoy && m.q.vuelta > hh))) ?? null;
}

/** Ha cambiado (día, hora o ruta) desde la última vez que abriste su página */
export function cambiadaSinVer(m: Mia): boolean {
  return !m.q.cancelada && m.q.antes !== null && m.q.cambiada !== null && m.visto !== undefined && m.q.cambiada !== m.visto;
}

/** Cuánto falta: «en 40 min», «en 2 h», «en marcha», «mañana», «en 3 días». `ahora`: "YYYY-MM-DDTHH:MM" en Madrid */
export function falta(q: Datos, ahora: string): string {
  const n = diasEntre(ahora.slice(0, 10), q.dia);
  if (n < 0) return 'ya pasó';
  if (n === 1) return 'mañana';
  if (n > 1) return `en ${n} días`;
  const m = minutos(q.salida) - minutos(ahora.slice(11, 16));
  if (m <= 0) return minutos(q.vuelta) > minutos(ahora.slice(11, 16)) ? 'en marcha' : 'ya pasó';
  if (m < 60) return `en ${m} min`;
  return `en ${Math.floor(m / 60)} h`;
}

/** La previsión en una línea, para la lista: el texto y su nota (para el color), o null si no hay que decir nada */
export function lineaPrevision(p: Prevision, hoy: string): { texto: string; nota: Nota | null } | null {
  if (p.tipo === 'ok') return { texto: p.respuesta, nota: p.nota };
  if (p.tipo === 'pronto') return { texto: `La previsión sale el ${cuando(p.sale, hoy)}`, nota: null };
  if (p.tipo === 'sin-datos') return { texto: 'Sin previsión todavía', nota: null };
  return null;
}

// ── Previsión ──

export interface HoraQuedada {
  /** "09:00" */
  hora: string;
  nota: Nota;
  texto: string;
  tempC: number | null;
}

export type Prevision =
  | { tipo: 'pasada' }
  /** Aún falta: la previsión de la ruta sale el día `sale` */
  | { tipo: 'pronto'; sale: string }
  | { tipo: 'sin-datos' }
  | {
      tipo: 'ok';
      nota: Nota;
      /** «Buen día», «Con pegas», «Mejor no» */
      respuesta: string;
      motivo: string;
      temperaturas: string | null;
      horas: HoraQuedada[];
      /** "17:25" */
      puesta: string;
      /** Se vuelve con el sol ya puesto */
      deNoche: boolean;
      orientativo: boolean;
    };

const RESPUESTA: Record<Nota, string> = { buena: 'Buen día para salir', regular: 'Se puede, con pegas', mala: 'Mejor no salir' };

/** Una hora en pocas palabras */
function textoHora(h: HourStatus): string {
  if (h.level === 'rain') return 'Llueve';
  if (h.cold) return 'Puede haber hielo';
  if (h.wind === 'strong') return 'Rachas fuertes';
  if (h.level === 'maybe') return 'Puede llover';
  if (h.wetRoad) return 'Suelo mojado';
  if (h.wind === 'gusts') return 'Rachas';
  return 'Seco';
}

/** Las horas de la ruta que toca la quedada: de la de salida a la de vuelta (9:30 a 14:00 → 9 a 13) */
export function horasDe(q: Datos): string[] {
  return tripHours(q.dia, q.salida, minutos(q.vuelta) - minutos(q.salida)).map((t) => t.slice(11, 16));
}

/**
 * La previsión de la ruta a esas horas. `todas`, las horas de la ruta (leerRutas); `ahoraPeninsula`, "YYYY-MM-DDTHH:MM".
 * Las horas de una quedada son las de donde está la ruta. `avisos`, los de la carretera ahora: solo cuentan si es hoy
 */
export function previsionQuedada(q: Datos, todas: Horas, ahoraPeninsula: string, avisos?: readonly Aviso[] | null): Prevision {
  const ahora = horaEn(rutaPorId(q.ruta), ahoraPeninsula);
  const hoy = ahora.slice(0, 10);
  const faltan = diasEntre(hoy, q.dia);
  if (faltan < 0 || (faltan === 0 && q.vuelta <= ahora.slice(11, 16))) return { tipo: 'pasada' };
  if (faltan >= DIAS_RUTA) return { tipo: 'pronto', sale: sumarDias(q.dia, -(DIAS_RUTA - 1)) };
  const ruta = rutaPorId(q.ruta)!;
  const quiero = new Set(horasDe(q).map((h) => `${q.dia}T${h}`));
  const horas = todas.filter((h) => quiero.has(h.time));
  if (horas.length < quiero.size) return { tipo: 'sin-datos' };
  const notas = horas.map(notaHora);
  const tiempo: Nota = notas.includes('mala') ? 'mala' : notas.includes('regular') ? 'regular' : 'buena';
  const { nota, aviso } = faltan === 0 ? conCarretera(tiempo, avisos) : { nota: tiempo, aviso: undefined };
  const { puesta } = sol(q.dia, { ...ruta.alto, timezone: ruta.timezone });
  const temps = horas.flatMap((h) => [h.tempC, h.tempMax ?? null]).filter((t): t is number => t !== null);
  return {
    tipo: 'ok',
    nota,
    respuesta: RESPUESTA[nota],
    motivo: [aviso && fraseAviso(aviso), motivo(horas)].filter(Boolean).join(' '),
    temperaturas: temps.length ? `De ${Math.round(Math.min(...temps)) || 0}° a ${Math.round(Math.max(...temps)) || 0}°` : null,
    horas: horas.map((h, i) => ({ hora: `${String(hourOf(h.time)).padStart(2, '0')}:00`, nota: notas[i], texto: textoHora(h), tempC: h.tempC })),
    puesta,
    deNoche: q.vuelta > puesta,
    orientativo: faltan >= LEJANO_DESDE,
  };
}

/** Lo que tardas en llegar a la salida, en minutos */
export const LLEGAR_OPCIONES = [30, 45, 60, 90] as const;

export type Camino =
  | { tipo: 'pronto'; sale: string }
  | { tipo: 'sin-datos' }
  /** `extra`: rachas y frío, si hay; `desde`, la hora a la que sales («8:30») */
  | { tipo: 'ok'; label: string; detail: string; extra: string[]; desde: string };

/**
 * Tu camino hasta la salida: la previsión de tu zona desde `minutos` antes de la hora de salida.
 * `porHora`, las horas evaluadas de la zona por "YYYY-MM-DDTHH:00"
 */
export function caminoQuedada(q: Datos, porHora: Map<string, HourStatus>, minutosLlegar: number, hoy: string): Camino {
  const inicio = minutos(q.salida) - minutosLlegar;
  const dia = inicio < 0 ? sumarDias(q.dia, -1) : q.dia;
  const desde = `${String(Math.floor((inicio + 1440) % 1440 / 60)).padStart(2, '0')}:${String((inicio + 1440) % 60).padStart(2, '0')}`;
  if (diasEntre(hoy, dia) >= DIAS_ZONA) return { tipo: 'pronto', sale: sumarDias(dia, -(DIAS_ZONA - 1)) };
  const s = tripStatus(porHora, tripHours(dia, desde, minutosLlegar));
  if (!s) return { tipo: 'sin-datos' };
  const extra = [windText(s), coldTripText(s)].filter((x): x is string => Boolean(x));
  return { tipo: 'ok', ...tripText(s), extra, desde: hora(desde) };
}
