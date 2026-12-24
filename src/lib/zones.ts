import type { GustThresholds } from './rules.ts';
import { PROVINCIAS, ZONAS_ESPANA } from './zonas-espana.ts';

/**
 * Zonas disponibles: Barcelona y 16 municipios de alrededor (AREA, desde la 0.12.0) y las ciudades del resto
 * de España (0.43.0; zonas-espana.ts, que genera tools/generar-zonas.py). Al cambiar cualquiera, lanzar
 * tools/generar-nginx.ts: escribe la consulta de cada una en deploy/nginx.conf (un test comprueba que coinciden).
 */
export interface Zone {
  /** Su dirección (diademoto.com/<id>) y la de su previsión (/api/lluvia/<id>; Barcelona, /api/lluvia) */
  id: string;
  name: string;
  /** El centro del municipio, con dos decimales (~1 km; AROME HD tiene 1,5 km) */
  lat: number;
  lon: number;
  timezone: string;
  provincia: string;
  /** Código de la provincia (INE, dos cifras): los precios de Gasolineras se piden por provincia */
  prov: string;
  /** Habitantes (Padrón del INE): ordena el buscador */
  hab: number;
  /** Otros nombres por los que se busca: «Alacant», «Donostia» */
  alias?: string;
  /** Si llega AROME HD. Donde no (Andalucía salvo Córdoba y Linares, Cartagena, Lorca, Canarias, Ceuta y Melilla), solo best_match */
  arome: boolean;
  /**
   * Umbrales de rachas propios, si los de THRESHOLDS no le sirven.
   * - Medido con tools/comparar-zonas.py (un año, una estación de Meteocat por zona): en Terrassa (YK),
   *   Mollet (Parets, XG) y Martorell/Rubí (Castellbisbal, XC) AROME HD da rachas más flojas de las medidas y
   *   con 50/65 solo detectaba el 61-66 % de las horas con rachas de 40 o más. Con 45/60 detecta el 79-85 %.
   * - En el resto de España (0.45.0), un año por días contra AEMET (tools/comparar-espana.py). Con AROME HD, 45/60
   *   avisa el 74 % de los días con rachas de 40 o más (con 50/65, el 58 %). Sin AROME HD, 40/55 avisa el 71 % (con
   *   45/60, el 57 %). A cambio, 1 de cada 3 avisos es de balde (antes, 1 de cada 4). Decidido por el usuario.
   */
  gusts?: GustThresholds;
}

const MADRID = 'Europe/Madrid';
const CANARIAS = 'Atlantic/Canary';
const WINDY: GustThresholds = { gustKmh: 45, strongGustKmh: 60 };
const WINDY_SIN_AROME: GustThresholds = { gustKmh: 40, strongGustKmh: 55 };

/** Barcelona y alrededores, con las coordenadas, los `id` y los umbrales de siempre. `ine`: código del municipio */
const AREA: (Pick<Zone, 'id' | 'name' | 'lat' | 'lon' | 'hab' | 'gusts'> & { ine: string })[] = [
  { id: 'barcelona', name: 'Barcelona', lat: 41.39, lon: 2.17, ine: '08019', hab: 1729553 },
  { id: 'hospitalet', name: "L'Hospitalet", lat: 41.36, lon: 2.1, ine: '08101', hab: 298535 },
  { id: 'badalona', name: 'Badalona', lat: 41.45, lon: 2.25, ine: '08015', hab: 233943 },
  { id: 'santa-coloma', name: 'Santa Coloma', lat: 41.45, lon: 2.21, ine: '08245', hab: 123662 },
  { id: 'cornella', name: 'Cornellà', lat: 41.36, lon: 2.07, ine: '08073', hab: 93625 },
  { id: 'sant-boi', name: 'Sant Boi', lat: 41.34, lon: 2.04, ine: '08200', hab: 86380 },
  { id: 'el-prat', name: 'El Prat', lat: 41.33, lon: 2.1, ine: '08169', hab: 66860 },
  { id: 'castelldefels', name: 'Castelldefels', lat: 41.28, lon: 1.98, ine: '08056', hab: 70230 },
  { id: 'molins-de-rei', name: 'Molins de Rei', lat: 41.41, lon: 2.02, ine: '08123', hab: 27698 },
  { id: 'sant-cugat', name: 'Sant Cugat', lat: 41.47, lon: 2.08, ine: '08205', hab: 98727 },
  { id: 'rubi', name: 'Rubí', lat: 41.49, lon: 2.03, ine: '08184', hab: 83754, gusts: WINDY },
  { id: 'martorell', name: 'Martorell', lat: 41.47, lon: 1.93, ine: '08114', hab: 29551, gusts: WINDY },
  { id: 'sabadell', name: 'Sabadell', lat: 41.55, lon: 2.11, ine: '08187', hab: 228476 },
  { id: 'terrassa', name: 'Terrassa', lat: 41.56, lon: 2.01, ine: '08279', hab: 235996, gusts: WINDY },
  { id: 'mollet', name: 'Mollet', lat: 41.54, lon: 2.21, ine: '08124', hab: 53465, gusts: WINDY },
  { id: 'granollers', name: 'Granollers', lat: 41.61, lon: 2.29, ine: '08096', hab: 66720 },
  { id: 'mataro', name: 'Mataró', lat: 41.54, lon: 2.44, ine: '08121', hab: 132768 },
];

