/**
 * Mantenimiento (0.35.0, probadores): qué le toca a la moto y cuándo, y los datos que habría que buscar
 * en el manual. Se guarda en MOTO_KEY, en este navegador y, con cuenta, también en ella. Hasta MAX_MOTOS.
 *
 * - CATALOGO: las tareas de serie. Unas van por fecha de vencimiento (ITV, seguro, impuesto) y las demás
 *   se repiten cada tantos kilómetros, cada tanto tiempo o lo que llegue antes. Cada moto lleva las suyas,
 *   y también puede tener tareas propias (ids p1, p2...).
 * - Los plazos de partida son orientativos (no hay norma): se cambian en la página y manda el manual.
 * - ITV: al pasarla se proponen dos años más. En motos la primera es a los 4 años y después cada 2
 *   (RD 920/2017).
 * - Kilómetros: los que se apuntan. Con dos lecturas separadas DIAS_RITMO días se calcula el ritmo y se
 *   estiman los de hoy (siempre con «unos»), como mucho MAX_ESTIMAR días.
 */
import { MAX_MOTO } from './sitio.ts';

export const MOTO_KEY = 'dm-moto';
/** Cuál se está mirando, si hay varias: solo de este navegador, no se sincroniza */
export const VISTA_KEY = 'dm-moto-vista';
/** Lo que queda al quitar la última moto: así también se quita en la cuenta y en los otros dispositivos */
export const SIN_MOTO = 'ninguna';
export const MAX_MOTOS = 4;
export const MAX_LECTURAS = 12;
export const MAX_HISTORIAL = 80;
export const MAX_PROPIAS = 12;
export const MAX_NOMBRE = 30;
export const MAX_NOTA = 80;
export const MAX_EUROS = 20_000;
export const DIAS_RITMO = 14;
const MAX_ESTIMAR = 120;
/** A partir de cuántos días sin apuntar los kilómetros se piden */
export const DIAS_LECTURA = 30;
const MAX_KM = 999_999;

