/**
 * Gasolineras (0.33.0): la más barata en tu trayecto, cerca de una zona o en una ruta del finde.
 *
 * Los precios son los oficiales del Ministerio (los que cada gasolinera está obligada a comunicar).
 * Los descarga y resume el contenedor motobrief-gasolineras (api/gasolineras.ts) y nginx los da por
 * provincias en GASOLINERAS_API/NN (toda España, 0.46.0; hasta la 0.45.0, Cataluña entera). El navegador
 * pide las que necesita y busca él: el servidor sabe la provincia, no el sitio.
 */
import { savedAt } from './api.ts';
import { enArea, kmEntre, ZONES, type Zone } from './zones.ts';

export const GASOLINERAS_API = '/api/gasolineras';
/** Lo elegido (qué gasolina y dónde), solo en este navegador */
export const GASOLINA_KEY = 'dm-gasolina';
/** Lo que se reposta en una moto: para decir cuánto se ahorra */
export const LITROS = 10;
/** Hasta dónde se busca, en km y en línea recta */
export const RADIO = { trayecto: 1, zona: 5, ruta: 2 } as const;
export const MAXIMO = 10;
/** Entre ciudades a esta distancia (km en línea recta) o menos hay camino en public/caminos; más lejos, se busca cerca de las dos */
export const MAX_CAMINO_KM = 30;
/** Se va por mar */
export const SIN_CARRETERA: readonly string[] = ['ceuta', 'melilla'];

export type Tipo = '95' | '98';
export const TIPOS: readonly Tipo[] = ['95', '98'];
export type Punto = readonly [number, number];

/** Una gasolinera, como viaja: [marca, dirección, municipio, lat, lon, horario, precio 95, precio 98] */
export type Fila = [string, string, string, number, number, string, number | null, number | null];
export interface Respuesta {
  /** Cuándo se descargaron del Ministerio (ms) */
  actualizado: number;
  estaciones: Fila[];
}

// ---- Del Ministerio a lo nuestro (lo usa la API) ----

