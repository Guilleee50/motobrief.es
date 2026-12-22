/**
 * Mantenimiento (0.35.0, probadores): qué le toca a la moto y cuándo. Se guarda en MOTO_KEY, en este
 * navegador y, con cuenta, también en ella. Una moto.
 *
 * - Cada tarea se repite cada tantos kilómetros, cada tanto tiempo o lo que llegue antes. Los valores
 *   de partida son orientativos (no hay norma): se cambian en la página y manda el manual de la moto.
 * - La ITV va por la fecha de la tarjeta o la pegatina. Al pasarla se propone dos años más: en motos la
 *   primera es a los 4 años y después cada 2 (RD 920/2017).
 * - Kilómetros: los que se apuntan. Con dos lecturas separadas DIAS_RITMO días se calcula el ritmo y se
 *   estiman los de hoy (siempre con «unos»), como mucho MAX_ESTIMAR días.
 */
import { MAX_MOTO } from './sitio.ts';

export const MOTO_KEY = 'dm-moto';
/** Lo que queda al quitar la moto: así también se quita en la cuenta y en los otros dispositivos */
export const SIN_MOTO = 'ninguna';
export const MAX_LECTURAS = 12;
export const MAX_HISTORIAL = 60;
export const DIAS_RITMO = 14;
const MAX_ESTIMAR = 120;
/** A partir de cuántos días sin apuntar los kilómetros se piden */
export const DIAS_LECTURA = 30;
const MAX_KM = 999_999;

export const TAREAS = [
  { id: 'aceite', nombre: 'Aceite', con: 'el aceite', unidad: 'meses', km: 6000, tiempo: 12 },
  { id: 'revision', nombre: 'Revisión', con: 'la revisión', unidad: 'meses', km: 12_000, tiempo: 12 },
  { id: 'presion', nombre: 'Presión de las ruedas', con: 'la presión', unidad: 'semanas', km: null, tiempo: 2 },
  { id: 'cadena', nombre: 'Engrasar la cadena', con: 'la cadena', unidad: 'meses', km: 1000, tiempo: null },
] as const;
export type IdTarea = (typeof TAREAS)[number]['id'];
export type Unidad = 'meses' | 'semanas';

export interface Cada {
  km: number | null;
  tiempo: number | null;
}
/** [tarea o 'itv', "AAAA-MM-DD", km o null] */
export type Hecho = [IdTarea | 'itv', string, number | null];
export interface Moto {
  /** ["AAAA-MM-DD", km], de la más vieja a la más nueva */
  lecturas: [string, number][];
  itv: string | null;
  /** null: no la lleva (la cadena, en un scooter) */
  cada: Record<IdTarea, Cada | null>;
  /** Del más nuevo al más viejo */
  historial: Hecho[];
  ficha: Ficha;
}

/**
 * Lo que habría que buscar en el manual o en la pegatina de la moto. Lo pone cada uno: no hay una
 * fuente abierta por modelos, y una presión inventada sería peligrosa. Solo está lo que se ha puesto.
 */
export interface Ficha {
  /** [delante, detrás], en bar */
  solo?: Presiones;
  pasajero?: Presiones;
  /** «10W-40» */
  aceite?: string;
  litros?: number;
  /** Holgura, tal como la dé el manual: «25-35 mm» */
  cadena?: string;
  /** «120/70 ZR17» */
  delante?: string;
  detras?: string;
}
export type Presiones = [number, number];
export const MAX_TEXTO = 24;
const TEXTOS = ['aceite', 'cadena', 'delante', 'detras'] as const;
const PSI_POR_BAR = 14.5038;
const esPresion = (x: unknown): x is number => typeof x === 'number' && x >= 1 && x <= 5;

/** «2,5», «2.5 bar» o en psi («36»), siempre a bar con dos decimales; null si no puede ser una presión */
export function leerPresion(texto: string): number | null {
  const s = texto.trim().toLowerCase().replace(/\s*(bar|bares|kg|psi)$/, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s) > 10 ? Number(s) / PSI_POR_BAR : Number(s);
  const bar = Math.round(n * 100) / 100;
  return esPresion(bar) ? bar : null;
}

/** «1,1» litros; null si no cuadra */
export function leerLitros(texto: string): number | null {
  const s = texto.trim().toLowerCase().replace(/\s*(l|litros?)$/, '').replace(',', '.');
  const n = /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : NaN;
  return n > 0 && n <= 10 ? n : null;
}
export const decimal = (n: number) => String(n).replace('.', ',');