export type Unidad = 'meses' | 'semanas';
interface DeSerie {
  id: string;
  nombre: string;
  /** Dentro de una frase: «Toca el aceite», «Tocan las bujías» */
  con: string;
  plural?: true;
  unidad: Unidad;
  km: number | null;
  tiempo: number | null;
  /** Con la moto recién puesta ya están; las demás se añaden */
  desdeInicio?: true;
  /** Va por una fecha de vencimiento, y `tiempo` es lo que se suma al renovarla */
  fecha?: { futuro: string; lejos: string; hoy: string; pasado: string; falta: string; campo: string };
  boton?: string;
  /** Id de su guía en guias-moto.ts */
  guia?: string;
}
export const CATALOGO: readonly DeSerie[] = [
  {
    id: 'itv', nombre: 'ITV', con: 'la ITV', unidad: 'meses', km: null, tiempo: 24, desdeInicio: true, boton: 'Pasada',
    fecha: { futuro: 'Caduca', lejos: 'Vale hasta el', hoy: 'Caduca hoy', pasado: 'Caducó el', falta: 'Pon hasta cuándo vale: está en la tarjeta y en la pegatina', campo: 'Válida hasta' },
  },
  { id: 'aceite', nombre: 'Aceite', con: 'el aceite', unidad: 'meses', km: 6000, tiempo: 12, desdeInicio: true, boton: 'Cambiado', guia: 'aceite' },
  { id: 'revision', nombre: 'Revisión', con: 'la revisión', unidad: 'meses', km: 12_000, tiempo: 12, desdeInicio: true },
  { id: 'presion', nombre: 'Presión de las ruedas', con: 'la presión', unidad: 'semanas', km: null, tiempo: 2, desdeInicio: true, guia: 'presion' },
  { id: 'cadena', nombre: 'Engrasar la cadena', con: 'la cadena', unidad: 'meses', km: 1000, tiempo: null, desdeInicio: true, guia: 'cadena' },
  { id: 'neumaticos', nombre: 'Mirar los neumáticos', con: 'mirar los neumáticos', unidad: 'meses', km: null, tiempo: 1, guia: 'neumaticos' },
  { id: 'pastillas', nombre: 'Mirar las pastillas de freno', con: 'mirar las pastillas', unidad: 'meses', km: 6000, tiempo: 6, guia: 'pastillas' },
  { id: 'frenos', nombre: 'Líquido de frenos', con: 'el líquido de frenos', unidad: 'meses', km: null, tiempo: 24, boton: 'Cambiado', guia: 'frenos' },
  { id: 'refrigerante', nombre: 'Refrigerante', con: 'el refrigerante', unidad: 'meses', km: null, tiempo: 24, boton: 'Cambiado', guia: 'refrigerante' },
  { id: 'filtro', nombre: 'Filtro de aire', con: 'el filtro de aire', unidad: 'meses', km: 12_000, tiempo: 24, boton: 'Cambiado' },
  { id: 'bujias', nombre: 'Bujías', con: 'las bujías', plural: true, unidad: 'meses', km: 12_000, tiempo: null, boton: 'Cambiadas' },
  { id: 'bateria', nombre: 'Mirar la batería', con: 'mirar la batería', unidad: 'meses', km: null, tiempo: 6, guia: 'bateria' },
  {
    id: 'seguro', nombre: 'Seguro', con: 'el seguro', unidad: 'meses', km: null, tiempo: 12, boton: 'Renovado',
    fecha: { futuro: 'Vence', lejos: 'Vence el', hoy: 'Vence hoy', pasado: 'Venció el', falta: 'Pon cuándo vence: está en la póliza', campo: 'Vence el' },
  },
  {
    id: 'impuesto', nombre: 'Impuesto de circulación', con: 'el impuesto', unidad: 'meses', km: null, tiempo: 12, boton: 'Pagado',
    fecha: { futuro: 'Se paga', lejos: 'Se paga antes del', hoy: 'Último día para pagarlo', pasado: 'Había que pagarlo antes del', falta: 'Pon hasta cuándo se puede pagar en tu ayuntamiento', campo: 'Pagar antes del' },
  },
];
const deSerie = (id: string) => CATALOGO.find((c) => c.id === id);

export interface Tarea {
  id: string;
  km: number | null;
  tiempo: number | null;
  /** Solo las que van por fecha */
  vence?: string | null;
  /** Solo las propias */
  nombre?: string;
  /** Quitada, pero con cosas en el historial, que necesita su nombre */
  fuera?: true;
}
/** [tarea, "AAAA-MM-DD", km o null, nota, euros]. Los dos últimos, solo si se han puesto */
export type Hecho = [string, string, number | null, string?, (number | null)?];
export interface Moto {
  id: string;
  nombre: string;
  /** ["AAAA-MM-DD", km], de la más vieja a la más nueva */
  lecturas: [string, number][];
  tareas: Tarea[];
  /** Del más nuevo al más viejo */
  historial: Hecho[];
  ficha: Ficha;
}

/** Nombre, unidad y demás de una tarea, sea de serie o propia */
export function definicion(t: Tarea): DeSerie {
  return deSerie(t.id) ?? { id: t.id, nombre: t.nombre!, con: `«${t.nombre}»`, unidad: 'meses', km: null, tiempo: null };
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
  /** «DOT 4» */
  frenos?: string;
  refrigerante?: string;
  bujias?: string;
  bateria?: string;
  pastillas?: string;
}
export type Presiones = [number, number];
export const MAX_TEXTO = 24;
export const TEXTOS = ['aceite', 'cadena', 'delante', 'detras', 'frenos', 'refrigerante', 'bujias', 'bateria', 'pastillas'] as const;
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
export function datosDe(id: string, f: Ficha): string[] {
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
  if (id === 'neumaticos') return [f.delante && `Delante ${f.delante}`, f.detras && `Detrás ${f.detras}`].filter((x) => x !== undefined && x !== '') as string[];
  const suelto = (TEXTOS as readonly string[]).includes(id) ? f[id as (typeof TEXTOS)[number]] : undefined;
  return suelto ? [suelto] : [];
}

