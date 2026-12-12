/**
 * Lógica de la portada índice (0.21.0): la respuesta de hoy de cada herramienta abierta, el modo
 * noche, las casillas de estado y la fecha de la cabecera. Sin DOM: lo pinta index.astro.
 *
 * - Lluvia: con trayecto, mira las horas de tus trayectos en la salida y la llegada («Llueve a la
 *   vuelta, de 17 a 20 h»); sin trayecto no se inventa la vuelta y dice la de tu zona
 *   («Barcelona: llueve hasta las 13 h»).
 * - Ida y vuelta (probadores): cada trayecto que queda hoy («Ida seca · vuelta con lluvia»).
 * - Noche: después del último trayecto (sin trayecto, desde las 20:00) todo pasa a mañana, con
 *   «Mañana: …» delante. public/favoritas.js decide lo mismo antes de pintar (esNoche).
 */
import { commuteView, byZone, tripZones, type CommuteDay, type Trip, type TripStatus } from './commute.ts';
import { selectView } from './view.ts';
import { range, verdict } from './verdict.ts';
import { spells, type HourStatus } from './rules.ts';
import { dayOf } from './time.ts';
import { aCommute, type Trayecto } from './trayecto.ts';
import { zoneById, type Zone } from './zones.ts';

export interface Respuesta {
  texto: string;
  /** Algo pide atención (lluvia, posible lluvia, suelo mojado, rachas o frío): testigo y etiqueta */
  atencion: boolean;
}

/** Sin trayecto, la portada pasa a mañana a esta hora */
export const NOCHE_SIN_TRAYECTO = '20:00';

const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** ¿Ya pasó el último trayecto de hoy? (sin trayecto, las 20:00). `ahora`: "YYYY-MM-DDTHH:MM" */
export function esNoche(ahora: string, t: Pick<Trayecto, 'ida' | 'vuelta' | 'minutos'> | null): boolean {
  const ya = minutos(ahora.slice(11, 16));
  const fin = t ? Math.max(minutos(t.ida), minutos(t.vuelta)) + t.minutos : minutos(NOCHE_SIN_TRAYECTO);
  return ya >= fin;
}

const primeraMinuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const primeraMayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ¿Algo de estas horas pide atención? */
function pideAtencion(horas: HourStatus[]): boolean {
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
    const dia = diaQueToca(commuteView(byZone(porZona), ahora, c), manana);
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
  const dia = diaQueToca(commuteView(byZone(p.porZona), p.ahora, aCommute(p.trayecto)), p.manana);
  if (!dia) return { texto: 'Hoy ya no quedan trayectos', atencion: false };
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

/** La casilla de un grupo: lo que pide atención, por nombre (más de 3: «A, B y 2 más»); si nada, `siNada` */
export function textoCasilla(conAtencion: string[], siNada: string): string {
  if (!conAtencion.length) return siNada;
  const lista = conAtencion.length > 3 ? [...conAtencion.slice(0, 2), `${conAtencion.length - 2} más`] : conAtencion;
  return `Atención: ${enumerar(lista)}`;
}

const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const fecha = (dia: string) => new Date(`${dia}T12:00:00Z`);
const reloj = (ahora: string) => ahora.slice(11, 16).replace(/^0(\d)/, '$1');

/** «Lun 14 · 7:50» (móvil) */
export function fechaCorta(ahora: string): string {
  const d = fecha(ahora.slice(0, 10));
  return `${DIAS_CORTOS[d.getUTCDay()]} ${d.getUTCDate()} · ${reloj(ahora)}`;
}

/** «Lunes 14 de diciembre · 7:50» (PC) */
export function fechaLarga(ahora: string): string {
  const d = fecha(ahora.slice(0, 10));
  return `${primeraMayuscula(DIAS[d.getUTCDay()])} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} · ${reloj(ahora)}`;
}

/** «martes 15»: el día siguiente, para «Para mañana, martes 15» */
export function manana(ahora: string): string {
  const d = fecha(ahora.slice(0, 10));
  d.setUTCDate(d.getUTCDate() + 1);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/** Para probar otra hora del día en la vista previa: ?hora=HH:MM (mismo día) */
export function conHora(ahora: string, search: string): string {
  const h = new URLSearchParams(search).get('hora');
  return h && /^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? `${ahora.slice(0, 11)}${h}` : ahora;
}