/**
 * Las 17 de Barcelona y alrededores: las únicas con camino entre ellas para Gasolineras
 * aunque estén a más de 30 km (public/caminos), con caché de 15 min y con el paisaje de Collserola. Lo demás funciona en todas (0.44.0).
 */
export const ZONAS_AREA: readonly Zone[] = AREA.map(({ ine, ...z }) => ({ ...z, timezone: MADRID, provincia: PROVINCIAS[ine.slice(0, 2)], prov: ine.slice(0, 2), arome: true }));

export const ZONES: readonly Zone[] = [
  ...ZONAS_AREA,
  ...ZONAS_ESPANA.map(([id, name, prov, lat, lon, hab, arome, alias]) => ({
    id,
    name,
    lat,
    lon,
    timezone: prov === '35' || prov === '38' ? CANARIAS : MADRID,
    provincia: PROVINCIAS[prov],
    prov,
    hab,
    alias,
    arome: arome === 1,
    gusts: arome ? WINDY : WINDY_SIN_AROME,
  })),
];

export const DEFAULT_ZONE = ZONES[0];

const CATALUNA = ['Barcelona', 'Girona', 'Lleida', 'Tarragona'];
/** Donde llegan los precios de Gasolineras y desde donde se va a las rutas del finde */
export const ZONAS_CATALUNA: readonly Zone[] = ZONES.filter((z) => CATALUNA.includes(z.provincia));

const POR_ID = new Map(ZONES.map((z) => [z.id, z]));
export function zoneById(id: string | null | undefined): Zone | undefined {
  return POR_ID.get(id ?? '');
}

/** La hora de una ciudad: en Canarias, una menos. Si no existe, la de Barcelona */
export const horarioDe = (id: string | null | undefined): string => (zoneById(id) ?? DEFAULT_ZONE).timezone;

type Lugar = Pick<Zone, 'lat' | 'lon'>;
/** Km en línea recta */
export function kmEntre(a: Lugar, b: Lugar): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const enArea = (id: string | null | undefined): boolean => ZONAS_AREA.some((z) => z.id === id);
export const enCataluna = (id: string | null | undefined): boolean => ZONAS_CATALUNA.some((z) => z.id === id);

/** Página de la zona. /lluvia es la de «tu zona» (la guardada) y no se comparte: cada uno vería la suya */
export function zonePath(zone: Zone): string {
  return `/${zone.id}`;
}

/** Previsión de la zona en nuestro servidor (nginx con caché). Barcelona, en la de siempre */
export function zoneApiPath(zone: Zone): string {
  return zone === DEFAULT_ZONE ? '/api/lluvia' : `/api/lluvia/${zone.id}`;
}

/** En orden alfabético para un desplegable, con Barcelona la primera si está */
export function zonesForPicker(zonas: readonly Zone[]): Zone[] {
  const rest = zonas.filter((z) => z !== DEFAULT_ZONE).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return zonas.includes(DEFAULT_ZONE) ? [DEFAULT_ZONE, ...rest] : rest;
}
