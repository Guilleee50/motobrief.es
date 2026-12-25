/**
 * La respuesta de hoy de cada herramienta, las filas de la portada y la fecha de su cabecera. Sin
 * DOM: lo pintan scripts/portada.ts y la página de Ida y vuelta. El titular, los carteles y los
 * colores de la portada están en escena.ts.
 *
 * - Lluvia: con trayecto, mira las horas de tus trayectos en la salida y la llegada («Llueve a la
 *   vuelta, de 17 a 20 h»); sin trayecto no se inventa la vuelta y dice la de tu zona.
 * - Ida y vuelta: cada trayecto que queda hoy («Ida seca · vuelta con lluvia»).
 * - Después del último trayecto (esNoche; sin trayecto, desde las 20:00) los trayectos son los de
 *   mañana, con «Mañana: …» delante.
 * - Un día que no toca (los días del trayecto): «Hoy no tienes trayecto», y la lluvia y la ropa, las de tu ciudad.
 */
import { commuteView, byZone, nextDay, salidas, tripZones, type CommuteDay, type Trip, type TripStatus } from './commute.ts';
import { selectView } from './view.ts';
import { range, verdict, type Verdict } from './verdict.ts';
import { spells, type HourStatus } from './rules.ts';
import { dayOf } from './time.ts';
import { diasRopa, respuestaRopa, type Sensibilidad } from './ropa.ts';
import { aCommute, hayTrayecto, type Trayecto } from './trayecto.ts';
import { zoneById, type Zone } from './zones.ts';

export interface Respuesta {
  texto: string;
  /** Algo pide atención (lluvia, posible lluvia, suelo mojado, rachas o frío): testigo y etiqueta */
  atencion: boolean;
}

/** Sin trayecto, la portada pasa a mañana a esta hora */
export const NOCHE_SIN_TRAYECTO = '20:00';

const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** ¿Ya pasó el último trayecto de hoy? (sin trayecto, o si hoy no hay, las 20:00). `ahora`: "YYYY-MM-DDTHH:MM" */
export function esNoche(ahora: string, t: (Pick<Trayecto, 'ida' | 'vuelta' | 'minutos'> & { dias?: string }) | null): boolean {
  const ya = minutos(ahora.slice(11, 16));
  const hoy = t ? salidas(ahora.slice(0, 10), t, t.dias) : [];
  const fin = t && hoy.length ? Math.max(...hoy.map((k) => minutos(t[k]))) + t.minutos : minutos(NOCHE_SIN_TRAYECTO);
  return ya >= fin;
}

const primeraMinuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const primeraMayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ¿Algo de estas horas pide atención? */
export function pideAtencion(horas: HourStatus[]): boolean {
  return horas.some((h) => h.level !== 'dry' || h.wetRoad || h.wind !== 'calm' || h.cold);
}

function tripPide(s: TripStatus | null): boolean {
  return !!s && (s.level !== 'dry' || s.wetRoad || s.wind !== 'calm' || s.cold);
}

/** «llueve de 7 a 10 h», «puede llover de 15 a 18 h», «seco»: un día entero (mañana) de una zona */
export function resumenDia(horas: HourStatus[]): string {
  const tramo = spells(horas)[0];
  if (tramo) return `${tramo.level === 'rain' ? 'llueve' : 'puede llover'} ${range(tramo)}`;
  return horas.some((h) => h.wetRoad) ? 'seco, pero con suelo mojado' : 'seco';
}

const cuales = (kinds: Trip['kind'][]) =>
  kinds.length === 2 ? 'a la ida y a la vuelta' : kinds[0] === 'ida' ? 'a la ida' : 'a la vuelta';

/** Hora a hora, lo peor de varias zonas (para decir cuándo llueve en un trayecto) */
function peorEnZonas(porZona: Map<string, HourStatus[]>, ids: string[], dia: string, desde: string): HourStatus[] {
  const orden = { dry: 0, maybe: 1, rain: 2 } as const;
  const horas = new Map<string, HourStatus>();
  for (const id of ids) {
    for (const h of porZona.get(id) ?? []) {
      if (dayOf(h.time) !== dia || h.time < desde) continue;
      const antes = horas.get(h.time);
      if (!antes || orden[h.level] > orden[antes.level]) horas.set(h.time, h);
    }
  }
  return [...horas.values()].sort((a, b) => a.time.localeCompare(b.time));
}

