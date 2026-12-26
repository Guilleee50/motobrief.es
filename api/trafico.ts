/**
 * Estado de la carretera en las rutas (0.50.0) y en los trayectos entre ciudades (0.51.0): contenedor motobrief-trafico.
 *
 * De los trayectos, /trafico/NN: todos los pares de ciudades que empiezan en esa provincia, con sus avisos. Así el
 * servidor nunca sabe cuál es el tuyo: lo escoge el navegador (claveTrayecto en src/lib/trafico.ts).
 *
 * Cada 5 min descarga las incidencias de la DGT (toda España menos Cataluña y el País Vasco; DATEX II, 2,5 MB) y las del
 * Servei Català de Trànsit (Cataluña; GML, 100 KB), se queda con las que tocan una de las rutas de Ruta del finde y las
 * tiene en memoria para nginx en /trafico/rutas (puerto 8081, solo en la red interna). La misma respuesta para todos:
 * de quien visita no sabe nada. Sin base de datos. Lo único que sale a Internet: DGT, SCT y Ajuntament.
 *
 * Cuándo una incidencia está en una ruta (enRuta): es la misma carretera y toca el trozo por el que pasa la ruta
 * (carreteras-rutas.json, de tools/generar-carreteras.py). Así una obra en la autovía que cruza no cuenta.
 *
 * Desde la 0.55.0, también el estado de la Ronda de Dalt por tramos (Ajuntament de Barcelona, 13 KB), que va con sus
 * avisos de Trànsit dentro de /trafico/NN en Barcelona y donde haga falta (src/lib/ronda.ts).
 *
 * Si una fuente falla, se siguen dando sus avisos de antes con su hora, y la página deja de enseñarlos cuando son viejos
 * (VIEJO_MS). Cada fuente va por separado.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { CERCA_KM, fuenteDe, fuenteProv, NIVELES, VIEJO_MS, type Aviso, type CaminoTrafico, type Fuente, type Nivel, type Sentido, type Trafico, type TraficoProvincia } from '../src/lib/trafico.ts';
import { CORTE_NOCHE, paresRonda, SALIDAS, TRAMOS, VIA_RONDA, type AvisoRonda, type EstadoRonda } from '../src/lib/ronda.ts';
import { ZONES } from '../src/lib/zones.ts';
import { rutaPorId, type Ruta } from '../src/lib/rutas.ts';

export const DGT = 'https://nap.dgt.es/datex2/v3/dgt/SituationPublication/datex2_v37.xml';
export const SCT = 'https://www.gencat.cat/transit/opendata/incidenciesGML.xml';
/** Estado de los 534 tramos de Barcelona: «tramo#AAAAMMDDHHMMSS#estado#previsto» por línea, con la hora de allí */
export const BCN = 'https://www.bcn.cat/transit/dades/dadestrams.dat';
/** Con muchas menos (la DGT suele tener más de 500 y el SCT más de 100), ha venido a medias */
export const MINIMO: Record<Fuente, number> = { dgt: 100, sct: 5 };
const CADA_MS = 5 * 60_000;
const MAX_BYTES = 30_000_000;
/** A esta distancia (km) de la ruta como mucho; en los trozos sin nombre de carretera, mucho menos */
const CERCA = 0.5;
const CERCA_SIN_NOMBRE = 0.1;

type P = readonly [number, number];
export interface Trozo {
  /** '' si OpenStreetMap no le pone nombre */
  via: string;
  puntos: P[];
}
export interface Incidencia extends Aviso {
  /** Uno, o los dos extremos del tramo: en la DGT, primero donde acaba y luego donde empieza, en el sentido de la marcha */
  puntos: P[];
  municipios: string[];
  pks: number[];
  /** De los km de menos a más (1), al revés (-1) o los dos (0) */
  sentido: number;
}

// ── Leer ──