/** De lo guardado, solo lo que esté bien: un dato roto no tira los demás */
function leerFicha(x: unknown): Ficha {
  const raw = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const f: Ficha = {};
  for (const k of ['solo', 'pasajero'] as const) {
    const p = raw[k];
    if (Array.isArray(p) && p.length === 2 && p.every(esPresion)) f[k] = [p[0], p[1]];
  }
  for (const k of TEXTOS) {
    const v = raw[k];
    if (typeof v === 'string' && v.trim() && v.length <= MAX_TEXTO) f[k] = v;
  }
  if (typeof raw.litros === 'number' && raw.litros > 0 && raw.litros <= 10) f.litros = raw.litros;
  return f;
}

/** Los datos que hacen falta para una tarea, en líneas; vacío si no se han puesto */
export function datosDe(id: IdTarea | 'itv', f: Ficha): string[] {
  const presion = ([d, t]: Presiones) => `delante ${decimal(d)}, detrás ${decimal(t)}\u00a0bar`;
  if (id === 'presion') {
    return [
      f.solo && (f.pasajero ? `Solo: ${presion(f.solo)}` : presion(f.solo).replace(/^d/, 'D')),
      f.pasajero && `Con pasajero: ${presion(f.pasajero)}`,
    ].filter((x) => x !== undefined);
  }
  if (id === 'aceite') {
    const partes = [f.aceite, f.litros && `${decimal(f.litros)}\u00a0litros`].filter(Boolean);
    return partes.length ? [partes.join(' · ')] : [];
  }
  if (id === 'cadena') return f.cadena ? [`Holgura: ${f.cadena}`] : [];
  return [];
}