/** El día de Ida y vuelta que toca: hoy (lo que queda) o, de noche, mañana */
function diaQueToca(dias: CommuteDay[], manana: boolean): CommuteDay | undefined {
  return dias.find((d) => d.title === (manana ? 'Mañana' : 'Hoy'));
}

/** "YYYY-MM-DD" de hoy o de mañana */
const diaPedido = (ahora: string, manana: boolean) => (manana ? nextDay(ahora.slice(0, 10)) : ahora.slice(0, 10));

function horaActual(ahora: string): string {
  return `${ahora.slice(0, 13)}:00`;
}

/** La previsión ya evaluada de cada zona que hace falta (ids de zones.ts) */
export type PorZona = Map<string, HourStatus[]>;

export function respuestaLluvia(p: {
  ahora: string;
  porZona: PorZona;
  zonaLluvia: Zone;
  trayecto: Trayecto | null;
  manana: boolean;
}): Respuesta {
  const { ahora, porZona, zonaLluvia, trayecto, manana } = p;
  if (trayecto) {
    const c = aCommute(trayecto);
    const dia = diaQueToca(commuteView(byZone(porZona), ahora, c, trayecto.dias), manana);
    if (dia) return lluviaEnTrayectos(dia, porZona, trayecto, ahora, manana);
    // «Ver hoy» de noche: ya no quedan trayectos; lo de tu salida
    return lluviaEnZona(porZona, zoneById(trayecto.salida) ?? zonaLluvia, ahora, false);
  }
  return lluviaEnZona(porZona, zonaLluvia, ahora, manana);
}

function lluviaEnZona(porZona: PorZona, zona: Zone, ahora: string, manana: boolean): Respuesta {
  const nombre = zona.name;
  const horas = porZona.get(zona.id);
  if (!horas) throw new Error(`Falta la previsión de ${zona.id}`);
  const view = selectView(horas, horaActual(ahora));
  if (manana) {
    const dia = view.tomorrow?.hours ?? [];
    if (!dia.length) return { texto: 'Mañana: sin previsión todavía', atencion: false };
    return { texto: `Mañana en ${nombre}: ${resumenDia(dia)}`, atencion: pideAtencion(dia) };
  }
  const v = verdict(view);
  return { texto: `${nombre}: ${primeraMinuscula(v.headline)}`, atencion: pideAtencion(view.today.hours) };
}

function lluviaEnTrayectos(dia: CommuteDay, porZona: PorZona, t: Trayecto, ahora: string, manana: boolean): Respuesta {
  const conocidos = dia.trips.filter((x) => x.status) as (Trip & { status: TripStatus })[];
  const atencion = conocidos.some((x) => tripPide(x.status));
  if (!conocidos.length) return { texto: manana ? 'Mañana: sin previsión todavía' : 'Sin previsión todavía', atencion: false };
  const de = (test: (s: TripStatus) => boolean) => conocidos.filter((x) => test(x.status));
  let texto: string;
  const lluvia = de((s) => s.level === 'rain');
  const quizas = de((s) => s.level === 'maybe');
  const mojado = de((s) => s.wetRoad);
  if (lluvia.length || quizas.length) {
    const viajes = lluvia.length ? lluvia : quizas;
    const nivel = lluvia.length ? 'rain' : 'maybe';
    texto = `${nivel === 'rain' ? 'Llueve' : 'Puede llover'} ${cuales(viajes.map((x) => x.kind))}`;
    // Cuándo: el primer tramo de ese nivel que aún no ha terminado al empezar ese trayecto
    const primero = viajes[0];
    const inicio = `${dia.day}T${t[primero.kind]}`.slice(0, 13) + ':00';
    const desde = dia.title === 'Hoy' ? horaActual(ahora) : `${dia.day}T00:00`;
    const tramo = spells(peorEnZonas(porZona, tripZones(aCommute(t), primero.kind), dia.day, desde)).find(
      (s) => s.level === nivel && s.to > inicio,
    );
    if (tramo) texto += `, ${range(tramo)}`;
  } else if (mojado.length) {
    texto = `Suelo mojado ${cuales(mojado.map((x) => x.kind))}`;
  } else {
    texto = `Seco ${cuales(conocidos.map((x) => x.kind))}`;
    if (conocidos.some((x) => x.status.wind !== 'calm')) texto += ' · rachas';
    else if (conocidos.some((x) => x.status.cold)) texto += ' · frío';
  }
  return { texto: manana ? `Mañana: ${primeraMinuscula(texto)}` : texto, atencion };
}