const entidades: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const limpio = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (t, e: string) => (e[0] === '#' ? String.fromCodePoint(Number(e[1].toLowerCase() === 'x' ? `0${e.slice(1)}` : e.slice(1)) || 32) : (entidades[e] ?? t))).trim();
/** Lo que hay en cada <x:etiqueta>, en orden (solo texto) */
const todos = (xml: string, etiqueta: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${etiqueta}(?:\\s[^>]*)?>([^<]*)</`, 'g'))].map((m) => limpio(m[1])).filter(Boolean);

const CAUSA: Record<string, string> = {
  snowfall: 'por nieve', frost: 'por hielo', ice: 'por hielo', blackIce: 'por hielo', rockfalls: 'por desprendimientos', landslips: 'por desprendimientos',
  flooding: 'por inundación', roadworks: 'por obras', damagedRoadSurface: 'por daños en la calzada', accident: 'por un accidente',
};
/** Vehículos a los que se refiere que nos importan; sin decirlo, todos */
const NOSOTROS = ['anyVehicle', 'motorcycle'];

/** Una situación de la DGT: el aviso, o null si no es cosa de una moto */
export function leerRegistro(xml: string, ahora: number): Incidencia | null {
  const uno = (e: string) => todos(xml, e)[0] ?? '';
  const via = uno('roadName');
  const lat = todos(xml, 'latitude').map(Number);
  const lon = todos(xml, 'longitude').map(Number);
  if (!via || !lat.length || lat.length !== lon.length || [...lat, ...lon].some((x) => !Number.isFinite(x))) return null;
  const vehiculos = todos(xml, 'vehicleType');
  if (vehiculos.length && !vehiculos.some((v) => NOSOTROS.includes(v))) return null;
  // Solo para los que midan o pesen más que tanto: una moto pasa
  if (/<(?:\w+:)?(?:widthCharacteristic|heightCharacteristic|lengthCharacteristic|grossWeightCharacteristic|heaviestAxleWeightCharacteristic)\b/.test(xml)) return null;
  const desde = uno('overallStartTime');
  if (Date.parse(desde) > ahora || Date.parse(uno('overallEndTime')) < ahora) return null;

  const gestion = todos(xml, 'roadOrCarriagewayOrLaneManagementType');
  const g = (x: string) => gestion.includes(x);
  const detalles = ['poorEnvironmentType', 'environmentalObstructionType', 'infrastructureDamageType', 'accidentType', 'roadMaintenanceType'].flatMap((t) => todos(xml, t));
  const porque = detalles.map((d) => CAUSA[d]).find(Boolean) ?? '';
  const frio = detalles.find((d) => ['snowfall', 'frost', 'ice', 'blackIce'].includes(d));
  const gravedad = uno('severity');
  const entera = todos(xml, 'laneUsage').every((l) => l === 'allLanesCompleteCarriageway') && todos(xml, 'carriageway').every((c) => !/SlipRoad|connecting|service/i.test(c));
  const ambos = !/^(positive|negative)$/.test(uno('tpegDirectionRoad'));

  let nivel: Nivel;
  let texto: string;
  if (/winterEquipmentManagementType/.test(xml)) [nivel, texto] = ['corte', 'Cadenas obligatorias por nieve'];
  else if (entera && (g('roadClosed') || (g('carriagewayClosures') && ambos))) [nivel, texto] = ['corte', `Cortada ${porque}`];
  else if (entera && g('carriagewayClosures')) [nivel, texto] = ['pega', `Cortada en un sentido ${porque}`];
  else if (frio) [nivel, texto] = ['ojo', frio === 'snowfall' ? (gravedad === 'high' || gravedad === 'highest' ? 'Mucha nieve en la calzada' : 'Nieve en la calzada') : 'Hielo en la calzada'];
  else if (detalles.includes('snowploughsInUse')) [nivel, texto] = ['ojo', 'Quitanieves trabajando'];
  else if (g('intermittentShortTermClosures')) [nivel, texto] = ['pega', `Cortes breves ${porque}`];
  else if (g('singleAlternateLineTraffic')) [nivel, texto] = ['pega', `Paso alternativo ${porque}`];
  else if (detalles.some((d) => ['rockfalls', 'landslips'].includes(d))) [nivel, texto] = ['pega', 'Desprendimientos'];
  else if (detalles.includes('flooding')) [nivel, texto] = ['pega', 'Agua en la calzada'];
  else if (detalles.includes('damagedRoadSurface') || uno('nonWeatherRelatedRoadConditionType')) [nivel, texto] = ['pega', 'Firme en mal estado'];
  else if (detalles.includes('fog')) [nivel, texto] = ['pega', 'Niebla'];
  else if (detalles.includes('accident')) [nivel, texto] = ['pega', 'Accidente'];
  else if (todos(xml, 'abnormalTrafficType').some((x) => /^(slow|queuing|stationary)/.test(x))) [nivel, texto] = ['pega', 'Retenciones'];
  else if (detalles.includes('roadworks')) [nivel, texto] = ['obras', g('laneClosures') ? 'Obras, con un carril cortado' : 'Obras'];
  else return null; // averías de un momento, carriles especiales, velocidades
  return {
    nivel, texto: texto.trim(), via, lugar: '', desde: desde || null,
    puntos: lat.map((a, i): P => [a, lon[i]]),
    municipios: [...new Set(todos(xml, 'municipality'))],
    sentido: { positive: 1, negative: -1 }[uno('tpegDirectionRoad')] ?? 0,
    pks: todos(xml, 'kilometerPoint').map(Number).filter(Number.isFinite),
  };
}

/** Cuándo se ha publicado y lo que nos importa de lo que manda la DGT */
export function leerDgt(xml: string, ahora: number): { el: number; total: number; incidencias: Incidencia[] } {
  const el = Date.parse(todos(xml.slice(0, 5000), 'publicationTime')[0] ?? '');
  const registros = [...xml.matchAll(/<(?:\w+:)?situationRecord\s[\s\S]*?<\/(?:\w+:)?situationRecord>/g)].map((m) => m[0]);
  if (!Number.isFinite(el)) throw new Error('DGT: sin fecha de publicación');
  return { el: Math.min(el, ahora), total: registros.length, incidencias: registros.flatMap((r) => leerRegistro(r, ahora) ?? []) };
}

const CAUSA_SCT: [RegExp, string][] = [
  [/neu/i, 'por nieve'], [/gel|glaç/i, 'por hielo'], [/despreniment|esllavissada|talús/i, 'por desprendimientos'], [/inund/i, 'por inundación'], [/accident/i, 'por un accidente'],
];
/** El Servei Català de Trànsit: en catalán y con un solo punto por incidencia. No dice cuándo empezó: `data` es del último cambio */
export function leerSct(xml: string): { total: number; incidencias: Incidencia[] } {
  const filas = xml.split(/<gml:featureMember>/).slice(1);
  const incidencias = filas.flatMap((x): Incidencia[] => {
    const uno = (e: string) => todos(x, e)[0] ?? '';
    const [lon, lat] = (/<gml:coordinates[^>]*>([^<]*)</.exec(x)?.[1] ?? '').trim().split(/[\s,]+/).map(Number);
    const via = uno('carretera');
    if (!via || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const [que, causa, tipo] = [uno('descripcio'), uno('causa'), uno('descripcio_tipus')];
    const junto = `${que} ${causa} ${uno('cap_a')}`;
    const obras = /obres/i.test(tipo);
    const porque = CAUSA_SCT.find(([re]) => re.test(junto))?.[1] ?? (obras ? 'por obras' : '');
    let nivel: Nivel;
    let texto: string;
    if (/cadenes/i.test(junto) && !/cami|pesant/i.test(junto)) [nivel, texto] = ['corte', 'Cadenas obligatorias por nieve'];
    else if (/tallada|tancad/i.test(que)) [nivel, texto] = /^amb/i.test(uno('sentit')) || !uno('sentit') ? ['corte', `Cortada ${porque}`] : ['pega', `Cortada en un sentido ${porque}`];
    else if (obras && /tall total/i.test(junto) && /nocturn/i.test(junto) && !/di[üu]rn/i.test(junto)) [nivel, texto] = ['obras', CORTE_NOCHE];
    else if (/\bneu\b|nevad/i.test(junto)) [nivel, texto] = ['ojo', 'Nieve en la calzada'];
    else if (/\bgel\b|glaç/i.test(junto)) [nivel, texto] = ['ojo', 'Hielo en la calzada'];
    else if (/altern/i.test(junto)) [nivel, texto] = ['pega', `Paso alternativo ${porque}`];
    else if (/boira/i.test(junto)) [nivel, texto] = ['pega', 'Niebla'];
    else if (/accident/i.test(`${junto} ${tipo}`)) [nivel, texto] = ['pega', 'Accidente'];
    else if (/retenci|circulació (intensa|lenta|aturada)/i.test(`${junto} ${tipo}`)) [nivel, texto] = ['pega', 'Retenciones'];
    else if (/despreniment|esllavissada/i.test(junto)) [nivel, texto] = ['pega', 'Desprendimientos'];
    else if (/inund|aigua a la/i.test(junto)) [nivel, texto] = ['pega', 'Agua en la calzada'];
    else if (obras) [nivel, texto] = ['obras', 'Obras'];
    else return [];
    return [{ nivel, texto: texto.trim(), via, lugar: '', desde: null, puntos: [[lat, lon]], municipios: [], sentido: /^creix/i.test(uno('sentit')) ? 1 : /decreix/i.test(uno('sentit')) ? -1 : 0, pks: [uno('pk_inici'), uno('pk_fi')].filter(Boolean).map(Number).filter(Number.isFinite) }];
  });
  return { total: filas.length, incidencias };
}

// ── ¿Está en la ruta? ──

/** «A-136a», «A-136» y «a 136» son la misma: sin espacios ni guiones ni la letra pequeña del final (tramos viejos y sentidos) */
export const mismaVia = (v: string) => v.trim().replace(/(\d)\s*[a-zA-Z]$/, '$1').replace(/[\s-]/g, '').toUpperCase();

const km = (a: P, b: P) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos((a[0] * Math.PI) / 180));
/** Lo más cerca que pasa el trozo de un punto (km) y a qué altura del trozo (km desde el principio) */
function encaje(p: P, puntos: readonly P[]): { lejos: number; en: number; largo: number } {
  const f = Math.cos((p[0] * Math.PI) / 180);
  const xy = (q: P) => [(q[1] - p[1]) * 111.2 * f, (q[0] - p[0]) * 111.2];
  let lejos = Infinity;
  let en = 0;
  let largo = 0;
  for (let i = 1; i < puntos.length; i++) {
    const [ax, ay] = xy(puntos[i - 1]);
    const [bx, by] = xy(puntos[i]);
    const l = Math.hypot(bx - ax, by - ay);
    const u = l ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / l ** 2)) : 0;
    const d = Math.hypot(ax + u * (bx - ax), ay + u * (by - ay));
    if (d < lejos) [lejos, en] = [d, largo + u * l];
    largo += l;
  }
  return { lejos, en, largo };
}

export function enTrozo(i: Pick<Incidencia, 'via' | 'puntos'>, t: Trozo): boolean {
  if (!t.via) return i.puntos.every((p) => encaje(p, t.puntos).lejos <= CERCA_SIN_NOMBRE);
  if (mismaVia(i.via) !== mismaVia(t.via)) return false;
  const e = i.puntos.map((p) => encaje(p, t.puntos));
  const dentro = e.map((x) => x.lejos <= CERCA);
  if (i.puntos.length < 2) return dentro[0];
  if (dentro.every(Boolean)) return true;
  const [a, b] = i.puntos;
  /** ¿Cae `p` entre los dos extremos del tramo cortado? */
  const enMedio = (p: P) => km(a, p) + km(p, b) <= 1.25 * km(a, b);
  const puntas = [t.puntos[0], t.puntos[t.puntos.length - 1]];
  const cual = dentro.indexOf(true);
  // Empieza a mitad del trozo: hacia cualquier lado que siga, la ruta lo pisa
  if (cual >= 0 && e[cual].en > CERCA && e[cual].en < e[cual].largo - CERCA) return true;
  // Empieza en una punta, o ninguno está en el trozo: solo si lo cubre entero
  return puntas.every((p) => enMedio(p) || km(p, i.puntos[Math.max(cual, 0)]) <= CERCA) && enMedio(t.puntos[t.puntos.length >> 1]);
}

const UN_SENTIDO = 'Cortada en un sentido';
type Tramo = Incidencia & { de: number; a: number };
/** Un corte en cada sentido del mismo tramo: cortada del todo o, si son obras, a lo mejor solo a ratos (ver src/lib/trafico.ts) */
function juntaSentidos(xs: Tramo[]): Tramo[] {
  return xs.map((x) => {
    const enfrente = x.texto.startsWith(UN_SENTIDO) && xs.some((y) => y.texto.startsWith(UN_SENTIDO) && y.sentido === -x.sentido && mismaVia(y.via) === mismaVia(x.via) && y.de < x.a + 0.1 && y.a > x.de - 0.1);
    if (!enfrente) return x;
    return /por obras$/.test(x.texto)
      ? { ...x, sentido: 0, nivel: 'ojo', texto: 'Obras con cortes en los dos sentidos, quizá a ratos' }
      : { ...x, sentido: 0, nivel: 'corte', texto: x.texto.replace(UN_SENTIDO, 'Cortada') };
  });
}

type Hacia = Tramo & { rumbo: Sentido };
/** Junta los que se repiten en el mismo sitio (la DGT parte una obra en varias), y lo peor primero */
function agrupa(suyas: readonly Hacia[]): (Aviso & { rumbo: Sentido })[] {
  const juntas: (Hacia & { sitios: Set<string> })[] = [];
  for (const i of [...suyas].sort((x, y) => x.de - y.de)) {
    const otra = juntas.find((x) => x.nivel === i.nivel && x.texto === i.texto && x.rumbo === i.rumbo && mismaVia(x.via) === mismaVia(i.via) && (i.de <= x.a + 1 || !i.pks.length));
    if (!otra) {
      juntas.push({ ...i, sitios: new Set(i.municipios) });
      continue;
    }
    otra.a = Math.max(otra.a, i.a);
    i.municipios.forEach((m) => otra.sitios.add(m));
    if (i.desde && (!otra.desde || Date.parse(i.desde) < Date.parse(otra.desde))) otra.desde = i.desde;
  }
  return juntas
    .map((x) => {
      const [de, a] = [Math.round(x.de), Math.round(x.a)];
      const donde = x.pks.length ? (de === a ? `km ${de}` : `km ${de} a ${a}`) : '';
      return { nivel: x.nivel, via: x.via.replace(/(\d)[a-z]$/, '$1'), texto: x.texto, lugar: [[...x.sitios].sort().slice(0, 2).join(' y '), donde].filter(Boolean).join(', '), desde: x.desde, rumbo: x.rumbo };
    })
    .sort((x, y) => NIVELES.indexOf(x.nivel) - NIVELES.indexOf(y.nivel));
}
const conTramo = (i: Incidencia): Tramo => ({ ...i, de: Math.min(...i.pks), a: Math.max(...i.pks) });

/** Los de una ruta. Se puede hacer en los dos sentidos: no se dice en cuál */
export function avisosRuta(incidencias: readonly Incidencia[], trozos: readonly Trozo[]): Aviso[] {
  const suyas = incidencias.filter((i) => trozos.some((t) => enTrozo(i, t))).map(conTramo);
  return agrupa(juntaSentidos(suyas).map((i) => ({ ...i, rumbo: 0 }))).map(({ rumbo: _, ...a }) => a);
}

// ── ¿Está en el trayecto? ──

/** Hacia dónde afecta, según el sentido del camino. Solo se sabe con los dos extremos: la DGT los da; Trànsit, no */
export function rumbo(i: Pick<Incidencia, 'sentido' | 'puntos'>, t: Trozo): Sentido {
  if (!i.sentido || i.puntos.length !== 2) return 0;
  const [acaba, empieza] = i.puntos.map((p) => encaje(p, t.puntos).en);
  return Math.abs(acaba - empieza) < 0.05 ? 0 : acaba > empieza ? 1 : -1;
}
/** Cortada en un sentido, sabiendo cuál: para quien va hacia allí, cortada (si son obras, quizá a ratos) */
function enTuSentido(x: Hacia): Hacia {
  if (!x.rumbo || !x.texto.startsWith(UN_SENTIDO)) return x;
  return /por obras$/.test(x.texto) ? { ...x, nivel: 'ojo', texto: 'Cortada en tu sentido por obras, quizá a ratos' } : { ...x, nivel: 'corte', texto: x.texto.replace(UN_SENTIDO, 'Cortada en tu sentido') };
}

/** Las incidencias por carretera: con mil trayectos no se mira cada una contra todas */
export function porVia(incidencias: readonly Incidencia[]): Map<string, Tramo[]> {
  const res = new Map<string, Tramo[]>();
  for (const i of incidencias) {
    const k = mismaVia(i.via);
    const xs = res.get(k);
    if (xs) xs.push(conTramo(i));
    else res.set(k, [conTramo(i)]);
  }
  return res;
}
export function avisosTrayecto(vias: ReadonlyMap<string, Tramo[]>, trozos: readonly Trozo[]) {
  const suyas = new Map<Tramo, Sentido>();
  for (const t of trozos) for (const i of vias.get(mismaVia(t.via)) ?? []) if (!suyas.has(i) && enTrozo(i, t)) suyas.set(i, rumbo(i, t));
  // juntaSentidos deja sentido 0 en los cortados en los dos: su rumbo ya no cuenta
  const lista = [...suyas];
  return agrupa(juntaSentidos(lista.map(([i]) => i)).map((i, n) => enTuSentido({ ...i, rumbo: i.sentido ? lista[n][1] : 0 })));
}
/** Alrededor de una o dos ciudades (sin camino por carretera) */
function avisosCerca(incidencias: readonly Incidencia[], centros: readonly P[]) {
  const suyas = incidencias.filter((i) => centros.some((c) => i.puntos.some((p) => km(c, p) <= CERCA_KM))).map(conTramo);
  return agrupa(juntaSentidos(suyas).map((i) => ({ ...i, rumbo: 0 })));
}

/** Lo que hay en carreteras-trayectos.json de cada par */
export type Camino = { mar: 1 } | { km: number; v: string[]; f: Fuente[]; sin?: 1; t: [string, P[]][] };

/** Todo lo de cada provincia: los pares que empiezan en ella y los alrededores de sus ciudades */
export function resumenTrayectos(datos: Datos, caminos: Record<string, Camino>): Map<string, TraficoProvincia> {
  const res = new Map<string, TraficoProvincia>();
  const numeros = new Map<string, Map<string, number>>();
  const todas = (['dgt', 'sct'] as const).map((f) => ({ f, incidencias: datos[f]?.incidencias ?? [], vias: porVia(datos[f]?.incidencias ?? []) }));
  const zona = new Map(ZONES.map((z) => [z.id, z]));
  const mete = (clave: string, c: Omit<CaminoTrafico, 'a'>, buscar: (x: (typeof todas)[number]) => ReturnType<typeof agrupa>) => {
    const prov = zona.get(clave.split('_')[0])!.prov;
    if (!res.has(prov)) {
      res.set(prov, { fuentes: { dgt: datos.dgt?.el ?? null, sct: datos.sct?.el ?? null }, avisos: [], caminos: {} });
      numeros.set(prov, new Map());
    }
    const [r, ns] = [res.get(prov)!, numeros.get(prov)!];
    const suyos = todas.filter((x) => c.f.includes(x.f)).flatMap((x) => buscar(x).map(({ rumbo: sentido, ...a }) => ({ sentido, a: { ...a, fuente: x.f } })));
    suyos.sort((x, y) => NIVELES.indexOf(x.a.nivel) - NIVELES.indexOf(y.a.nivel));
    r.caminos[clave] = {
      ...c,
      a: suyos.map(({ sentido, a }) => {
        const k = JSON.stringify(a);
        if (!ns.has(k)) ns.set(k, r.avisos.push(a) - 1);
        return [ns.get(k)!, sentido];
      }),
    };
  };
  const alrededor = (ids: string[]) => {
    const zs = ids.map((id) => zona.get(id)!);
    const f = [...new Set(zs.flatMap((z) => fuenteProv(z.prov) ?? []))];
    return { f, sin: zs.some((z) => !fuenteProv(z.prov)), centros: zs.map((z): P => [z.lat, z.lon]) };
  };
  for (const z of ZONES) {
    const { f, sin, centros } = alrededor([z.id]);
    mete(`${z.id}_${z.id}`, { f, ...(sin ? { sin: 1 } : {}) }, (x) => avisosCerca(x.incidencias, centros));
  }
  for (const [clave, c] of Object.entries(caminos)) {
    if ('mar' in c) {
      const { f, centros } = alrededor(clave.split('_'));
      mete(clave, { f, mar: 1 }, (x) => avisosCerca(x.incidencias, centros));
    } else mete(clave, { v: c.v, f: c.f, ...(c.sin ? { sin: 1 } : {}) }, (x) => avisosTrayecto(x.vias, c.t.map(([via, puntos]) => ({ via, puntos }))));
  }
  return res;
}

// ── La Ronda de Dalt ──

/** «20261226220553», hora de Barcelona, en ms */
export function horaBcn(s: string): number {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(s);
  if (!m) return NaN;
  const [a, me, d, h, mi, se] = m.slice(1).map(Number);
  const utc = Date.UTC(a, me - 1, d, h, mi, se);
  const alli = (t: number) => Date.parse(`${new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T')}Z`);
  const t = utc - (alli(utc) - utc);
  // Cerca de un cambio de hora, el desfase bueno es el de la hora ya corregida
  return utc - (alli(t) - t);
}

export type EstadoBcn = Pick<EstadoRonda, 'el' | 'besos' | 'llobregat'>;
export function leerBcn(dat: string, ahora: number): EstadoBcn & { el: number } {
  const tramos = new Map<number, { el: number; estado: number }>();
  for (const l of dat.split(/\r?\n/)) {
    const m = /^(\d+)#(\d{14})#([0-6])#/.exec(l);
    if (m) tramos.set(Number(m[1]), { el: horaBcn(m[2]), estado: Number(m[3]) });
  }
  const suyos = [...TRAMOS.besos, ...TRAMOS.llobregat].flatMap((n) => (n === null ? [] : (tramos.get(n) ?? [])));
  if (tramos.size < 300 || suyos.length < 12) throw new Error(`solo han llegado ${tramos.size} tramos, ${suyos.length} de la Ronda`);
  // El más viejo: ninguno se da por más reciente de lo que es
  const el = Math.min(ahora, ...suyos.map((x) => x.el));
  if (!Number.isFinite(el)) throw new Error('sin hora');
  const de = (ns: readonly (number | null)[]) => ns.map((n) => (n === null ? 0 : (tramos.get(n)?.estado ?? 0)));
  return { el, besos: de(TRAMOS.besos), llobregat: de(TRAMOS.llobregat) };
}

/** Los avisos de la B-20 entre Diagonal y el Nus de la Trinitat. Trànsit da el km; sin él, el de la salida más cercana */
export function avisosRonda(incidencias: readonly Incidencia[]): AvisoRonda[] {
  const [primero, ultimo] = [SALIDAS[0].km, SALIDAS[SALIDAS.length - 1].km];
  const suyas = incidencias.flatMap((i): Hacia[] => {
    if (mismaVia(i.via) !== mismaVia(VIA_RONDA)) return [];
    let pks = i.pks;
    if (!pks.length) {
      const cerca = SALIDAS.map((s) => ({ km: s.km, lejos: km(i.puntos[0], [s.lat, s.lon]) })).sort((x, y) => x.lejos - y.lejos)[0];
      if (cerca.lejos > 1.2) return [];
      pks = [cerca.km];
    }
    // Los km crecen hacia el Besòs
    const t = { ...conTramo({ ...i, pks }), rumbo: i.sentido as Sentido };
    return t.a >= primero && t.de <= ultimo ? [t] : [];
  });
  return suyas
    .map(enTuSentido)
    .sort((x, y) => NIVELES.indexOf(x.nivel) - NIVELES.indexOf(y.nivel) || x.de - y.de)
    .map((x) => {
      const [de, a] = [Math.round(x.de), Math.round(x.a)];
      return { nivel: x.nivel, via: VIA_RONDA, texto: x.texto, lugar: de === a ? `km ${de}` : `km ${de} a ${a}`, desde: x.desde, de: x.de, a: x.a, sentido: x.rumbo };
    });
}
export const provinciasRonda = (caminos: Record<string, Camino>): Set<string> =>
  new Set(paresRonda(caminos as Parameters<typeof paresRonda>[0]).map((k) => ZONES.find((z) => z.id === k.split('_')[0])!.prov));
export const estadoRonda = (bcn: EstadoBcn | null, datos: Datos): EstadoRonda => ({
  ...(bcn ?? { el: null, besos: [], llobregat: [] }),
  avisos: avisosRonda(datos.sct?.incidencias ?? []),
});

// ── Descargar ──

export type Datos = Record<Fuente, { el: number; incidencias: Incidencia[] } | null>;

async function texto(url: string, pedir: typeof fetch): Promise<string> {
  const res = await pedir(url, { headers: { Accept: 'application/xml, text/xml, text/plain;q=0.9, */*;q=0.1', 'User-Agent': 'diademoto.com' }, redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const b = await res.arrayBuffer();
  if (b.byteLength > MAX_BYTES) throw new Error(`${b.byteLength} bytes`);
  return new TextDecoder().decode(b);
}

export async function descargar(fuente: Fuente, pedir: typeof fetch = fetch, ahora = Date.now()): Promise<NonNullable<Datos[Fuente]>> {
  const xml = await texto(fuente === 'dgt' ? DGT : SCT, pedir);
  const r = fuente === 'dgt' ? leerDgt(xml, ahora) : { el: ahora, ...leerSct(xml) };
  if (r.total < MINIMO[fuente]) throw new Error(`solo han llegado ${r.total} incidencias`);
  if (ahora - r.el > VIEJO_MS) throw new Error(`lo publicado es de ${new Date(r.el).toISOString()}`);
  return { el: r.el, incidencias: r.incidencias };
}

export async function descargarBcn(pedir: typeof fetch = fetch, ahora = Date.now()): Promise<EstadoBcn & { el: number }> {
  return leerBcn(await texto(BCN, pedir), ahora);
}

export function resumen(datos: Datos, carreteras: Record<string, Trozo[]>): Trafico {
  const rutas = Object.entries(carreteras).map(([id, trozos]): [string, Aviso[]] => [id, avisosRuta(datos[fuenteDe((rutaPorId(id) as Ruta).zona)]?.incidencias ?? [], trozos)]);
  return { fuentes: { dgt: datos.dgt?.el ?? null, sct: datos.sct?.el ?? null }, rutas: Object.fromEntries(rutas) };
}

if (import.meta.main) {
  const carreteras = JSON.parse(readFileSync(new URL('./carreteras-rutas.json', import.meta.url), 'utf8')) as Record<string, Trozo[]>;
  const caminos = JSON.parse(readFileSync(new URL('./carreteras-trayectos.json', import.meta.url), 'utf8')) as Record<string, Camino>;
  /** Provincias con algún trayecto que puede ir por la Ronda (Barcelona y alguna de al lado) */
  const conRonda = provinciasRonda(caminos);
  const datos: Datos = { dgt: null, sct: null };
  /** Lo que se contesta en cada dirección */
  const cuerpos = new Map<string, { json: Buffer; gzip: Buffer }>();
  const pon = (url: string, que: unknown) => {
    const json = Buffer.from(JSON.stringify(que));
    cuerpos.set(url, { json, gzip: gzipSync(json) });
  };
  const arranque = Date.now();
  let bcn: (EstadoBcn & { el: number }) | null = null;
  const cuentas: Record<Fuente | 'bcn', string> = { dgt: '', sct: '', bcn: '' };
  let espera: NodeJS.Timeout;
  const vuelta = async () => {
    await Promise.all(
      (['dgt', 'sct', 'bcn'] as const).map(async (f) => {
        try {
          let que: string;
          if (f === 'bcn') {
            bcn = await descargarBcn();
            que = 'estado de la Ronda de Dalt';
          } else {
            datos[f] = await descargar(f);
            que = `${datos[f].incidencias.length} avisos`;
          }
          if (!cuentas[f]) console.log(`${f}: ${que}`);
          else if (cuentas[f] === 'mal') console.log(`${f}: vuelve a funcionar`);
          cuentas[f] = 'bien';
        } catch (err) {
          cuentas[f] = 'mal';
          console.error(`${f}: descarga fallida:`, (err as Error).message);
        }
      }),
    );
    if (datos.dgt || datos.sct || bcn) {
      pon('/trafico/rutas', resumen(datos, carreteras));
      for (const [prov, r] of resumenTrayectos(datos, caminos)) pon(`/trafico/${prov}`, conRonda.has(prov) ? { ...r, ronda: estadoRonda(bcn, datos) } : r);
    }
    espera = setTimeout(vuelta, CADA_MS);
  };
  const server = createServer((req, res) => {
    if (req.method === 'GET' && /^\/trafico\/(rutas|\d\d)$/.test(req.url ?? '')) {
      const cuerpo = cuerpos.get(req.url!);
      if (!cuerpo) {
        // Al arrancar, aún nada; después, una provincia sin ciudades
        res.writeHead(cuerpos.size ? 404 : 503);
        return res.end();
      }
      const zip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
      return res.end(zip ? cuerpo.gzip : cuerpo.json);
    }
    if (req.method === 'GET' && req.url === '/salud') {
      // Sano si las dos fuentes son recientes (al arrancar, el mismo margen); el Ajuntament, con más: solo es la Ronda
      const bien = (['dgt', 'sct'] as const).every((f) => Date.now() - (datos[f]?.el ?? arranque) < 2 * VIEJO_MS) && Date.now() - (bcn?.el ?? arranque) < 6 * 60 * 60_000;
      res.writeHead(bien ? 200 : 503);
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(Number(process.env.PORT ?? 8081));
  vuelta();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      clearTimeout(espera);
      server.close();
      process.exit(0);
    });
  }
}
