/**
 * La portada con paisaje (0.22.0): qué colores, qué dibujo, qué titular y qué carteles tocan.
 * Sin DOM: lo pinta src/scripts/portada.ts.
 *
 * - Colores: día, atardecer, noche o lluvia. De noche, aunque llueva, los de noche (la lluvia de
 *   noche no está diseñada); el dibujo sí es el de lluvia.
 * - Dibujo: si coinciden varias cosas, la más peligrosa en moto (ver dibujo()).
 * - Titular: el peor estado de lo que queda de hoy y, debajo, cuándo. Los umbrales son los de
 *   rules.ts; aquí no hay ninguno nuevo.
 */
import { spells, type HourStatus, type RainLevel } from './rules.ts';
import { sol, type Sol } from './sol.ts';
import { dayOf, hourOf } from './time.ts';
import { endHour, range } from './verdict.ts';
import { selectView } from './view.ts';
import type { Zone } from './zones.ts';

export type Momento = 'dia' | 'atardecer' | 'noche';
export type Paleta = Momento | 'lluvia';
/** Dibujos del tiempo: src/assets/portada/tiempo-<dibujo>.webp. Sin tormenta: no hay datos fiables para usarla */
export const DIBUJOS = ['hielo', 'lluvia', 'viento', 'nubes-dia', 'nubes-noche', 'dia', 'noche'] as const;
export type Dibujo = (typeof DIBUJOS)[number];
/** Disfraces del pollito: pollito-<disfraz>.webp (detrás del borde) y alas-<disfraz>.webp (delante) */
export const DISFRACES = ['normal', 'navidad'] as const;
export type Disfraz = (typeof DISFRACES)[number];

/** Atardecer: desde estos minutos antes de la puesta de sol hasta estos después */
export const ATARDECER_ANTES = 45;
export const ATARDECER_DESPUES = 30;

const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** `hhmm`: hora local de la zona */
export function momento(hhmm: string, s: Sol): Momento {
  const ya = minutos(hhmm);
  const puesta = minutos(s.puesta);
  if (ya >= puesta - ATARDECER_ANTES && ya < puesta + ATARDECER_DESPUES) return 'atardecer';
  return ya >= minutos(s.salida) && ya < puesta ? 'dia' : 'noche';
}

/** `llueve`: ahora o en lo que queda de hoy */
export function paleta(m: Momento, llueve: boolean): Paleta {
  return llueve && m !== 'noche' ? 'lluvia' : m;
}

/** El pollito, con gorro del 1 de diciembre al 6 de enero. `fecha`: "YYYY-MM-DD" */
export function disfraz(fecha: string): Disfraz {
  const md = fecha.slice(5);
  return md >= '12-01' || md <= '01-06' ? 'navidad' : 'normal';
}

/**
 * Hielo (frío de rules.ts), lluvia, rachas fuertes, nubes, despejado: el primero que se cumpla
 * en alguna hora. Nublado, si lo está más de la mitad de las horas de sol (o de todas, si ya no
 * quedan); «puede llover» se dibuja como poco con nubes.
 */
export function dibujo(horas: HourStatus[], s: Sol, deNoche: boolean): Dibujo {
  if (horas.some((h) => h.cold)) return 'hielo';
  if (horas.some((h) => h.level === 'rain')) return 'lluvia';
  if (horas.some((h) => h.wind === 'strong')) return 'viento';
  const conSol = horas.filter((h) => hourOf(h.time) * 60 >= minutos(s.salida) && hourOf(h.time) * 60 < minutos(s.puesta));
  const cuentan = !deNoche && conSol.length ? conSol : horas;
  const nublado = cuentan.filter((h) => h.cloudy).length > cuentan.length / 2;
  const tiempo = deNoche ? 'noche' : 'dia';
  return nublado || horas.some((h) => h.level === 'maybe') ? `nubes-${tiempo}` : tiempo;
}

export type Estado = 'Lluvia' | 'Puede llover' | 'Suelo mojado' | 'Seco';

export interface Titular {
  titular: Estado;
  /** «hoy y mañana», «hoy, de 17 a 20 h» */
  cuando: string;
}

/** El peor nivel de lluvia de unas horas */
function peor(horas: HourStatus[]): RainLevel {
  if (horas.some((h) => h.level === 'rain')) return 'rain';
  return horas.some((h) => h.level === 'maybe') ? 'maybe' : 'dry';
}

