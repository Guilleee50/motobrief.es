/**
 * «Ruta del finde» (0.32.0): qué día y a qué horas es mejor salir por cada zona de curvas, hoy y los
 * 4 días siguientes. Sin DOM: lo pinta src/scripts/rutas.ts.
 *
 * - De cada ruta se mira el punto más alto y el más bajo (RUTAS) y, en cada hora, cuenta lo peor de
 *   los dos: arriba el hielo y el viento cambian mucho.
 * - Solo horas de día: desde las 9 hasta la puesta de sol (sol.ts).
 * - Hasta 4 días vista, y desde 3, «orientativo»: medido con tools/comparar-dias.py. Acierta cuál de
 *   dos días seguidos será el seco el 78 % de las veces a 1 día, el 69 % a 4 y el 59 % a 6.
 */
import { nextDay } from './commute.ts';
import { assess, coldSpells, spells, windSpells, type HourStatus } from './rules.ts';
import { fromOpenMeteo } from './sources/open-meteo.ts';
import { savedAt } from './api.ts';
import { sol } from './sol.ts';
import { hourOf } from './time.ts';
import { range } from './verdict.ts';

export interface Punto {
  lat: number;
  lon: number;
  /** Metros */
  alt: number;
}
export interface Ruta {
  id: string;
  nombre: string;
  km: number;
  alto: Punto;
  bajo: Punto;
}

/** Los mismos datos que src/data/rutas.json (lo comprueba un test), sin los trazados: van en el HTML */
export const RUTAS: readonly Ruta[] = [
  { id: 'montseny', nombre: 'Montseny', km: 95, alto: { lat: 41.793, lon: 2.449, alt: 1309 }, bajo: { lat: 41.681, lon: 2.487, alt: 147 } },
  { id: 'garraf', nombre: 'Garraf', km: 83, alto: { lat: 41.327, lon: 1.947, alt: 414 }, bajo: { lat: 41.257, lon: 1.913, alt: 0 } },
  { id: 'collserola', nombre: 'Collserola', km: 27, alto: { lat: 41.422, lon: 2.119, alt: 509 }, bajo: { lat: 41.43, lon: 2.151, alt: 114 } },
  { id: 'montserrat', nombre: 'Montserrat', km: 40, alto: { lat: 41.593, lon: 1.835, alt: 783 }, bajo: { lat: 41.596, lon: 1.854, alt: 128 } },
  { id: 'bergueda', nombre: 'Berguedà', km: 69, alto: { lat: 42.301, lon: 1.998, alt: 1933 }, bajo: { lat: 42.145, lon: 1.863, alt: 621 } },
  { id: 'montsec', nombre: 'Montsec', km: 116, alto: { lat: 42.055, lon: 1.09, alt: 1099 }, bajo: { lat: 41.793, lon: 0.808, alt: 217 } },
  { id: 'prades', nombre: 'Prades', km: 45, alto: { lat: 41.332, lon: 0.993, alt: 1040 }, bajo: { lat: 41.395, lon: 1.101, alt: 424 } },
];

export const RUTA_KEY = 'dm-ruta';
export const RUTAS_API = '/api/rutas';
export const DIAS = 5;
/** Desde estos días vista, «orientativo» */
export const LEJANO_DESDE = 3;
const TZ = 'Europe/Madrid';
/** Hora a la que se empieza a mirar, y lo mínimo que tiene que durar un buen rato */
export const DESDE_H = 9;
export const MINIMO_H = 3;

export const rutaPorId = (id: string | null | undefined) => RUTAS.find((r) => r.id === id);

/** Los puntos en el orden de la consulta: alto y bajo de cada ruta */
export const PUNTOS = RUTAS.flatMap((r) => [r.alto, r.bajo]);

/** Consulta a Open-Meteo de todas las rutas (ruta + parámetros). La repite deploy/nginx.conf */
export function openMeteoRutasPath(): string {
  const junta = (k: keyof Punto) => PUNTOS.map((p) => p[k]).join(',');
  const params = new URLSearchParams({
    latitude: junta('lat'),
    longitude: junta('lon'),
    elevation: junta('alt'),
    hourly: 'precipitation,precipitation_probability,wind_gusts_10m,temperature_2m',
    models: 'best_match,meteofrance_arome_france_hd',
    timezone: TZ,
    past_days: '1',
    // Uno más de los que se enseñan: con la copia en caché al pasar la medianoche, el último sigue entero
    forecast_days: String(DIAS + 1),
  });
  return `/v1/forecast?${params}`;
}

/** `tempC`, la del sitio más frío; `tempMax`, la del más templado; `frioEn`, dónde puede haber hielo (con inversión, abajo) */
export type HoraRuta = HourStatus & { tempMax?: number | null; frioEn?: 'arriba' | 'abajo' | 'todo' };
export type Horas = HoraRuta[];
/** Horas evaluadas de cada ruta (id), ya con lo peor de sus dos puntos */
export type PorRuta = Map<string, Horas>;