const numero = (s: unknown): number | null => {
  const n = typeof s === 'string' && s.trim() ? Number(s.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : null;
};
/** Fuera de esto es un error al teclear, no un chollo */
const precio = (s: unknown): number | null => {
  const n = numero(s);
  return n !== null && n >= 0.7 && n <= 3.5 ? n : null;
};

const SIGLAS = new Set(['BP', 'Q8', 'GM', 'S/N', 'II', 'III', 'IV', 'VI', 'VII', 'SL', 'SA', 'CP', 'N', 'C', 'AP', 'B', 'BV', 'GP', 'TV', 'TF', 'GC', 'CV', 'CM', 'EX', 'PM', 'MU']);
const PEQUENAS = new Set(['de', 'del', 'la', 'las', 'el', 'els', 'les', 'los', 'i', 'y', 'en', 'a', 'al', 'dels', 'da', 'do']);
/** "CALLE HOSTAL DEL PI, 3" -> "Calle Hostal del Pi, 3"; lo que ya viene en minúsculas, igual */
export function bonito(s: string): string {
  // «METGE DE, 12» (Metge, carrer de) y comas repetidas
  const limpio = s.replace(/\s+/g, ' ').replace(/ DE(?=,|$)/, '').replace(/,(\s*,)+/g, ',').trim();
  if (/[a-zà-ú]/.test(limpio)) return limpio;
  return limpio
    .split(' ')
    .map((p, i) => {
      if (SIGLAS.has(p.replace(/[.,]/g, '')) || /\d/.test(p)) return p;
      const m = p.toLocaleLowerCase('es');
      if (/^km\.?$/.test(m)) return 'km';
      if (i > 0 && PEQUENAS.has(m)) return m;
      // «d'En», «l'Alzina»: la mayúscula va después del apóstrofo
      const [, articulo = '', resto] = m.match(/^([dl]['’](?=.))?(.*)$/)!;
      const nombre = resto.replace(/(^|[-(./])([a-zà-ú])/g, (_, a: string, b: string) => a + b.toLocaleUpperCase('es'));
      return (i === 0 ? articulo.toLocaleUpperCase('es') : articulo) + nombre;
    })
    .join(' ');
}
/** "Hospitalet de Llobregat (L')" -> "L'Hospitalet de Llobregat"; "Bruc (El)" -> "El Bruc" */
export function municipio(s: string): string {
  const m = s.trim().match(/^(.+?) \((L'|El|La|Els|Les|Es|Sa|Ses|Los|Las|A|O|As|Os)\)$/i);
  return m ? `${m[2]}${m[2].endsWith("'") ? '' : ' '}${m[1]}` : bonito(s);
}

/** Una gasolinera del Ministerio, resumida; null si no sirve (sin gasolina, solo para socios, datos imposibles) */
function resumirUna(e: Record<string, unknown>): Fila | null {
  // «P»: abierta al público (las restringidas son de cooperativas y empresas)
  if (e['Tipo Venta'] !== 'P') return null;
  const [lat, lon] = [numero(e['Latitud']), numero(e['Longitud (WGS84)'])];
  const [p95, p98] = [precio(e['Precio Gasolina 95 E5']), precio(e['Precio Gasolina 98 E5'])];
  if (lat === null || lon === null || (p95 === null && p98 === null)) return null;
  // España y poco más: unas coordenadas a cero o cambiadas no salen
  if (lat < 27.5 || lat > 44 || lon < -18.3 || lon > 4.5) return null;
  const texto = (k: string) => String(e[k] ?? '').slice(0, 120);
  return [bonito(texto('Rótulo')) || 'Gasolinera', bonito(texto('Dirección')), municipio(texto('Municipio')), Number(lat.toFixed(4)), Number(lon.toFixed(4)), texto('Horario').trim(), p95, p98];
}

/** Lo del Ministerio, resumido y por provincia. Lanza si no tiene buena pinta: mejor los precios de antes */
export function resumir(raw: unknown): Map<string, Fila[]> {
  const r = raw as { ResultadoConsulta?: unknown; ListaEESSPrecio?: unknown } | null;
  if (!r || r.ResultadoConsulta !== 'OK' || !Array.isArray(r.ListaEESSPrecio)) throw new Error('Respuesta del Ministerio con formato inesperado');
  const res = new Map<string, Fila[]>();
  for (const e of r.ListaEESSPrecio as Record<string, unknown>[]) {
    const prov = String(e['IDProvincia'] ?? '');
    const f = /^\d\d$/.test(prov) ? resumirUna(e) : null;
    if (!f) continue;
    const filas = res.get(prov);
    if (filas) filas.push(f);
    else res.set(prov, [f]);
  }
  return res;
}

/**
 * Las de una provincia y, además, las de otra que estén cerca de una de sus ciudades (hasta RADIO.zona): así,
 * para buscar cerca de una ciudad basta con pedir la suya, aunque esté junto a la raya.
 */
export function conVecinas(porProvincia: ReadonlyMap<string, readonly Fila[]>, prov: string): Fila[] {
  const propias = porProvincia.get(prov) ?? [];
  const ciudades = ZONES.filter((z) => z.prov === prov);
  const vecinas = [...porProvincia].filter(([p]) => p !== prov).flatMap(([, filas]) => filas.filter((f) => ciudades.some((z) => Math.abs(f[3] - z.lat) < 0.1 && kmEntre(z, { lat: f[3], lon: f[4] }) <= RADIO.zona + 0.1)));
  return [...propias, ...vecinas];
}

// ---- Horario ----

const DIAS = 'LMXJVSD';
/** Minutos desde el lunes a las 0:00 en que abre y cierra; null: no se entiende */
export function tramos(horario: string): [number, number][] | null {
  const res: [number, number][] = [];
  const partes = horario.split(';').map((p) => p.trim()).filter(Boolean);
  // «L: 24H» a secas: 40 gasolineras de Cataluña dicen abrir solo los lunes. Es un descuido al rellenarlo
  if (!partes.length || (partes.length === 1 && /^L:/.test(partes[0]))) return null;
  for (const parte of partes) {
    const m = parte.match(/^([LMXJVSD])(?:-([LMXJVSD]))?:\s*(.+)$/);
    if (!m) return null;
    const [de, a] = [DIAS.indexOf(m[1]), DIAS.indexOf(m[2] ?? m[1])];
    if (a < de) return null;
    for (const rato of m[3].split(' y ')) {
      const h = rato === '24H' ? ['', '0', '00', '24', '00'] : rato.trim().match(/^(\d{1,2}):(\d\d)-(\d{1,2}):(\d\d)$/);
      if (!h) return null;
      const abre = Number(h[1]) * 60 + Number(h[2]);
      let cierra = Number(h[3]) * 60 + Number(h[4]);
      if (cierra % 60 === 59) cierra++; // «23:59» es medianoche
      if (cierra <= abre) cierra += 24 * 60; // cierra pasada la medianoche
      for (let d = de; d <= a; d++) res.push([d * 1440 + abre, d * 1440 + cierra]);
    }
  }
  return res;
}

export type Apertura = { abierta: true; texto: string } | { abierta: false; texto: string } | { abierta: null; texto: string };
const SEMANA = 7 * 1440;
const reloj = (min: number) => `${Math.floor((min % 1440) / 60)}:${String(min % 60).padStart(2, '0')}`;
const las = (min: number) => `${Math.floor((min % 1440) / 60) === 1 ? 'la' : 'las'} ${reloj(min)}`;

/** `ahora`: "2026-12-22T13:05", hora de aquí */
export function apertura(horario: string, ahora: string): Apertura {
  const ts = tramos(horario);
  if (!ts) return { abierta: null, texto: 'Horario sin confirmar' };
  const dia = (new Date(`${ahora.slice(0, 10)}T12:00:00Z`).getUTCDay() + 6) % 7;
  const t = dia * 1440 + Number(ahora.slice(11, 13)) * 60 + Number(ahora.slice(14, 16));
  // También la semana de antes: el domingo por la noche puede seguir abierta el lunes
  const todos = ts.flatMap(([a, b]) => [[a - SEMANA, b - SEMANA], [a, b], [a + SEMANA, b + SEMANA]]).sort((x, y) => x[0] - y[0]);
  let fin = t;
  for (const [a, b] of todos) if (a <= fin && b > fin) fin = b;
  if (fin > t) return { abierta: true, texto: fin - t >= 2 * 1440 ? 'Abierta 24 h' : `Abierta hasta ${las(fin)}` };
  const prox = todos.find(([a]) => a > t);
  if (!prox) return { abierta: false, texto: 'Cerrada' };
  const dias = Math.floor(prox[0] / 1440) - dia;
  const cuando = dias === 0 ? '' : dias === 1 ? ' mañana' : ` el ${['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'][(((dia + dias) % 7) + 7) % 7]}`;
  return { abierta: false, texto: `Cerrada, abre${cuando} a ${las(prox[0])}` };
}

// ---- Dónde ----

/** Lo elegido en la página: «trayecto», «zona:sabadell» o «ruta:montseny» */
export type Donde = string;
export interface Ajustes {
  tipo: Tipo;
  donde: Donde | null;
}
export function leerAjustes(raw: string | null | undefined, vale: (donde: string) => boolean): Ajustes {
  try {
    const { tipo, donde } = JSON.parse(raw ?? '') as Record<string, unknown>;
    return { tipo: tipo === '98' ? '98' : '95', donde: typeof donde === 'string' && vale(donde) ? donde : null };
  } catch {
    return { tipo: '95', donde: null };
  }
}

/** Un camino de public/caminos o de caminos-rutas.json: por dónde pasa y qué provincias tienen gasolineras al lado */
export interface Camino {
  p: readonly string[];
  c: readonly Punto[];
}
/** En qué archivo está el camino entre dos ciudades y cómo se llama (se guarda un solo sentido); null: no hay */
export function dondeCamino(a: Zone, b: Zone): { archivo: string; clave: string } | null {
  if (a.id === b.id || SIN_CARRETERA.includes(a.id) || SIN_CARRETERA.includes(b.id)) return null;
  if (!(enArea(a.id) && enArea(b.id)) && kmEntre(a, b) > MAX_CAMINO_KM) return null;
  const [x, y] = ZONES.indexOf(a) < ZONES.indexOf(b) ? [a, b] : [b, a];
  return { archivo: `/caminos/${x.prov}.json`, clave: `${x.id}_${y.id}` };
}

const KM = 111.195;
/** Km en línea recta de un punto a un camino (o a un solo punto) */
export function distancia(p: Punto, camino: readonly Punto[]): number {
  const f = Math.cos((p[0] * Math.PI) / 180);
  let menor = Infinity;
  for (let i = 0; i < Math.max(1, camino.length - 1); i++) {
    const [a, b] = [camino[i], camino[i + 1] ?? camino[i]];
    const [ax, ay, bx, by] = [(a[1] - p[1]) * f * KM, (a[0] - p[0]) * KM, (b[1] - p[1]) * f * KM, (b[0] - p[0]) * KM];
    const [dx, dy] = [bx - ax, by - ay];
    const L = dx * dx + dy * dy;
    const u = L ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / L)) : 0;
    menor = Math.min(menor, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return menor;
}

export interface Gasolinera {
  marca: string;
  direccion: string;
  municipio: string;
  lat: number;
  lon: number;
  precio: number;
  km: number;
  /** De qué camino o sitio de los buscados está más cerca (su número) */
  cual: number;
  apertura: Apertura;
}
export interface Busqueda {
  /** De la más barata a la más cara; a igual precio, la más cercana */
  lista: Gasolinera[];
  /** Precio normal: el del medio de todas las del sitio, abiertas o no */
  normal: number | null;
  total: number;
}

/** `sitios`: un camino, o los puntos cerca de los que se busca (cada uno, un camino de un solo punto) */
export function buscar(filas: readonly Fila[], sitios: readonly (readonly Punto[])[], radio: number, tipo: Tipo, ahora: string, soloAbiertas: boolean): Busqueda {
  const todas: Gasolinera[] = [];
  for (const [marca, direccion, muni, lat, lon, horario, p95, p98] of filas) {
    const p = tipo === '95' ? p95 : p98;
    if (p === null) continue;
    const kms = sitios.map((c) => distancia([lat, lon], c));
    const km = Math.min(...kms);
    if (km > radio) continue;
    todas.push({ marca, direccion, municipio: muni, lat, lon, precio: p, km, cual: kms.indexOf(km), apertura: apertura(horario, ahora) });
  }
  todas.sort((a, b) => a.precio - b.precio || a.km - b.km);
  const normal = todas.length ? todas[Math.floor((todas.length - 1) / 2)].precio : null;
  return { lista: soloAbiertas ? todas.filter((g) => g.apertura.abierta) : todas, normal, total: todas.length };
}

// ---- Textos ----

/** 1.199 -> «1,199 €» (con espacio duro) */
export const euros = (n: number, decimales = 3) => `${n.toFixed(decimales).replace('.', ',')} €`;
/** 0.23 -> «200 m»; 1.84 -> «1,8 km» */
export function lejos(km: number): string {
  if (km < 0.95) return `${Math.max(1, Math.round(km * 10)) * 100} m`;
  return `${km.toFixed(1).replace('.', ',').replace(',0', '')} km`;
}
/** «En 10 litros, 3,00 € menos que en una normal (1,499 €).» Vacío si no compensa decirlo */
export function ahorro(g: Gasolinera, normal: number | null): string {
  const menos = normal === null ? 0 : (normal - g.precio) * LITROS;
  return menos >= 0.2 ? `En ${LITROS} litros, ${euros(menos, 2)} menos que en una de precio normal (${euros(normal!)}).` : '';
}
export const enMapa = (g: Pick<Gasolinera, 'lat' | 'lon'>) => `https://www.google.com/maps/dir/?api=1&destination=${g.lat},${g.lon}`;

// ---- En el navegador ----

export function leerRespuesta(raw: unknown): Respuesta {
  const r = raw as Partial<Respuesta> | null;
  if (!r || typeof r.actualizado !== 'number' || !Array.isArray(r.estaciones) || !r.estaciones.length) throw new Error('Respuesta de gasolineras con formato inesperado');
  return r as Respuesta;
}
/** Las de varias provincias juntas, sin repetir las que vienen en dos; la hora, la de los precios más viejos */
export function juntar(rs: readonly Respuesta[]): Respuesta {
  const vistas = new Map<string, Fila>();
  for (const r of rs) for (const f of r.estaciones) vistas.set(`${f[3]},${f[4]},${f[0]}`, f);
  return { actualizado: Math.min(...rs.map((r) => r.actualizado)), estaciones: [...vistas.values()] };
}
async function pedir(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} ha respondido ${res.status}`);
  return res;
}
/** `deCopia`: alguna es la guardada por el service worker (sin conexión) */
export async function pedirGasolineras(provincias: readonly string[]): Promise<Respuesta & { deCopia: boolean }> {
  const rs = await Promise.all(
    provincias.map(async (p) => {
      const res = await pedir(`${GASOLINERAS_API}/${p}`);
      return { ...leerRespuesta(await res.json()), deCopia: savedAt(res.headers) !== null };
    }),
  );
  return { ...juntar(rs), deCopia: rs.some((r) => r.deCopia) };
}
/** El camino entre dos ciudades, o null si no hay */
export async function pedirCamino(a: Zone, b: Zone): Promise<Camino | null> {
  const donde = dondeCamino(a, b);
  if (!donde) return null;
  const caminos = (await (await pedir(donde.archivo)).json()) as Record<string, Camino>;
  return caminos[donde.clave] ?? null;
}