export type Nivel = 'toca' | 'pronto' | 'bien' | 'sin-datos';
export interface EstadoTarea {
  id: string;
  nombre: string;
  con: string;
  plural: boolean;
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

export function motoNueva(id: string, nombre: string, hoy: string, km: number, itv: string | null, conCadena: boolean): Moto {
  const tareas = CATALOGO.filter((c) => c.desdeInicio && (conCadena || c.id !== 'cadena')).map(tareaNueva);
  tareas[0].vence = itv;
  return { id, nombre, lecturas: [[hoy, km]], tareas, historial: [], ficha: {} };
}
function tareaNueva(c: DeSerie): Tarea {
  return { id: c.id, km: c.km, tiempo: c.tiempo, ...(c.fecha && { vence: null }) };
}
export const activas = (m: Moto) => m.tareas.filter((t) => !t.fuera);
/** Las de serie que esta moto no tiene */
export const porAnadir = (m: Moto) => CATALOGO.filter((c) => !activas(m).some((t) => t.id === c.id));

/** Añade una de serie; si se había quitado, vuelve como estaba */
export function anadirDeSerie(m: Moto, id: string): Moto {
  const c = deSerie(id);
  if (!c || activas(m).some((t) => t.id === id)) return m;
  const { fuera: _, ...antes } = m.tareas.find((t) => t.id === id) ?? tareaNueva(c);
  return { ...m, tareas: [...m.tareas.filter((t) => t.id !== id), antes] };
}

export function anadirPropia(m: Moto, nombre: string, km: number | null, tiempo: number | null): Moto {
  const n = Math.max(0, ...m.tareas.filter((t) => t.nombre).map((t) => Number(t.id.slice(1)))) + 1;
  return { ...m, tareas: [...m.tareas, { id: `p${n}`, nombre, km, tiempo }] };
}
export const cabenPropias = (m: Moto) => m.tareas.filter((t) => t.nombre).length < MAX_PROPIAS;

/** Deja de salir. Lo que ya se hizo sigue en el historial */
export function quitarTarea(m: Moto, id: string): Moto {
  const enHistorial = m.historial.some((h) => h[0] === id);
  return {
    ...m,
    tareas: m.tareas.flatMap((t) => (t.id !== id ? [t] : enHistorial || !t.nombre ? [{ ...t, fuera: true as const }] : [])),
  };
}

/** Borra algo del historial; si era lo último de una tarea propia ya quitada, ella también se va */
export function borrarHecho(m: Moto, h: Hecho): Moto {
  const i = m.historial.findIndex((o) => JSON.stringify(o) === JSON.stringify(h));
  const historial = i < 0 ? m.historial : m.historial.toSpliced(i, 1);
  return { ...m, historial, tareas: m.tareas.filter((t) => !(t.fuera && t.nombre && !historial.some((o) => o[0] === t.id))) };
}

/** Un plazo: entero positivo o nada, y al menos uno de los dos */
export const plazoValido = (km: number | null, tiempo: number | null) =>
  [[km, 100_000], [tiempo, 120]].every(([v, max]) => v === null || (Number.isInteger(v) && v! > 0 && v! <= max!)) && (km !== null || tiempo !== null);

const esNombre = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '' && x.length <= MAX_NOMBRE;

function leerTarea(x: unknown): Tarea | null {
  const t = (x ?? {}) as Tarea;
  const c = typeof t.id === 'string' ? deSerie(t.id) : undefined;
  if (!c && !(typeof t.id === 'string' && /^p\d{1,4}$/.test(t.id) && esNombre(t.nombre))) return null;
  const [km, tiempo] = [t.km ?? null, t.tiempo ?? null];
  if (!plazoValido(km, tiempo)) return null;
  if (c?.fecha && t.vence != null && !esFecha(t.vence)) return null;
  return {
    id: t.id, km, tiempo,
    ...(c?.fecha && { vence: t.vence ?? null }), ...(!c && { nombre: t.nombre }), ...(t.fuera === true && { fuera: true as const }),
  };
}

export const esEuros = (x: unknown): x is number => typeof x === 'number' && x > 0 && x <= MAX_EUROS;
function leerHecho(x: unknown, ids: readonly string[]): Hecho | null {
  if (!Array.isArray(x)) return null;
  const [id, fecha, km, nota, euros] = x;
  if (!ids.includes(id) || !esFecha(fecha) || (km !== null && !esKm(km))) return null;
  return hecho(id, fecha, km, typeof nota === 'string' ? nota.slice(0, MAX_NOTA) : '', esEuros(euros) ? euros : null);
}
/** Sin huecos al final: es lo que más ocupa */
export function hecho(id: string, fecha: string, km: number | null, nota = '', euros: number | null = null): Hecho {
  return euros !== null ? [id, fecha, km, nota, euros] : nota ? [id, fecha, km, nota] : [id, fecha, km];
}

function leerMoto(x: unknown): Moto | null {
  const m = (x ?? {}) as Moto;
  if (typeof m.id !== 'string' || !/^[a-z0-9]{1,12}$/.test(m.id) || !esNombre(m.nombre)) return null;
  if (!Array.isArray(m.lecturas) || !m.lecturas.length || !m.lecturas.every((l) => Array.isArray(l) && esFecha(l[0]) && esKm(l[1]))) return null;
  if (!Array.isArray(m.tareas) || !Array.isArray(m.historial)) return null;
  const tareas = m.tareas.map(leerTarea);
  const ids = tareas.map((t) => t?.id ?? '');
  const historial = m.historial.map((h) => leerHecho(h, ids));
  if (tareas.includes(null) || new Set(ids).size !== ids.length || historial.includes(null)) return null;
  return {
    id: m.id, nombre: m.nombre, lecturas: m.lecturas.map(([f, k]) => [f, k]),
    tareas: tareas as Tarea[], historial: historial as Hecho[], ficha: leerFicha(m.ficha),
  };
}

/** Las motos guardadas; vacío si no hay o si algo está roto */
export function leerMotos(raw: string | null): Moto[] {
  if (!raw || raw === SIN_MOTO) return [];
  try {
    const { motos } = JSON.parse(raw) as { motos: unknown[] };
    const todas = motos.slice(0, MAX_MOTOS).map(leerMoto);
    return todas.includes(null) ? [] : (todas as Moto[]);
  } catch {
    return [];
  }
}

/**
 * Para guardar. Si no cupiera, fuera lo más viejo del historial (primero el de la moto que más tiene),
 * pero nunca lo último de cada tarea: de ahí salen las cuentas.
 */
export function guardar(motos: readonly Moto[]): string {
  if (!motos.length) return SIN_MOTO;
  let todas = [...motos];
  const texto = () => JSON.stringify({ motos: todas });
  const sobrante = (h: Hecho[]) => h.findLastIndex((x, j) => h.findIndex((o) => o[0] === x[0]) !== j);
  for (;;) {
    const largas = todas.filter((m) => m.historial.length > MAX_HISTORIAL);
    if (!largas.length && texto().length <= MAX_MOTO) return texto();
    const [de] = (largas.length ? largas : todas).filter((m) => sobrante(m.historial) >= 0).sort((a, b) => b.historial.length - a.historial.length);
    if (!de) return texto();
    todas = todas.map((m) => (m === de ? { ...m, historial: m.historial.toSpliced(sobrante(m.historial), 1) } : m));
  }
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

/** Hecho. Si es de las que van por fecha, `vence` es la nueva */
export function anotarHecho(m: Moto, h: Hecho, vence?: string): Moto {
  const [id, fecha, km] = h;
  const con = km === null ? m : anotarKm(m, fecha, km, false);
  return {
    ...con,
    tareas: vence ? ponerVence(m, id, vence).tareas : m.tareas,
    historial: ordenar([h, ...m.historial]),
  };
}
export const ponerVence = (m: Moto, id: string, vence: string): Moto => ({ ...m, tareas: m.tareas.map((t) => (t.id === id ? { ...t, vence } : t)) });

/** Lo gastado cada año, del último al primero; vacío si no se ha puesto ningún precio */
export function gastos(m: Moto): [string, number][] {
  const por = new Map<string, number>();
  for (const [, fecha, , , euros] of m.historial) if (euros) por.set(fecha.slice(0, 4), (por.get(fecha.slice(0, 4)) ?? 0) + euros);
  return [...por].map(([a, n]): [string, number] => [a, Math.round(n * 100) / 100]).sort((a, b) => (a[0] < b[0] ? 1 : -1));
}
/** «45», «45,50 €»; null si no es un precio */
export function leerEuros(texto: string): number | null {
  const s = texto.trim().replace(/\s*(€|euros?)$/i, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
  return esEuros(n) ? n : null;
}
export const euros = (n: number) => {
  const [e, c] = n.toFixed(2).split('.');
  return `${miles(Number(e))}${c === '00' ? '' : `,${c}`}\u00a0€`;
};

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

export function estadoTarea(m: Moto, tarea: Tarea, hoy: string): EstadoTarea {
  const t = definicion(tarea);
  const base = { id: t.id, nombre: t.nombre, con: t.con, plural: Boolean(t.plural) };
  if (t.fecha) {
    const { vence } = tarea;
    if (!vence) return { ...base, nivel: 'sin-datos', texto: t.fecha.falta };
    const n = dias(hoy, vence);
    if (n < 0) return { ...base, nivel: 'toca', texto: `${t.fecha.pasado} ${fechaLarga(vence, hoy)}` };
    if (n === 0) return { ...base, nivel: 'toca', texto: t.fecha.hoy };
    const cuando = enDias(n);
    return { ...base, nivel: n <= 30 ? 'pronto' : 'bien', texto: cuando ? `${t.fecha.futuro} ${cuando}` : `${t.fecha.lejos} ${fechaLarga(vence, hoy)}` };
  }
  const cada = tarea;
  const ultimo = m.historial.find((h) => h[0] === t.id);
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
  return activas(m).map((t) => estadoTarea(m, t, hoy)).sort((a, b) => PESO[a.nivel] - PESO[b.nivel]);
}

const lista = new Intl.ListFormat('es', { type: 'conjunction' });
export function respuesta(todos: readonly EstadoTarea[]): { titular: string; detalle: string } {
  const de = (n: Nivel) => todos.filter((e) => e.nivel === n);
  if (!todos.length) return { titular: 'Sin tareas', detalle: 'Añade abajo lo que quieras llevar al día.' };
  const [toca, pronto, faltan] = [de('toca'), de('pronto'), de('sin-datos')];
  /** Con muchas, las tres primeras y cuántas más */
  const nombres = (es: EstadoTarea[]) => lista.format(es.length > 4 ? [...es.slice(0, 3).map((e) => e.con), `${es.length - 3} más`] : es.map((e) => e.con));
  const luego = pronto.length ? `Pronto, ${nombres(pronto)}.` : '';
  if (toca.length === 1) return { titular: `${toca[0].plural ? 'Tocan' : 'Toca'} ${toca[0].con}`, detalle: [`${toca[0].texto}.`, luego].filter(Boolean).join(' ') };
  if (toca.length) return { titular: `Tocan ${toca.length} cosas`, detalle: [`${nombres(toca).replace(/^./, (c) => c.toUpperCase())}.`, luego].filter(Boolean).join(' ') };
  if (pronto.length) return { titular: `Pronto, ${pronto[0].con}`, detalle: pronto.length === 1 ? `${pronto[0].texto}.` : `También ${nombres(pronto.slice(1))}.` };
  if (faltan.length === todos.length) return { titular: 'Falta lo último', detalle: 'Apunta cuándo hiciste cada cosa y te decimos cuándo toca la siguiente.' };
  return { titular: faltan.length ? 'Nada pendiente' : 'Todo al día', detalle: faltan.length ? `Falta apuntar ${nombres(faltan)}.` : 'No tienes nada pendiente.' };
}