const LLUVIA = ['dry', 'maybe', 'rain'] as const;
const VIENTO = ['calm', 'gusts', 'strong'] as const;
const maxNulo = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
const minNulo = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

/** Hora a hora, lo peor de los dos puntos: `a`, el alto; `b`, el bajo */
export function peorDe(a: HourStatus[], b: HourStatus[]): Horas {
  const otro = new Map(b.map((h) => [h.time, h]));
  return a.flatMap((x) => {
    const y = otro.get(x.time);
    if (!y) return [];
    const level = LLUVIA[Math.max(LLUVIA.indexOf(x.level), LLUVIA.indexOf(y.level))];
    return [{
      time: x.time,
      level,
      wetRoad: level !== 'rain' && (x.wetRoad || y.wetRoad || x.level === 'rain' || y.level === 'rain'),
      rainMm: Math.max(x.rainMm, y.rainMm),
      rainProb: maxNulo(x.rainProb, y.rainProb),
      wind: VIENTO[Math.max(VIENTO.indexOf(x.wind), VIENTO.indexOf(y.wind))],
      gustKmh: maxNulo(x.gustKmh, y.gustKmh),
      tempC: minNulo(x.tempC, y.tempC),
      cold: x.cold || y.cold,
      tempMax: maxNulo(x.tempC, y.tempC),
      ...(x.cold || y.cold ? { frioEn: x.cold && y.cold ? 'todo' as const : x.cold ? 'arriba' as const : 'abajo' as const } : {}),
    }];
  });
}

/** La respuesta de RUTAS_API: una previsión por punto, en el orden de PUNTOS */
export function leerRutas(raw: unknown): PorRuta {
  if (!Array.isArray(raw) || raw.length !== PUNTOS.length) throw new Error('Respuesta de rutas con formato inesperado');
  const horas = raw.map((r) => assess(fromOpenMeteo(r, 'ruta').hours));
  return new Map(RUTAS.map((r, i) => [r.id, peorDe(horas[2 * i], horas[2 * i + 1])]));
}

export async function pedirRutas(): Promise<{ porRuta: PorRuta; guardadaEl: number | null }> {
  const res = await fetch(RUTAS_API, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`La API ha respondido ${res.status}`);
  return { porRuta: leerRutas(await res.json()), guardadaEl: savedAt(res.headers) };
}

/** Lluvia, rachas fuertes o hielo: mala. Puede llover, suelo mojado o rachas: regular */
export type Nota = 'buena' | 'regular' | 'mala';
export function notaHora(h: HourStatus): Nota {
  if (h.level === 'rain' || h.wind === 'strong' || h.cold) return 'mala';
  if (h.level === 'maybe' || h.wetRoad || h.wind === 'gusts') return 'regular';
  return 'buena';
}

/** Horas enteras; `hasta`, sin incluir */
export interface Rato {
  desde: number;
  hasta: number;
}

export interface DiaRuta {
  /** "2026-12-26" */
  dia: string;
  /** «Hoy», «Mañana», «Sábado» */
  nombre: string;
  /** «Hoy», «Mié 23» */
  corto: string;
  finde: boolean;
  orientativo: boolean;
  /** "17:25" */
  puesta: string;
  /** null: queda poco día o no hay previsión */
  nota: Nota | null;
  /** El mejor rato; null si no hay ninguno de MINIMO_H */
  rato: Rato | null;
  /** «De 10 a 17 h», «No es buen día» o «Ya no queda día» */
  respuesta: string;
  motivo: string;
  temperaturas: string | null;
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const semana = (dia: string, largo: 'long' | 'short') =>
  mayuscula(new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: largo }).format(new Date(`${dia}T12:00:00Z`)).replace('.', ''));

/** El rato seguido más largo de horas que cumplen `vale`; a igual duración, el primero */
function masLargo(horas: Horas, vale: (h: HourStatus) => boolean): Rato | null {
  let mejor: Rato | null = null;
  let desde: number | null = null;
  for (const h of horas) {
    if (!vale(h)) {
      desde = null;
      continue;
    }
    desde ??= hourOf(h.time);
    const rato: Rato = { desde, hasta: hourOf(h.time) + 1 };
    if (dura(rato) > dura(mejor)) mejor = rato;
  }
  return mejor;
}
export const dura = (r: Rato | null) => (r ? r.hasta - r.desde : 0);