export type Nivel = 'toca' | 'pronto' | 'bien' | 'sin-datos';
export interface EstadoTarea {
  id: IdTarea | 'itv';
  nombre: string;
  con: string;
  nivel: Nivel;
  texto: string;
}

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIA = 86_400_000;
const ms = (f: string) => Date.parse(`${f}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function esFecha(x: unknown): x is string {
  return typeof x === 'string' && FECHA_RE.test(x) && !Number.isNaN(ms(x)) && iso(ms(x)) === x && x >= '1990-01-01' && x <= '2100-01-01';
}
const esKm = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= MAX_KM;
export const dias = (de: string, a: string) => Math.round((ms(a) - ms(de)) / DIA);

/** Lo escrito en un campo de kilómetros («12.500», «12500 km»); null si no es un número entero */
export function leerKm(texto: string): number | null {
  const limpio = texto.trim().replace(/\s*km$/i, '').replace(/[.\s]/g, '');
  const n = /^\d+$/.test(limpio) ? Number(limpio) : NaN;
  return esKm(n) ? n : null;
}

/** Suma meses (el 31 de enero más un mes es el último de febrero) o semanas */
export function sumar(fecha: string, n: number, unidad: Unidad): string {
  if (unidad === 'semanas') return iso(ms(fecha) + n * 7 * DIA);
  const [a, m, d] = fecha.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return iso(Date.UTC(a, m - 1 + n, Math.min(d, ultimo)));
}

export function motoNueva(hoy: string, km: number, itv: string | null, conCadena: boolean): Moto {
  const cada = Object.fromEntries(TAREAS.map((t) => [t.id, { km: t.km, tiempo: t.tiempo }])) as Moto['cada'];
  if (!conCadena) cada.cadena = null;
  return { lecturas: [[hoy, km]], itv, cada, historial: [], ficha: {} };
}

function parseCada(x: unknown): Cada | null | undefined {
  if (x === null) return null;
  const c = x as Partial<Cada> | undefined;
  const bien = (v: unknown, max: number) => v === null || (Number.isInteger(v) && (v as number) > 0 && (v as number) <= max);
  if (!c || !bien(c.km, 100_000) || !bien(c.tiempo, 120) || (c.km === null && c.tiempo === null)) return undefined;
  return { km: c.km!, tiempo: c.tiempo! };
}

/** Lo guardado, si está entero y bien; si no, null */
export function leerMoto(raw: string | null): Moto | null {
  if (!raw || raw === SIN_MOTO) return null;
  try {
    const m = JSON.parse(raw) as Moto;
    if (!Array.isArray(m.lecturas) || !m.lecturas.length || !m.lecturas.every((l) => Array.isArray(l) && esFecha(l[0]) && esKm(l[1]))) return null;
    if (m.itv !== null && !esFecha(m.itv)) return null;
    const cada = {} as Moto['cada'];
    for (const { id } of TAREAS) {
      const c = parseCada(m.cada?.[id]);
      if (c === undefined) return null;
      cada[id] = c;
    }
    const ids: string[] = ['itv', ...TAREAS.map((t) => t.id)];
    if (!Array.isArray(m.historial) || !m.historial.every((h) => Array.isArray(h) && ids.includes(h[0]) && esFecha(h[1]) && (h[2] === null || esKm(h[2])))) return null;
    return { lecturas: m.lecturas.map(([f, k]) => [f, k]), itv: m.itv, cada, historial: m.historial.map(([t, f, k]) => [t, f, k]), ficha: leerFicha(m.ficha) };
  } catch {
    return null;
  }
}

/** Para guardar. Si no cupiera, fuera lo más viejo del historial, pero nunca lo último de cada tarea */
export function guardar(m: Moto): string {
  let historial = m.historial;
  const sobra = () => historial.length > MAX_HISTORIAL || JSON.stringify({ ...m, historial }).length > MAX_MOTO;
  while (sobra()) {
    const i = historial.findLastIndex((h, j) => historial.findIndex((o) => o[0] === h[0]) !== j);
    if (i < 0) break;
    historial = historial.toSpliced(i, 1);
  }
  return JSON.stringify({ ...m, historial });
}

/**
 * Apunta los kilómetros de un día. Lo que se escribe a mano manda: quita las lecturas que no cuadren
 * (un número mal puesto). Los de algo que se hizo (`manda` false) solo se añaden si cuadran.
 */
export function anotarKm(m: Moto, fecha: string, km: number, manda = true): Moto {
  const cuadra = ([f, k]: [string, number]) => (f < fecha ? k <= km : f > fecha ? k >= km : false);
  const resto = m.lecturas.filter(cuadra);
  if (!manda && resto.length !== m.lecturas.length) {
    // El mismo día, con los mismos o más kilómetros, sí vale
    const soloHoy = m.lecturas.every((l) => cuadra(l) || (l[0] === fecha && l[1] <= km));
    if (!soloHoy) return m;
  }
  const lecturas = [...resto, [fecha, km] as [string, number]].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { ...m, lecturas: lecturas.slice(-MAX_LECTURAS) };
}

export function anotarHecho(m: Moto, id: IdTarea, fecha: string, km: number | null): Moto {
  const con = km === null ? m : anotarKm(m, fecha, km, false);
  return { ...con, historial: ordenar([[id, fecha, km], ...m.historial]) };
}

/** ITV pasada: el día que se pasó y hasta cuándo vale */
export function anotarItv(m: Moto, fecha: string, hasta: string): Moto {
  return { ...m, itv: hasta, historial: ordenar([['itv', fecha, null], ...m.historial]) };
}
/** Del más nuevo al más viejo; el mismo día, primero lo último que se apuntó (sort es estable) */
const ordenar = (h: Hecho[]) => h.toSorted((a, b) => (a[1] === b[1] ? 0 : a[1] < b[1] ? 1 : -1));

/** Kilómetros al día, o null si aún no se puede saber */
export function ritmo(m: Moto): number | null {
  const [f, k] = m.lecturas.at(-1)!;
  // De hace un año como mucho: antes quizá se movía de otra manera
  const [f0, k0] = m.lecturas.find(([x]) => dias(x, f) <= 365)!;
  return dias(f0, f) >= DIAS_RITMO ? (k - k0) / dias(f0, f) : null;
}

export function kmHoy(m: Moto, hoy: string): { km: number; estimados: boolean } {
  const [f, k] = m.lecturas.at(-1)!;
  const pasados = Math.min(Math.max(dias(f, hoy), 0), MAX_ESTIMAR);
  const mas = Math.round((ritmo(m) ?? 0) * pasados);
  return { km: k + mas, estimados: mas > 0 };
}

export const miles = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const km = (n: number) => `${miles(n)}\u00a0km`;
/** Los estimados, sin fingir precisión */
export const redondo = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : Math.max(10, Math.round(n / 10) * 10));

export function fechaLarga(f: string, hoy: string): string {
  return new Intl.DateTimeFormat('es', {
    day: 'numeric', month: 'long', timeZone: 'UTC', ...(f.slice(0, 4) !== hoy.slice(0, 4) && { year: 'numeric' }),
  }).format(ms(f));
}
const enDias = (n: number) => (n === 1 ? 'mañana' : n < 31 ? `en ${n} días` : null);

function deFecha(limite: string, hoy: string, margen: number): { nivel: Nivel; texto: string } {
  const n = dias(hoy, limite);
  if (n < 0) return { nivel: 'toca', texto: `Tocaba el ${fechaLarga(limite, hoy)}` };
  if (n === 0) return { nivel: 'toca', texto: 'Toca hoy' };
  const cuando = enDias(n);
  return { nivel: n <= margen ? 'pronto' : 'bien', texto: cuando ? `Toca ${cuando}` : `Toca el ${fechaLarga(limite, hoy)}` };
}

export function estadoItv(m: Moto, hoy: string): EstadoTarea {
  const base = { id: 'itv' as const, nombre: 'ITV', con: 'la ITV' };
  if (!m.itv) return { ...base, nivel: 'sin-datos', texto: 'Pon hasta cuándo vale: está en la tarjeta y en la pegatina' };
  const n = dias(hoy, m.itv);
  if (n < 0) return { ...base, nivel: 'toca', texto: `Caducó el ${fechaLarga(m.itv, hoy)}` };
  if (n === 0) return { ...base, nivel: 'toca', texto: 'Caduca hoy' };
  const cuando = enDias(n);
  return { ...base, nivel: n <= 30 ? 'pronto' : 'bien', texto: cuando ? `Caduca ${cuando}` : `Vale hasta el ${fechaLarga(m.itv, hoy)}` };
}

export function estadoTarea(m: Moto, id: IdTarea, hoy: string): EstadoTarea | null {
  const cada = m.cada[id];
  if (!cada) return null;
  const t = TAREAS.find((x) => x.id === id)!;
  const base = { id, nombre: t.nombre, con: t.con };
  const ultimo = m.historial.find((h) => h[0] === id);
  if (!ultimo) return { ...base, nivel: 'sin-datos', texto: 'Apunta cuándo fue la última vez' };

  const orden: Nivel[] = ['bien', 'pronto', 'toca'];
  const partes: { nivel: Nivel; texto: string }[] = [];
  if (cada.km !== null && ultimo[2] !== null) {
    const actual = kmHoy(m, hoy);
    const falta = ultimo[2] + cada.km - actual.km;
    const unos = (n: number) => (actual.estimados ? `unos ${km(redondo(n))}` : km(n));
    if (falta <= 0) partes.push({ nivel: 'toca', texto: falta === 0 ? 'Toca ya' : `Te has pasado ${unos(-falta)}` });
    else partes.push({ nivel: falta <= Math.min(500, cada.km * 0.2) ? 'pronto' : 'bien', texto: `${falta === 1 ? 'Queda' : 'Quedan'} ${unos(falta)}` });
  }
  if (cada.tiempo !== null) {
    const limite = sumar(ultimo[1], cada.tiempo, t.unidad);
    partes.push(deFecha(limite, hoy, Math.min(30, Math.floor(dias(ultimo[1], limite) * 0.2))));
  }
  if (!partes.length) return { ...base, nivel: 'sin-datos', texto: 'Faltan los kilómetros de la última vez' };
  const nivel = partes.reduce<Nivel>((peor, p) => (orden.indexOf(p.nivel) > orden.indexOf(peor) ? p.nivel : peor), 'bien');
  // Si ya toca por una cosa, la otra solo confunde
  const [a, b] = nivel === 'toca' ? partes.filter((p) => p.nivel === 'toca') : partes;
  return { ...base, nivel, texto: b && nivel !== 'toca' ? `${a.texto} o ${b.texto.replace(/^T/, 't')}, lo que llegue antes` : a.texto };
}

const PESO: Record<Nivel, number> = { toca: 0, pronto: 1, 'sin-datos': 2, bien: 3 };
/** Todo, lo urgente primero */
export function estados(m: Moto, hoy: string): EstadoTarea[] {
  const todos = [estadoItv(m, hoy), ...TAREAS.map((t) => estadoTarea(m, t.id, hoy))].filter((e) => e !== null);
  return todos.sort((a, b) => PESO[a.nivel] - PESO[b.nivel]);
}

const lista = new Intl.ListFormat('es', { type: 'conjunction' });
export function respuesta(todos: readonly EstadoTarea[]): { titular: string; detalle: string } {
  const de = (n: Nivel) => todos.filter((e) => e.nivel === n);
  const [toca, pronto, faltan] = [de('toca'), de('pronto'), de('sin-datos')];
  const nombres = (es: EstadoTarea[]) => lista.format(es.map((e) => e.con));
  const luego = pronto.length ? `Pronto, ${nombres(pronto)}.` : '';
  if (toca.length === 1) return { titular: `Toca ${toca[0].con}`, detalle: [`${toca[0].texto}.`, luego].filter(Boolean).join(' ') };
  if (toca.length) return { titular: `Tocan ${toca.length} cosas`, detalle: [`${nombres(toca).replace(/^./, (c) => c.toUpperCase())}.`, luego].filter(Boolean).join(' ') };
  if (pronto.length) return { titular: `Pronto, ${pronto[0].con}`, detalle: pronto.length === 1 ? `${pronto[0].texto}.` : `También ${nombres(pronto.slice(1))}.` };
  if (faltan.length === todos.length) return { titular: 'Falta lo último', detalle: 'Apunta cuándo hiciste cada cosa y te decimos cuándo toca la siguiente.' };
  return { titular: faltan.length ? 'Nada pendiente' : 'Todo al día', detalle: faltan.length ? `Falta apuntar ${nombres(faltan)}.` : 'Ni la ITV ni el taller te esperan.' };
}