const ESTADO_VIAJE = (s: TripStatus | null) => {
  if (!s) return 'sin previsión';
  if (s.level === 'rain') return 'con lluvia';
  if (s.level === 'maybe') return 'con posible lluvia';
  if (s.wetRoad) return 'con suelo mojado';
  return 'seca';
};

export function respuestaIdaVuelta(p: { ahora: string; porZona: PorZona; trayecto: Trayecto; manana: boolean }): Respuesta {
  const dia = diaQueToca(commuteView(byZone(p.porZona), p.ahora, aCommute(p.trayecto), p.trayecto.dias), p.manana);
  if (!dia) {
    const libre = !hayTrayecto(diaPedido(p.ahora, p.manana), p.trayecto);
    return { texto: libre ? `${p.manana ? 'Mañana' : 'Hoy'} no tienes trayecto` : 'Hoy ya no quedan trayectos', atencion: false };
  }
  const texto = primeraMayuscula(dia.trips.map((x) => `${x.kind} ${ESTADO_VIAJE(x.status)}`).join(' · '));
  return {
    texto: p.manana ? `Mañana: ${primeraMinuscula(texto)}` : texto,
    atencion: dia.trips.some((x) => tripPide(x.status)),
  };
}

/** «A», «A y B», «A, B y C»; «e» delante de i- (Qué me pongo e Ida y vuelta) */
export function enumerar(nombres: string[]): string {
  if (nombres.length <= 1) return nombres.join('');
  const ultimo = nombres.at(-1)!;
  const y = /^h?i(?![aeouáéóú])/i.test(ultimo) ? 'e' : 'y';
  return `${nombres.slice(0, -1).join(', ')} ${y} ${ultimo}`;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const fecha = (dia: string) => new Date(`${dia}T12:00:00Z`);
const reloj = (ahora: string) => ahora.slice(11, 16).replace(/^0(\d)/, '$1');

/** «Miércoles, 13:00» */
export function fechaPortada(ahora: string): string {
  return `${primeraMayuscula(DIAS[fecha(ahora.slice(0, 10)).getUTCDay()])}, ${reloj(ahora)}`;
}

/** Una fila de la portada: la respuesta de hoy y, debajo, de qué es */
export interface Fila {
  id: 'lluvia' | 'viento' | 'frio' | 'ida-y-vuelta' | 'trafico' | 'ropa' | 'ruta' | 'gasolina' | 'quedadas';
  texto: string;
  detalle: string;
  ruta: string;
}

/**
 * Las filas de la portada, solo con lo que hay: la lluvia (con trayecto, la de tus trayectos), el
 * viento y el frío si hay algo que avisar en la zona, Ida y vuelta, Tráfico, Qué me pongo, Gasolineras, Ruta del finde y Quedadas. Nada de
 * herramientas que aún no existen: están en la hoja de ruta. `porZona` null: no hay previsión.
 */
export function filasPortada(c: {
  /** Hora de la zona */
  ahora: string;
  /** Hora de tu trayecto, si no es la de la zona: uno en Canarias y la otra en la Península */
  ahoraTrayecto?: string;
  porZona: PorZona | null;
  zona: Zone;
  /** El que manda (manda.ts); si manda tu ciudad, null */
  trayecto: Trayecto | null;
  /** El guardado, mande o no: la fila de Ida y vuelta es siempre la suya */
  guardado?: Trayecto | null;
  /** Friolero, normal o caluroso (ropa.ts) */
  frio?: Sensibilidad;
  /** Tu próxima quedada, si hay (quedadas.ts): «Montseny, sábado 27 a las 9:30». La fila lleva igualmente a /quedadas, con todas las tuyas */
  quedada?: string | null;
  /** Con trayecto, el titular de Tráfico (trafico.ts) si ha llegado: «Cortada la A-381» */
  trafico?: string | null;
}): Fila[] {
  const { ahora, porZona, zona, trayecto, frio = 'normal', quedada = null, trafico = null } = c;
  const filas: Fila[] = [];
  const guardado = c.guardado ?? trayecto;
  const horaGuardado = guardado ? (c.ahoraTrayecto ?? ahora) : ahora;
  const suHora = trayecto ? horaGuardado : ahora;
  const manana = esNoche(suHora, trayecto);
  const datos = { ahora: suHora, porZona, falla: !porZona, trayecto, zonaLluvia: zona, manana };
  let hoy: Verdict | null = null;
  try {
    const horas = porZona?.get(zona.id);
    if (horas) hoy = verdict(selectView(horas, horaActual(ahora)));
  } catch {
    // La previsión guardada ya no llega a la hora actual
  }

  // El trayecto cuenta solo si toca el día que se enseña
  const toca = !!trayecto && hayTrayecto(diaPedido(suHora, manana), trayecto);
  // Con tu ciudad en otro sitio, que se sepa de dónde es cada cosa. Barlow no tiene la flecha
  const otroSitio = !!guardado && zona.id !== guardado.salida && zona.id !== guardado.llegada;
  const con = (detalle: string) => (otroSitio ? `${detalle} · ${rutaTrayecto(guardado!).replace(' → ', ' a ')}` : detalle);

  const enTrayecto = toca ? estadoHerramienta('lluvia', datos) : null;
  if (enTrayecto?.tipo === 'ok') {
    filas.push({ id: 'lluvia', texto: enTrayecto.respuesta.texto, detalle: con('Lluvia en tu trayecto'), ruta: '/lluvia' });
  } else {
    filas.push({ id: 'lluvia', texto: hoy?.headline ?? 'Lluvia hora a hora', detalle: hoy ? 'Lluvia hora a hora' : 'Sin datos ahora', ruta: '/lluvia' });
  }
  if (hoy?.wind) filas.push({ id: 'viento', texto: hoy.wind, detalle: 'Viento', ruta: '/lluvia' });
  if (hoy?.cold) filas.push({ id: 'frio', texto: hoy.cold, detalle: 'Frío', ruta: '/lluvia' });

  const e = estadoHerramienta('ida-y-vuelta', { ...datos, trayecto: guardado, ahora: horaGuardado, manana: esNoche(horaGuardado, guardado) });
  const ruta = '/ida-y-vuelta';
  if (e.tipo === 'ok') filas.push({ id: 'ida-y-vuelta', texto: e.respuesta.texto, detalle: con('Ida y vuelta'), ruta });
  else if (e.tipo === 'necesita-trayecto') {
    filas.push({ id: 'ida-y-vuelta', texto: 'Pon tu trayecto', detalle: 'Ida y vuelta', ruta: `/trayecto?volver=${encodeURIComponent(ruta)}` });
  } else filas.push({ id: 'ida-y-vuelta', texto: 'Ida y vuelta', detalle: 'Sin datos ahora', ruta });

  // Es otra petición y puede tardar o no llegar: mientras, la pregunta
  filas.push({ id: 'trafico', texto: trafico ?? '¿Hay algo cortado?', detalle: trafico ? con('Tráfico en tu trayecto') : 'Tráfico', ruta: '/trafico' });

  const ropa = porZona ? respuestaRopa(diasRopa(porZona, suHora, trayecto, zona.id), frio, manana).texto : '';
  const hayRopa = ropa !== '' && !/sin previsión/i.test(ropa);
  filas.push({ id: 'ropa', texto: hayRopa ? ropa : 'Qué me pongo', detalle: hayRopa ? (toca ? con('Qué me pongo') : 'Qué me pongo') : 'Sin datos ahora', ruta: '/que-me-pongo' });
  // Sin respuesta aquí: los precios (hasta 80 KB por provincia) solo se piden en su página
  filas.push({ id: 'gasolina', texto: '¿Dónde reposto barato?', detalle: 'Gasolineras', ruta: '/gasolineras' });
  // Sin respuesta aquí: su previsión es otra (las rutas de una zona, 5 días) y solo se pide en su página
  filas.push({ id: 'ruta', texto: '¿Qué día salgo de curvas?', detalle: 'Ruta del finde', ruta: '/ruta-del-finde' });
  // Sin previsión aquí: la de tu próxima quedada está en su página
  filas.push({ id: 'quedadas', texto: quedada ?? '¿Salís en grupo?', detalle: quedada ? 'Tu próxima quedada' : 'Quedadas', ruta: '/quedadas' });
  return filas;
}

/** Parte un texto para que «72 km/h», «-4 °C» o «12 h» no queden en dos líneas */
export function partirMedidas(texto: string): { texto: string; medida: boolean }[] {
  return texto
    .split(/(-?\d+\s(?:km\/h|°C|h)(?![\p{L}\d]))/u)
    .map((t, i) => ({ texto: t, medida: i % 2 === 1 }))
    .filter((t) => t.texto !== '');
}

/** Para probar otra hora del día en la vista previa: ?hora=HH:MM (mismo día) */
export function conHora(ahora: string, search: string): string {
  const h = new URLSearchParams(search).get('hora');
  return h && /^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? `${ahora.slice(0, 11)}${h}` : ahora;
}

/** Cómo está una herramienta, para las filas de la portada */
export type Estado =
  | { tipo: 'ok'; respuesta: Respuesta }
  | { tipo: 'cargando' }
  | { tipo: 'sin-datos' }
  | { tipo: 'necesita-trayecto' };

/**
 * Estado de una herramienta. `porZona` null: aún no ha llegado la previsión (`falla`: y no
 * llegará).
 */
export function estadoHerramienta(
  id: 'lluvia' | 'ida-y-vuelta',
  c: {
    ahora: string;
    porZona: PorZona | null;
    falla: boolean;
    trayecto: Trayecto | null;
    zonaLluvia: Zone;
    manana: boolean;
  },
): Estado {
  if (id === 'ida-y-vuelta' && !c.trayecto) return { tipo: 'necesita-trayecto' };
  if (!c.porZona) return { tipo: c.falla ? 'sin-datos' : 'cargando' };
  if (!zonasNecesarias(c.trayecto, c.zonaLluvia).every((z) => c.porZona!.has(z))) return { tipo: 'sin-datos' };
  try {
    const comun = { ahora: c.ahora, porZona: c.porZona, manana: c.manana };
    if (id === 'lluvia') return { tipo: 'ok', respuesta: respuestaLluvia({ ...comun, zonaLluvia: c.zonaLluvia, trayecto: c.trayecto }) };
    if (c.trayecto) return { tipo: 'ok', respuesta: respuestaIdaVuelta({ ...comun, trayecto: c.trayecto }) };
  } catch {
    // La previsión no llega a la hora actual (vieja de más) o le falta una zona: como si no hubiera
    return { tipo: 'sin-datos' };
  }
  return { tipo: 'cargando' };
}

/** Zonas cuya previsión hace falta: las de tu trayecto o, sin él, la de la lluvia */
export function zonasNecesarias(trayecto: Trayecto | null, zonaLluvia: Zone): string[] {
  return [...new Set(trayecto ? [trayecto.salida, trayecto.llegada] : [zonaLluvia.id])];
}

const sinCero = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1');

/** "Badalona → Barcelona" (o solo la zona si sales y llegas a la misma) */
export function rutaTrayecto(t: Pick<Trayecto, 'salida' | 'llegada'>): string {
  const nombre = (id: string) => zoneById(id)?.name ?? id;
  return t.salida === t.llegada ? nombre(t.salida) : `${nombre(t.salida)} → ${nombre(t.llegada)}`;
}

/** "Badalona → Barcelona · 8:00 y 18:30" */
export function textoTrayecto(t: Trayecto): string {
  return `${rutaTrayecto(t)} · ${sinCero(t.ida)} y ${sinCero(t.vuelta)}`;
}