/** Cuándo, dentro de un día: el primer tramo de ese nivel. `ahora`: si ya ha empezado, «hasta las 20 h» */
function tramos(horas: HourStatus[], nivel: Exclude<RainLevel, 'dry'>, ahora?: string): string {
  const [primero, ...resto] = spells(horas).filter((s) => s.level === nivel);
  const texto = primero.from === ahora ? hasta(primero.to) : range(primero);
  return resto.length ? `${texto} y más tarde` : texto;
}

function hasta(time: string): string {
  const h = endHour(time);
  return `hasta ${h === 1 ? 'la' : 'las'} ${h} h`;
}

/** `hoy`: desde la hora actual (incluida); `manana`: el día entero, vacío si no hay previsión */
export function titular(hoy: HourStatus[], manana: HourStatus[]): Titular {
  const actual = hoy[0];
  const nivel = peor(hoy);
  if (nivel !== 'dry') {
    return { titular: nivel === 'rain' ? 'Lluvia' : 'Puede llover', cuando: `hoy, ${tramos(hoy, nivel, actual.time)}` };
  }
  // Sin lluvia por delante, el suelo solo puede estar mojado por la que ya ha caído
  if (actual.wetRoad) {
    const seca = hoy.find((h) => !h.wetRoad);
    return { titular: 'Suelo mojado', cuando: seca ? `hoy, ${hasta(seca.time)}` : 'lo que queda de hoy' };
  }
  if (!manana.length) return { titular: 'Seco', cuando: 'hoy' };
  const despues = peor(manana);
  if (despues === 'dry') return { titular: 'Seco', cuando: 'hoy y mañana' };
  const que = `hoy; mañana${despues === 'rain' ? ', lluvia' : ' puede llover'}`;
  // A ratos, sin horas: con ellas no cabe en dos líneas. Están en /lluvia
  const seguido = spells(manana).filter((s) => s.level === despues).length === 1;
  return { titular: 'Seco', cuando: seguido ? `${que} ${tramos(manana, despues)}` : que };
}

export interface Cartel {
  estado: Estado;
  /** «14°»; null si no se sabe */
  temperatura: string | null;
  dibujo: Dibujo;
}

const grados = (t: number | null) => (t === null ? null : `${Math.round(t) || 0}°`);

function maxima(horas: HourStatus[]): number | null {
  const temps = horas.map((h) => h.tempC).filter((t): t is number => t != null);
  return temps.length ? Math.max(...temps) : null;
}

export interface Escena extends Titular {
  paleta: Paleta;
  /** El dibujo grande del cielo, el mismo que el del cartel de hoy */
  dibujo: Dibujo;
  hoy: Cartel;
  /** null si la previsión no llega a mañana */
  manana: Cartel | null;
}

/**
 * Todo lo que depende de la previsión. `ahora`: "YYYY-MM-DDTHH:MM", hora de la zona. Lanza un
 * error si la previsión no incluye la hora actual (como selectView).
 */
export function escena(horas: HourStatus[], zona: Zone, ahora: string): Escena {
  const view = selectView(horas, `${ahora.slice(0, 13)}:00`);
  const dia = dayOf(ahora);
  const hoy = view.today.hours;
  // El día entero, también la madrugada: así dice lo mismo que /lluvia (verdict)
  const manana = view.ahead.filter((h) => dayOf(h.time) !== dia);
  const solHoy = sol(dia, zona);
  const m = momento(ahora.slice(11, 16), solHoy);
  const t = titular(hoy, manana);
  const dibujoHoy = dibujo(hoy, solHoy, m === 'noche');
  const nivelManana = peor(manana);
  return {
    ...t,
    paleta: paleta(m, t.titular === 'Lluvia'),
    dibujo: dibujoHoy,
    hoy: { estado: t.titular, temperatura: grados(view.current.tempC), dibujo: dibujoHoy },
    manana: manana.length
      ? {
          estado: nivelManana === 'rain' ? 'Lluvia' : nivelManana === 'maybe' ? 'Puede llover' : 'Seco',
          temperatura: grados(maxima(manana)),
          dibujo: dibujo(manana, sol(dayOf(manana[0].time), zona), false),
        }
      : null,
  };
}