/** Lo que pasa en esas horas, lo peor primero (dos cosas como mucho). También lo usan las quedadas */
export function motivo(horas: Horas): string {
  const xs: string[] = [];
  const lluvia = spells(horas).find((s) => s.level === 'rain');
  const quizas = spells(horas).find((s) => s.level === 'maybe');
  const hielo = coldSpells(horas)[0];
  const vientos = windSpells(horas);
  const viento = vientos.find((w) => w.level === 'strong') ?? vientos[0];
  if (lluvia) xs.push(`Llueve ${range(lluvia)}`);
  if (hielo) {
    const donde = new Set(horas.filter((h) => h.cold && h.time >= hielo.from && h.time < hielo.to).map((h) => h.frioEn));
    const solo = donde.size === 1 ? [...donde][0] : undefined;
    xs.push(`Puede haber hielo ${solo === 'arriba' || solo === 'abajo' ? `${solo} ` : ''}${range(hielo)}`);
  }
  if (viento) xs.push(`${viento.level === 'strong' ? 'Rachas fuertes' : 'Rachas'} de hasta ${Math.round(viento.maxGust)} km/h`);
  if (!lluvia && quizas) xs.push(`Puede llover ${range(quizas)}`);
  if (!lluvia && !quizas && horas.some((h) => h.wetRoad)) xs.push('Suelo mojado');
  return xs.length ? `${xs.slice(0, 2).join('. ')}.` : 'Seco y sin rachas.';
}

/** Los DIAS días de una ruta. `ahora`: "YYYY-MM-DDTHH:MM" */
export function diasRuta(ruta: Ruta, todas: Horas, ahora: string): DiaRuta[] {
  const out: DiaRuta[] = [];
  let dia = ahora.slice(0, 10);
  for (let n = 0; n < DIAS; n++, dia = nextDay(dia)) {
    const { puesta } = sol(dia, { ...ruta.alto, timezone: TZ });
    const desde = n === 0 ? Math.max(DESDE_H, Number(ahora.slice(11, 13))) : DESDE_H;
    const fin = Number(puesta.slice(0, 2)); // la hora en que se pone el sol ya no cuenta
    const horas = todas.filter((h) => h.time.startsWith(dia) && hourOf(h.time) >= desde && hourOf(h.time) < fin);
    const d = new Date(`${dia}T12:00:00Z`).getUTCDay();
    const base = {
      dia,
      nombre: n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : semana(dia, 'long'),
      corto: n === 0 ? 'Hoy' : `${semana(dia, 'short')} ${Number(dia.slice(8))}`,
      finde: d === 0 || d === 6,
      orientativo: n >= LEJANO_DESDE,
      puesta,
    };
    const cabe = fin - desde;
    if (cabe < MINIMO_H || horas.length < cabe) {
      const acabado = cabe < MINIMO_H;
      out.push({ ...base, nota: null, rato: null, respuesta: acabado ? 'Queda poco día' : 'Sin previsión todavía', motivo: acabado ? `El sol se pone a las ${puesta}.` : '', temperaturas: null });
      continue;
    }
    const bueno = masLargo(horas, (h) => notaHora(h) === 'buena');
    const regular = masLargo(horas, (h) => notaHora(h) !== 'mala');
    const nota: Nota = dura(bueno) >= MINIMO_H ? 'buena' : dura(regular) >= MINIMO_H ? 'regular' : 'mala';
    const rato = nota === 'buena' ? bueno : nota === 'regular' ? regular : null;
    const temps = horas.flatMap((h) => [h.tempC, h.tempMax ?? null]).filter((t): t is number => t !== null);
    out.push({
      ...base,
      nota,
      rato,
      respuesta: rato ? `De ${rato.desde} a ${rato.hasta} h` : 'No es buen día',
      motivo: motivo(horas),
      temperaturas: temps.length ? `De ${Math.round(Math.min(...temps)) || 0}° a ${Math.round(Math.max(...temps)) || 0}°` : null,
    });
  }
  return out;
}

const ORDEN: Record<Nota, number> = { buena: 0, regular: 1, mala: 2 };
/** ¿Es `a` mejor día que `b`? La mejor nota y, a igual nota, el rato más largo */
function gana(a: DiaRuta, b: DiaRuta | null): boolean {
  if (!a.nota || !a.rato) return false;
  if (!b?.nota) return true;
  return a.nota === b.nota ? dura(a.rato) > dura(b.rato) : ORDEN[a.nota] < ORDEN[b.nota];
}

/** El mejor día (si empatan, el primero); null si ninguno vale */
export function mejorDia(dias: DiaRuta[]): DiaRuta | null {
  return dias.reduce<DiaRuta | null>((m, d) => (gana(d, m) ? d : m), null);
}

/** «Jueves, de 10 a 17 h» */
export function titularRuta(dias: DiaRuta[]): string {
  const m = mejorDia(dias);
  if (!m) return dias.some((d) => d.temperaturas) ? 'Ningún día es bueno' : 'Sin previsión todavía';
  return `${m.nombre}, ${m.respuesta.charAt(0).toLowerCase()}${m.respuesta.slice(1)}`;
}

/** La ruta con el mejor día de todas (a igualdad, la primera de la lista): para quien aún no ha elegido */
export function mejorRuta(porRuta: PorRuta, ahora: string): Ruta {
  let mejor = RUTAS[0];
  let dia: DiaRuta | null = null;
  for (const r of RUTAS) {
    const d = mejorDia(diasRuta(r, porRuta.get(r.id) ?? [], ahora));
    if (d && gana(d, dia)) [mejor, dia] = [r, d];
  }
  return mejor;
}
