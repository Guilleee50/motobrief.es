/**
 * Avisos de motobrief (contenedor motobrief-avisos): LEAD_MINUTES antes de cada trayecto de
 * los probadores que los han activado, si en ese trayecto llueve, puede llover, el suelo está
 * mojado o hay rachas. Si está seco, nada.
 *
 * Cada TICK_MS mira qué trayectos empiezan dentro de LEAD_MINUTES y no se han mirado todavía
 * ese día (ida_dia / vuelta_dia en la base de datos). Si hay alguno, pide la previsión de sus
 * zonas (salida y llegada) al nginx de la web (la misma /api/lluvia[/<zona>] con caché que ve
 * todo el mundo, por la red interna) y la evalúa con las mismas reglas que «Ida y vuelta»
 * (src/lib/commute.ts): lo peor del trayecto en las dos zonas. Si el proceso estuvo parado,
 * avisa igual mientras el trayecto no haya empezado.
 *
 * Es el único contenedor de motobrief con salida a Internet, y solo envía a los servicios de
 * push conocidos (allowedEndpoint en push.ts).
 */
import { writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { clearTest, deleteEndpoint, listAlerts, markChecked, openDb, vapidKeys, type AlertRow } from './db.ts';
import { sendPush, type PushResult } from './push.ts';
import { assess, type HourStatus } from '../src/lib/rules.ts';
import { nextDay, nowInZone, tripHours, tripStatusIn, tripZones, windText, type TripStatus } from '../src/lib/commute.ts';
import { fromOpenMeteo } from '../src/lib/sources/open-meteo.ts';
import { DEFAULT_ZONE, zoneApiPath, zoneById } from '../src/lib/zones.ts';
import { LEAD_MINUTES } from '../src/lib/avisos.ts';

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
 * dentro de LEAD_MINUTES, ese día de la semana está marcado y no se han mirado ya.
 * Se miran hoy y mañana porque un trayecto a las 0:20 se avisa la noche anterior.
 */
export function dueTrips(a: Pick<AlertRow, 'ida' | 'vuelta' | 'dias' | 'ida_dia' | 'vuelta_dia'>, now: string): DueTrip[] {
  const nowMin = toMinutes(now);
  const today = now.slice(0, 10);
  const due: DueTrip[] = [];
  for (const day of [today, nextDay(today)]) {
    if (a.dias[weekday(day)] !== '1') continue;
    for (const kind of ['ida', 'vuelta'] as const) {
      const start = toMinutes(`${day}T${a[kind]}`);
      const left = start - nowMin;
      if (left > 0 && left <= LEAD_MINUTES && a[`${kind}_dia`] !== day) due.push({ kind, day, time: a[kind], minutesLeft: left });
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

/** El aviso de un trayecto; null si no hay nada que avisar (seco, sin suelo mojado ni rachas) */
export function tripMessage(kind: Kind, time: string, s: TripStatus): Message | null {
  const wind = windText(s);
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
    body = `${wind}. Cuidado al adelantar a camiones y en los puentes.`;
    return { title: `${trip}: ${what}`, body };
  } else {
    return null;
  }
  if (wind) body += ` ${wind}.`;
  return { title: `${trip}: ${what}${where}`, body };
}

const zoneName = (id: string) => zoneById(id)?.name ?? id;

/** "Sabadell ↔ Barcelona", o solo "Barcelona" si es la misma */
export function routeText(a: Pick<AlertRow, 'origen' | 'destino'>): string {
  return a.origen === a.destino ? zoneName(a.origen) : `${zoneName(a.origen)} ↔ ${zoneName(a.destino)}`;
}

export function testMessage(a: Pick<AlertRow, 'ida' | 'vuelta' | 'origen' | 'destino'>): Message {
  return {
    title: 'Avisos de motobrief activados',
    body: `Así te llegará el aviso, ${LEAD_MINUTES} minutos antes de salir (${at(a.ida)} y ${at(a.vuelta)}, ${routeText(a)}), si va a llover, el suelo está mojado o hay rachas. Si está seco, nada.`,
  };
}

/** Al tocar el aviso se abre esta página (el service worker solo abre rutas de la propia web) */
const OPEN_URL = '/beta/ida-y-vuelta';

// ---- El proceso ----

interface Deps {
  db: DatabaseSync;
  privateJwk: string;
  /** Previsión de una zona (id de zones.ts), ya evaluada con sus reglas */
  loadForecast: (zone: string) => Promise<HourStatus[]>;
  send: (a: AlertRow, payload: unknown, ttlSeconds: number) => Promise<PushResult>;
  now: () => string;
  log: (msg: string) => void;
}

/** Una vuelta: avisos de prueba pendientes y trayectos que toca mirar */
export async function tick(d: Deps): Promise<void> {
  const now = d.now();
  const alerts = listAlerts(d.db);
  // Cada zona se pide una vez por vuelta, y solo si algún trayecto la necesita
  const forecasts = new Map<string, Map<string, HourStatus>>();
  const forecastFor = async (zone: string) => {
    if (!forecasts.has(zone)) forecasts.set(zone, new Map((await d.loadForecast(zone)).map((h) => [h.time, h])));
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
    for (const trip of dueTrips(a, now)) {
      // Sin previsión no se marca: se reintenta en la siguiente vuelta
      const zones = tripZones({ from: a.origen, to: a.destino }, trip.kind);
      const byZone = new Map(await Promise.all(zones.map(async (z) => [z, await forecastFor(z)] as const)));
      const s = tripStatusIn(byZone, zones, tripHours(trip.day, trip.time, a.minutos));
      if (!s) {
        d.log(`${short}: sin previsión para ${trip.kind} del ${trip.day}`);
        continue;
      }
      markChecked(d.db, a.endpoint, trip.kind, trip.day);
      const msg = tripMessage(trip.kind, trip.time, s);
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
}

if (import.meta.main) {
  const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
  const { privateJwk } = vapidKeys(db);
  // La de Barcelona (/api/lluvia); las demás zonas cuelgan de ella (/api/lluvia/<zona>)
  const forecastUrl = process.env.FORECAST_URL ?? 'http://motobrief:8080/api/lluvia';
  const heartbeat = process.env.HEARTBEAT_FILE ?? '/tmp/latido';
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
    now: () => nowInZone(DEFAULT_ZONE.timezone),
    log: (msg) => console.log(msg),
  };
  console.log(`motobrief-avisos en marcha: ${LEAD_MINUTES} min antes de cada trayecto`);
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
