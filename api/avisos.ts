/**
 * Avisos de diademoto (contenedor motobrief-avisos): antes de cada trayecto de los probadores
 * que los han activado, con la antelación que eligió cada uno (LEAD_MINUTES si no la cambió), si en ese trayecto llueve, puede llover, el suelo está
 * mojado, hay rachas o hace frío para que haya hielo. Si está seco, nada, salvo que lo hayan pedido.
 *
 * Cada TICK_MS mira qué trayectos empiezan dentro de esos minutos y no se han mirado todavía
 * ese día (ida_dia / vuelta_dia en la base de datos). Si hay alguno, pide la previsión de sus
 * zonas (salida y llegada) al nginx de la web (la misma /api/lluvia[/<zona>] con caché que ve
 * todo el mundo, por la red interna) y la evalúa con las mismas reglas que «Ida y vuelta»
 * (src/lib/commute.ts): lo peor del trayecto en las dos zonas. Si el proceso estuvo parado,
 * avisa igual mientras el trayecto no haya empezado.
 *
 * También envía los avisos de Mantenimiento (0.39.0): una vez al día, a la hora elegida, lo que se
 * acerca o ya toca de las motos de la cuenta (src/lib/avisos-moto.ts). Si no hay nada, nada.
 *
 * Y el «Avísame» de las quedadas (0.42.0): confirmación, cambios, víspera y si empeora (api/quedada-avisos.ts).
 *
 * Y el resumen del día (desde la 0.14.0): a la hora que eligió cada uno, los
 * días marcados, la respuesta de la portada para su zona (verdict, src/lib/verdict.ts), y una
 * línea con sus trayectos de hoy si ese dispositivo tiene avisos de «Ida y vuelta».
 *
 * Es el único contenedor de motobrief (nombre interno) con salida a Internet, y solo envía a los servicios de
 * push conocidos (allowedEndpoint en push.ts).
 */
import { writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import {
  clearSummaryTest,
  clearTest,
  deleteEndpoint,
  listAlerts,
  listMotoAvisos,
  listSummaries,
  markChecked,
  marcarMoto,
  markSummarySent,
  openDb,
  quitarPruebaMoto,
  vapidKeys,
  type AlertRow,
  type SummaryRow,
} from './db.ts';
import { sendPush, type PushResult } from './push.ts';
import { assess, type HourStatus } from '../src/lib/rules.ts';
import { coldTripText, nextDay, nowInZone, tripHours, tripStatusIn, tripText, tripZones, windText, type TripStatus } from '../src/lib/commute.ts';
import { COLD_ADVICE, verdict, type Verdict } from '../src/lib/verdict.ts';
import { selectView } from '../src/lib/view.ts';
import { fromOpenMeteo } from '../src/lib/sources/open-meteo.ts';
import { DEFAULT_ZONE, horarioDe, zoneApiPath, zoneById, zonePath } from '../src/lib/zones.ts';
import { LEAD_MINUTES, textoAntelacion } from '../src/lib/avisos.ts';
import { mensajeMoto, pendientes, type Avisado } from '../src/lib/avisos-moto.ts';
import { leerMotos } from '../src/lib/mantenimiento.ts';
import { leerRutas, RUTAS_API, rutasApi, type PorRuta, type ZonaRuta } from '../src/lib/rutas.ts';
import { avisarQuedadas } from './quedada-avisos.ts';

export { LEAD_MINUTES };

const TICK_MS = 20_000;

export type Kind = 'ida' | 'vuelta';

export interface DueTrip {
  kind: Kind;
  /** Día del trayecto, AAAA-MM-DD */
  day: string;
  /** HH:MM */
  time: string;
  /** Minutos que faltan para salir */
  minutesLeft: number;
}

const toMinutes = (dayTime: string) => Date.parse(`${dayTime}:00Z`) / 60_000;

/** 0 = lunes ... 6 = domingo */
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/**
 * Trayectos de un aviso que toca mirar ahora (`now`: "YYYY-MM-DDTHH:MM" de la zona): salen
 * dentro de su antelación, ese día de la semana está marcado y no se han mirado ya.
 * Se miran hoy y mañana porque un trayecto a las 0:20 se avisa la noche anterior.
 */
export function dueTrips(a: Pick<AlertRow, 'ida' | 'vuelta' | 'dias' | 'ida_dia' | 'vuelta_dia' | 'antelacion'>, now: string): DueTrip[] {
  const nowMin = toMinutes(now);
  const today = now.slice(0, 10);
  const due: DueTrip[] = [];
  for (const day of [today, nextDay(today)]) {
    if (a.dias[weekday(day)] !== '1') continue;
    for (const kind of ['ida', 'vuelta'] as const) {
      const start = toMinutes(`${day}T${a[kind]}`);
      const left = start - nowMin;
      if (left > 0 && left <= a.antelacion && a[`${kind}_dia`] !== day) due.push({ kind, day, time: a[kind], minutesLeft: left });
    }
  }
  return due;
}

/** "08:00" -> "a las 8:00"; "01:30" -> "a la 1:30" */
const at = (hhmm: string) => {
  const clock = hhmm.replace(/^0(\d)/, '$1');
  return `${clock.startsWith('1:') ? 'a la' : 'a las'} ${clock}`;
};

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export interface Message {
  title: string;
  body: string;
}

/** El aviso de un trayecto. Si no hay nada que avisar (seco, sin suelo mojado, rachas ni frío), null o, con `siempre`, que está seco */
export function tripMessage(kind: Kind, time: string, s: TripStatus, siempre = false): Message | null {
  const wind = windText(s);
  const cold = coldTripText(s);
  const extra = [wind, cold].filter(Boolean).map((t) => ` ${t}.`).join('');
  const trip = `${kind === 'ida' ? 'Ida' : 'Vuelta'} ${at(time)}`;
  let what: string;
  let body: string;
  // Con dos zonas, si lo peor está solo en una: «te mojas en Sabadell»
  const where = s.where ? ` en ${s.where}` : '';
  if (s.level === 'rain') {
    what = 'te mojas';
    body = `${s.rainMm > 0 ? `Lluvia en el trayecto: ${mm.format(s.rainMm)} mm` : `Lluvia muy probable (${s.maxProb} %)`}. Traje de agua y más distancia de frenado.`;
  } else if (s.level === 'maybe') {
    what = 'puede llover';
    body = `Probabilidad del ${s.maxProb} %. Llévate el traje de agua por si acaso.`;
    if (s.wetRoad) body += ' Además, el suelo sigue mojado.';
  } else if (s.wetRoad) {
    what = 'suelo mojado';
    body = 'Ha llovido hace poco: cuidado con la pintura, las tapas y las vías.';
  } else if (wind) {
    what = s.wind === 'strong' ? 'rachas fuertes' : 'rachas de viento';
    body = `${wind}. Cuidado al adelantar a camiones y en los puentes.${cold ? ` ${cold}.` : ''}`;
    return { title: `${trip}: ${what}`, body };
  } else if (cold && s.minTemp !== null) {
    what = 'frío, puede haber hielo';
    body = `${s.minTemp <= 0 ? 'Bajo cero' : `Hasta ${Math.round(s.minTemp)} °C`} en el trayecto. ${COLD_ADVICE}`;
    return { title: `${trip}: ${what}`, body };
  } else if (siempre) {
    const temp = s.minTemp == null ? '' : ` Unos ${Math.round(s.minTemp)} °C.`;
    return { title: `${trip}: seco`, body: `Ni lluvia, ni suelo mojado, ni rachas.${temp}` };
  } else {
    return null;
  }
  body += extra;
  return { title: `${trip}: ${what}${where}`, body };
}

const zoneName = (id: string) => zoneById(id)?.name ?? id;

/** "Sabadell ↔ Barcelona", o solo "Barcelona" si es la misma */
export function routeText(a: Pick<AlertRow, 'origen' | 'destino'>): string {
  return a.origen === a.destino ? zoneName(a.origen) : `${zoneName(a.origen)} ↔ ${zoneName(a.destino)}`;
}

export function testMessage(a: Pick<AlertRow, 'ida' | 'vuelta' | 'origen' | 'destino' | 'antelacion' | 'siempre'>): Message {
  const cuando = `Así te llegará el aviso, ${textoAntelacion(a.antelacion)} antes de salir (${at(a.ida)} y ${at(a.vuelta)}, ${routeText(a)})`;
  return {
    title: 'Avisos de diademoto activados',
    body: a.siempre
      ? `${cuando}, esté como esté el tiempo.`
      : `${cuando}, si va a llover, el suelo está mojado, hay rachas o puede haber hielo. Si está seco, nada.`,
  };
}

/** Al tocar el aviso se abre esta página (el service worker solo abre rutas de la propia web) */
const OPEN_URL = '/ida-y-vuelta';

// ---- Resumen del día ----

/** Si el proceso estuvo parado, el resumen se envía igual hasta esta cantidad de minutos tarde */
export const SUMMARY_LATE_MINUTES = 60;

/** ¿Ya es esa hora de hoy? Hasta una hora tarde */
function esLaHora(hora: string, now: string): boolean {
  const late = toMinutes(now) - toMinutes(`${now.slice(0, 10)}T${hora}`);
  return late >= 0 && late < SUMMARY_LATE_MINUTES;
}

/** ¿Toca enviar el resumen ahora? Día marcado, ya es la hora y no enviado hoy */
export function summaryDue(r: Pick<SummaryRow, 'hora' | 'dias' | 'enviado'>, now: string): boolean {
  const today = now.slice(0, 10);
  if (r.dias[weekday(today)] !== '1' || r.enviado === today) return false;
  return esLaHora(r.hora, now);
}

const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/**
 * Los trayectos de hoy que aún no han salido, de los avisos de ese dispositivo (si los tiene y
 * hoy es uno de sus días): "Ida a las 8:00: seco. Vuelta a las 18:00: llueve en Sabadell."
 */
export function tripsLine(
  a: Pick<AlertRow, 'ida' | 'vuelta' | 'minutos' | 'dias' | 'origen' | 'destino'>,
  zones: Map<string, Map<string, HourStatus>>,
  now: string,
): string | null {
  const today = now.slice(0, 10);
  if (a.dias[weekday(today)] !== '1') return null;
  const parts: string[] = [];
  for (const kind of ['ida', 'vuelta'] as const) {
    if (toMinutes(`${today}T${a[kind]}`) <= toMinutes(now)) continue;
    const s = tripStatusIn(zones, tripZones({ from: a.origen, to: a.destino }, kind), tripHours(today, a[kind], a.minutos));
    if (!s) continue;
    const wind = [windText(s), coldTripText(s)].filter(Boolean).map((t) => lowerFirst(t!)).join(', ');
    parts.push(`${kind === 'ida' ? 'Ida' : 'Vuelta'} ${at(a[kind])}: ${lowerFirst(tripText(s).label)}${wind ? `, ${wind}` : ''}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

/** "Sabadell: seco hasta las 18 h" + el detalle de la portada, las rachas y los trayectos */
export function summaryMessage(zoneName: string, v: Verdict, trips: string | null): Message {
  const body = [v.detail, v.wind ? `${v.wind}.` : '', v.cold ? `${v.cold}.` : '', trips ?? ''].filter(Boolean).join(' ');
  return { title: `${zoneName}: ${lowerFirst(v.headline)}`, body };
}

// ---- El proceso ----

interface Deps {
  db: DatabaseSync;
  privateJwk: string;
  /** Previsión de una zona (id de zones.ts), ya evaluada con sus reglas */
  loadForecast: (zone: string) => Promise<HourStatus[]>;
  send: (sub: Pick<AlertRow, 'endpoint' | 'p256dh' | 'auth'>, payload: unknown, ttlSeconds: number) => Promise<PushResult>;
  /** Previsión de las rutas (para las quedadas); sin ella, no se mira ninguna quedada */
  loadRutas?: (zona: ZonaRuta) => Promise<PorRuta>;
  /** Hora local ("YYYY-MM-DDTHH:MM") de una zona horaria */
  now: (timezone: string) => string;
  log: (msg: string) => void;
}

/** Una vuelta: avisos de prueba pendientes y trayectos que toca mirar */
export async function tick(d: Deps): Promise<void> {
  // Cada trayecto y cada resumen, con la hora de su ciudad (en Canarias, una menos); lo demás, con la de la Península
  const horas = new Map<string, string>();
  const ahoraEn = (id: string) => {
    const tz = horarioDe(id);
    if (!horas.has(tz)) horas.set(tz, d.now(tz));
    return horas.get(tz)!;
  };
  const now = ahoraEn(DEFAULT_ZONE.id);
  const alerts = listAlerts(d.db);
  // Cada zona se pide una vez por vuelta, y solo si algún trayecto o resumen la necesita
  const lists = new Map<string, HourStatus[]>();
  const forecasts = new Map<string, Map<string, HourStatus>>();
  const listFor = async (zone: string) => {
    if (!lists.has(zone)) lists.set(zone, await d.loadForecast(zone));
    return lists.get(zone)!;
  };
  const forecastFor = async (zone: string) => {
    if (!forecasts.has(zone)) forecasts.set(zone, new Map((await listFor(zone)).map((h) => [h.time, h])));
    return forecasts.get(zone)!;
  };
  for (const a of alerts) {
    const short = `aviso …${a.endpoint.slice(-8)}`;
    if (a.prueba) {
      clearTest(d.db, a.endpoint);
      const result = await d.send(a, { ...testMessage(a), url: OPEN_URL, tag: 'prueba' }, 3600);
      d.log(`${short}: prueba ${result}`);
      if (result === 'gone') {
        deleteEndpoint(d.db, a.endpoint);
        continue;
      }
    }
    for (const trip of dueTrips(a, ahoraEn(a.origen))) {
      // Sin previsión no se marca: se reintenta en la siguiente vuelta
      const zones = tripZones({ from: a.origen, to: a.destino }, trip.kind);
      let s: TripStatus | null = null;
      try {
        const byZone = new Map(await Promise.all(zones.map(async (z) => [z, await forecastFor(z)] as const)));
        s = tripStatusIn(byZone, zones, tripHours(trip.day, trip.time, a.minutos));
      } catch (err) {
        // Que falle una ciudad no deja sin aviso a los de las demás
        d.log((err as Error).message);
      }
      if (!s) {
        d.log(`${short}: sin previsión para ${trip.kind} del ${trip.day}`);
        continue;
      }
      markChecked(d.db, a.endpoint, trip.kind, trip.day);
      const msg = tripMessage(trip.kind, trip.time, s, Boolean(a.siempre));
      if (!msg) {
        d.log(`${short}: ${trip.kind} ${trip.day} ${trip.time} seco, sin aviso`);
        continue;
      }
      const result = await d.send(a, { ...msg, url: OPEN_URL, tag: `${trip.kind}-${trip.day}` }, trip.minutesLeft * 60);
      d.log(`${short}: ${trip.kind} ${trip.day} ${trip.time} «${msg.title}» ${result}`);
      if (result === 'gone') {
        deleteEndpoint(d.db, a.endpoint);
        break;
      }
    }
  }

  // Resumen del día (y los de prueba: el de ahora mismo, para ver cómo llega)
  const alertsByEndpoint = new Map(listAlerts(d.db).map((a) => [a.endpoint, a]));
  for (const r of listSummaries(d.db)) {
    const test = !!r.prueba;
    const zone = zoneById(r.zona) ?? DEFAULT_ZONE;
    const suya = ahoraEn(zone.id);
    const dia = suya.slice(0, 10);
    if (!test && !summaryDue(r, suya)) continue;
    const short = `resumen …${r.endpoint.slice(-8)}`;
    let msg: Message;
    try {
      const v = verdict(selectView(await listFor(zone.id), `${suya.slice(0, 13)}:00`));
      const a = alertsByEndpoint.get(r.endpoint);
      let trips: string | null = null;
      if (a) {
        const ids = [...new Set([a.origen, a.destino])];
        trips = tripsLine(a, new Map(await Promise.all(ids.map(async (z) => [z, await forecastFor(z)] as const))), ahoraEn(a.origen));
      }
      msg = summaryMessage(zone.name, v, trips);
    } catch (err) {
      // Sin previsión (o sin la hora de ahora): se reintenta en la siguiente vuelta
      d.log(`${short}: sin previsión de ${zone.id} (${(err as Error).message})`);
      continue;
    }
    if (test) clearSummaryTest(d.db, r.endpoint);
    else markSummarySent(d.db, r.endpoint, dia);
    const result = await d.send(r, { ...msg, url: zonePath(zone), tag: test ? 'resumen-prueba' : `resumen-${dia}` }, 2 * 3600);
    d.log(`${short}: ${test ? 'prueba' : dia} ${zone.id} «${msg.title}» ${result}`);
    if (result === 'gone') deleteEndpoint(d.db, r.endpoint);
  }

  // Mantenimiento
  const hoy = now.slice(0, 10);
  for (const r of listMotoAvisos(d.db)) {
    const toca = r.mirado !== hoy && esLaHora(r.hora, now);
    if (!toca && !r.prueba) continue;
    const short = `mantenimiento …${r.endpoint.slice(-8)}`;
    const motos = leerMotos(r.motos);
    if (r.prueba) {
      quitarPruebaMoto(d.db, r.endpoint);
      const result = await d.send(r, { ...pruebaMoto(r.hora, motos.length > 0), url: MOTO_URL, tag: 'moto-prueba' }, 3600);
      d.log(`${short}: prueba ${result}`);
      if (result === 'gone') {
        deleteEndpoint(d.db, r.endpoint);
        continue;
      }
    }
    if (!toca) continue;
    const { lista, avisado } = pendientes(motos, hoy, JSON.parse(r.avisado) as Avisado);
    if (!lista.length) {
      marcarMoto(d.db, r.endpoint, hoy, motos.length ? JSON.stringify(avisado) : r.avisado);
      continue;
    }
    // Antes de enviar: si algo se corta a medias, mejor perder un aviso que repetirlo cada 20 s
    marcarMoto(d.db, r.endpoint, hoy, r.avisado);
    const result = await d.send(r, { ...mensajeMoto(lista, motos.length > 1), url: MOTO_URL, tag: `moto-${hoy}` }, 12 * 3600);
    // En el log, sin lo que le pasa a la moto de nadie
    d.log(`${short}: ${hoy} ${lista.length} ${result}`);
    if (result === 'gone') deleteEndpoint(d.db, r.endpoint);
    // Si ha fallado no se da por avisado: mañana se vuelve a intentar
    else if (result === 'ok') marcarMoto(d.db, r.endpoint, hoy, JSON.stringify(avisado));
  }

  // Quedadas
  if (d.loadRutas) {
    await avisarQuedadas(
      { db: d.db, cargarRutas: d.loadRutas, enviar: d.send, olvidarEndpoint: (e) => deleteEndpoint(d.db, e), log: d.log },
      now,
    );
  }
}

const MOTO_URL = '/beta/mantenimiento';

export function pruebaMoto(hora: string, hayMoto: boolean): Message {
  return {
    title: 'Avisos de Mantenimiento activados',
    body: hayMoto
      ? `Así te llegarán, ${at(hora)}: solo los días en que algo de tu moto se acerque o ya toque.`
      : 'Aún no hay ninguna moto en tu cuenta: abre Mantenimiento con la cuenta iniciada y se guardará sola.',
  };
}

if (import.meta.main) {
  const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
  const { privateJwk } = vapidKeys(db);
  // La de Barcelona (/api/lluvia); las demás zonas cuelgan de ella (/api/lluvia/<zona>)
  const forecastUrl = process.env.FORECAST_URL ?? 'http://motobrief:8080/api/lluvia';
  const heartbeat = process.env.HEARTBEAT_FILE ?? '/tmp/latido';
  // La de las rutas de Cataluña (las demás zonas cuelgan de ella), con la misma caché de nginx; aquí se guarda 5 min para no pedirla en cada vuelta
  const rutasUrl = process.env.RUTAS_URL ?? forecastUrl.replace(/\/api\/lluvia$/, '/api/rutas');
  const rutas = new Map<ZonaRuta, { el: number; porRuta: PorRuta }>();
  const deps: Deps = {
    db,
    privateJwk,
    loadForecast: async (id) => {
      const zone = zoneById(id) ?? DEFAULT_ZONE;
      const url = forecastUrl + zoneApiPath(zone).slice(zoneApiPath(DEFAULT_ZONE).length);
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Previsión de ${zone.id}: HTTP ${res.status}`);
      return assess(fromOpenMeteo(await res.json(), zone.id).hours, zone.gusts);
    },
    loadRutas: async (zona) => {
      const hay = rutas.get(zona);
      if (hay && Date.now() - hay.el < 5 * 60_000) return hay.porRuta;
      const res = await fetch(rutasUrl + rutasApi(zona).slice(RUTAS_API.length), { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Previsión de las rutas: HTTP ${res.status}`);
      const porRuta = leerRutas(await res.json(), zona);
      rutas.set(zona, { el: Date.now(), porRuta });
      return porRuta;
    },
    send: async (a, payload, ttl) => {
      try {
        const { result, status } = await sendPush(a, payload, privateJwk, ttl);
        if (result !== 'ok') console.error(`Push ${status} (${new URL(a.endpoint).hostname})`);
        return result;
      } catch (err) {
        console.error(`Push falló (${new URL(a.endpoint).hostname}):`, (err as Error).message);
        return 'error';
      }
    },
    now: (timezone) => nowInZone(timezone),
    log: (msg) => console.log(msg),
  };
  console.log(`motobrief-avisos en marcha`);
  let running = false;
  const loop = async () => {
    if (running) return;
    running = true;
    try {
      await tick(deps);
      // Para el healthcheck del contenedor: la última vuelta que terminó bien
      writeFileSync(heartbeat, new Date().toISOString());
    } catch (err) {
      console.error('Vuelta fallida:', (err as Error).message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(loop, TICK_MS);
  loop();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      clearInterval(timer);
      db.close();
      process.exit(0);
    });
  }
}
