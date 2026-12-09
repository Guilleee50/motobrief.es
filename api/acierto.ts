/**
 * Acierto de motobrief (contenedor motobrief-acierto, desde la 0.17.0): cada día, con lo que la
 * web enseñó de verdad, no con lo que diga Open-Meteo a posteriori.
 *
 * - Guarda la previsión: cada hora, la de la hora siguiente ("hoy", 1 h antes) y, a las 21:00,
 *   la de todo el día siguiente ("vispera"). La pide al nginx de la web por la red interna (la
 *   misma caché que ve todo el mundo) y la evalúa con las mismas reglas (rules.ts).
 * - Guarda lo medido: cada 30 min, las lecturas de Meteocat de las últimas 48 h (datos abiertos,
 *   sin clave): lluvia (variable 35), racha a 10 m (50) y temperatura mínima (42), de las
 *   estaciones de STATIONS. Las mismas que tools/comparar-zonas.py y tools/comparar-hielo.py.
 * - Compara los últimos WINDOW_DAYS días y lo da como métricas de Prometheus en /metrics
 *   (puerto 8081, solo en la red interna de motobrief; Prometheus se une a ella).
 *
 * Mismas cuentas que los scripts de tools/: «Lluvia» acierta si llueve (>= 0,2 mm) esa hora o la
 * de al lado; días de 6 a 23 h; rachas reales de 40 km/h o más; mañanas frías (de 5 a 10 h) si
 * el aire baja a 1 °C o menos, y aviso de frío de más si no bajó de 3 °C.
 *
 * Usa la base de datos de siempre (tablas previsiones y medidas): entra en la copia diaria.
 * Lo que sale a Internet: solo la consulta a Meteocat (METEOCAT_URL).
 */
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.ts';
import { nextDay, nowInZone } from '../src/lib/commute.ts';
import { assess, isCold, nextHour, type HourStatus } from '../src/lib/rules.ts';
import { fromOpenMeteo } from '../src/lib/sources/open-meteo.ts';
import { previousHour } from '../src/lib/time.ts';
import { DEFAULT_ZONE, zoneApiPath, zoneById } from '../src/lib/zones.ts';

/** Estaciones de Meteocat de cada zona (solo las zonas con una estación cerca) */
export const STATIONS: Record<string, string[]> = {
  barcelona: ['X4', 'X8'], // el Raval y Zona Universitària (como tools/comparar-modelos.py)
  badalona: ['WU'],
  'el-prat': ['XL'],
  castelldefels: ['YY'], // Viladecans
  martorell: ['XC'], // Castellbisbal
  'sant-cugat': ['XV'],
  sabadell: ['XF'],
  terrassa: ['YK'],
  mollet: ['XG'], // Parets
  granollers: ['YM'],
  mataro: ['YV'],
};

export const METEOCAT_URL = 'https://analisi.transparenciacatalunya.cat/resource/nzvn-apee.json';
export const VISPERA_HOUR = 21;
export const WINDOW_DAYS = 30;
export const KEEP_DAYS = 400;
const RAIN_MM = 0.2; // = THRESHOLDS.rainMm
const GUST_KMH = 40; // racha real que cuenta como «hubo rachas» (tools/comparar-viento.py)
const COLD_C = 1; // mañana fría de verdad
const WARM_C = 3; // por encima, el aviso de frío sobraba
const TICK_MS = 5 * 60_000;
const METEOCAT_EVERY_MS = 30 * 60_000;

export type Plazo = 'hoy' | 'vispera';
const PLAZOS: Plazo[] = ['hoy', 'vispera'];

const hourOfLocal = (now: string) => `${now.slice(0, 13)}:00`;

/** Qué horas toca guardar ahora (`now`: hora local con minutos) */
export function snapshotTargets(now: string): { plazo: Plazo; hours: string[] }[] {
  const targets: { plazo: Plazo; hours: string[] }[] = [{ plazo: 'hoy', hours: [nextHour(hourOfLocal(now))] }];
  if (Number(now.slice(11, 13)) >= VISPERA_HOUR) {
    const day = nextDay(now.slice(0, 10));
    targets.push({ plazo: 'vispera', hours: Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, '0')}:00`) });
  }
  return targets;
}

/** Guarda la previsión de esas horas, si aún no estaba (la primera que se vio es la que cuenta) */
export function saveForecast(db: DatabaseSync, zona: string, plazo: Plazo, hours: string[], statuses: HourStatus[], savedAt: string): number {
  const byTime = new Map(statuses.map((s) => [s.time, s]));
  const insert = db.prepare(
    `INSERT OR IGNORE INTO previsiones (zona, hora, plazo, guardada, nivel, mojado, mm, prob, viento, racha, temp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (const h of hours) {
    const s = byTime.get(h);
    if (!s) continue;
    n += Number(insert.run(zona, h, plazo, savedAt, s.level, s.wetRoad ? 1 : 0, s.rainMm, s.rainProb, s.wind, s.gustKmh, s.tempC).changes);
  }
  return n;
}

export function meteocatQuery(sinceUtc: Date): string {
  const codes = [...new Set(Object.values(STATIONS).flat())].map((c) => `'${c}'`).join(',');
  const since = sinceUtc.toISOString().slice(0, 19);
  const params = new URLSearchParams({
    $where: `codi_variable in ('35','50','42') AND codi_estacio in (${codes}) AND data_lectura >= '${since}'`,
    $select: 'codi_estacio,codi_variable,data_lectura,valor_lectura',
    $order: 'data_lectura',
    $limit: '50000',
  });
  return `${METEOCAT_URL}?${params}`;
}

export interface Measure {
  mm: number | null;
  racha: number | null;
  temp: number | null;
}

interface MeteocatRow {
  codi_estacio: string;
  codi_variable: string;
  data_lectura: string;
  valor_lectura: string;
}

/**
 * Lecturas semihorarias de Meteocat (hora UTC de la lectura) -> por zona y hora local. La lluvia
 * solo cuenta con las dos medias horas; la racha, la más fuerte; la temperatura, la más baja.
 * Con varias estaciones, la media de lluvia, la racha más fuerte y la temperatura más baja.
 * Devuelve también la hora UTC (ms) más reciente con la lluvia completa.
 */
export function parseMeteocat(rows: MeteocatRow[]): { byZone: Map<string, Map<string, Measure>>; latest: number | null } {
  const per = new Map<string, { mm: number; n: number; racha: number | null; temp: number | null }>();
  for (const r of rows) {
    const t = Date.parse(`${r.data_lectura.slice(0, 19)}Z`);
    const v = Number(r.valor_lectura);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const key = `${r.codi_estacio}|${t - (t % 3_600_000)}`;
    const e = per.get(key) ?? { mm: 0, n: 0, racha: null, temp: null };
    if (r.codi_variable === '35') {
      e.mm += v;
      e.n += 1;
    } else if (r.codi_variable === '50') e.racha = Math.max(e.racha ?? v, v);
    else if (r.codi_variable === '42') e.temp = Math.min(e.temp ?? v, v);
    per.set(key, e);
  }
  const byZone = new Map<string, Map<string, Measure>>();
  let latest: number | null = null;
  for (const [zona, codes] of Object.entries(STATIONS)) {
    const tz = (zoneById(zona) ?? DEFAULT_ZONE).timezone;
    const hours = new Set<number>();
    for (const key of per.keys()) {
      const [code, t] = key.split('|');
      if (codes.includes(code)) hours.add(Number(t));
    }
    const out = new Map<string, Measure>();
    for (const t of hours) {
      const es = codes.map((c) => per.get(`${c}|${t}`)).filter((e) => !!e);
      const rain = es.filter((e) => e.n === 2).map((e) => e.mm);
      const gusts = es.map((e) => e.racha).filter((g): g is number => g !== null);
      const temps = es.map((e) => e.temp).filter((x): x is number => x !== null);
      // Barcelona: media de las dos estaciones, solo si están las dos (como comparar-modelos.py)
      const mm = rain.length === codes.length ? Math.round((rain.reduce((a, b) => a + b, 0) / rain.length) * 100) / 100 : null;
      if (mm !== null) latest = Math.max(latest ?? t, t);
      out.set(hourOfLocal(nowInZone(tz, new Date(t))), {
        mm,
        racha: gusts.length ? Math.max(...gusts) : null,
        temp: temps.length ? Math.min(...temps) : null,
      });
    }
    byZone.set(zona, out);
  }
  return { byZone, latest };
}

export function saveMeasures(db: DatabaseSync, byZone: Map<string, Map<string, Measure>>): void {
  const upsert = db.prepare(
    `INSERT INTO medidas (zona, hora, mm, racha, temp) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (zona, hora) DO UPDATE SET
       mm = coalesce(excluded.mm, mm), racha = coalesce(excluded.racha, racha), temp = coalesce(excluded.temp, temp)`,
  );
  for (const [zona, hours] of byZone) for (const [hora, m] of hours) upsert.run(zona, hora, m.mm, m.racha, m.temp);
}

export interface Score {
  /** Horas con previsión y lluvia medida */
  horas: number;
  lluviaHoras: number;
  lluviaDetectadas: number;
  lluviaAvisos: number;
  lluviaFalsas: number;
  /** null sin lluvia ni avisos (no hay nada que puntuar) */
  csi: number | null;
  puedeHoras: number;
  puedeConLluvia: number;
  dias: number;
  diasLluvia: number;
  diasSinAviso: number;
  diasAvisoSeco: number;
  /** null en las zonas cuya estación no mide rachas (Badalona, Castelldefels, Granollers) */
  rachasHoras: number | null;
  rachasDetectadas: number | null;
  rachasAvisos: number | null;
  rachasFalsas: number | null;
  frioMananas: number;
  frioDetectadas: number;
  frioAvisos: number;
  frioFalsas: number;
}

interface ForecastRow {
  hora: string;
  nivel: string;
  viento: string;
  temp: number | null;
}

/** Compara la previsión de una zona y un plazo con lo medido, desde `since` (hora local) */
export function score(db: DatabaseSync, zona: string, plazo: Plazo, since: string): Score {
  const fc = new Map(
    (db.prepare('SELECT hora, nivel, viento, temp FROM previsiones WHERE zona = ? AND plazo = ? AND hora >= ?').all(zona, plazo, since) as unknown as ForecastRow[]).map(
      (r) => [r.hora, r],
    ),
  );
  const obs = new Map(
    (db.prepare('SELECT hora, mm, racha, temp FROM medidas WHERE zona = ? AND hora >= ?').all(zona, previousHour(since)) as unknown as (Measure & { hora: string })[]).map(
      (r) => [r.hora, r],
    ),
  );
  const near = (h: string) => [previousHour(h), h, nextHour(h)];
  const s: Score = {
    horas: 0, lluviaHoras: 0, lluviaDetectadas: 0, lluviaAvisos: 0, lluviaFalsas: 0, csi: null,
    puedeHoras: 0, puedeConLluvia: 0, dias: 0, diasLluvia: 0, diasSinAviso: 0, diasAvisoSeco: 0,
    rachasHoras: 0, rachasDetectadas: 0, rachasAvisos: 0, rachasFalsas: 0,
    frioMananas: 0, frioDetectadas: 0, frioAvisos: 0, frioFalsas: 0,
  };
  const rained = (h: string) => (obs.get(h)?.mm ?? 0) >= RAIN_MM;
  const gusty = (h: string) => (obs.get(h)?.racha ?? 0) >= GUST_KMH;
  const days = new Map<string, { rain: boolean; warned: boolean; rainWarned: boolean }>();
  const g = { horas: 0, detectadas: 0, avisos: 0, falsas: 0, medidas: 0 };

  for (const [h, f] of fc) {
    const o = obs.get(h);
    if (!o) continue;
    if (o.mm !== null) {
      s.horas += 1;
      const r = o.mm >= RAIN_MM;
      if (r) {
        s.lluviaHoras += 1;
        if (near(h).some((x) => fc.get(x)?.nivel === 'rain')) s.lluviaDetectadas += 1;
      }
      if (f.nivel === 'rain') {
        s.lluviaAvisos += 1;
        if (!near(h).some(rained)) s.lluviaFalsas += 1;
      }
      if (f.nivel === 'maybe') {
        s.puedeHoras += 1;
        if (near(h).some(rained)) s.puedeConLluvia += 1;
      }
      const hour = Number(h.slice(11, 13));
      if (hour >= 6) {
        const d = days.get(h.slice(0, 10)) ?? { rain: false, warned: false, rainWarned: false };
        d.rain ||= r;
        d.warned ||= f.nivel !== 'dry';
        d.rainWarned ||= f.nivel === 'rain';
        days.set(h.slice(0, 10), d);
      }
    }
    if (o.racha !== null) {
      g.medidas += 1;
      if (o.racha >= GUST_KMH) {
        g.horas += 1;
        if (near(h).some((x) => (fc.get(x)?.viento ?? 'calm') !== 'calm')) g.detectadas += 1;
      }
      if (f.viento !== 'calm') {
        g.avisos += 1;
        if (!near(h).some(gusty)) g.falsas += 1;
      }
    }
  }
  if (g.medidas > 0) {
    s.rachasHoras = g.horas;
    s.rachasDetectadas = g.detectadas;
    s.rachasAvisos = g.avisos;
    s.rachasFalsas = g.falsas;
  } else {
    s.rachasHoras = s.rachasDetectadas = s.rachasAvisos = s.rachasFalsas = null;
  }
  for (const d of days.values()) {
    s.dias += 1;
    if (d.rain) s.diasLluvia += 1;
    if (d.rain && !d.warned) s.diasSinAviso += 1;
    if (d.rainWarned && !d.rain) s.diasAvisoSeco += 1;
  }
  if (s.lluviaHoras + s.lluviaFalsas > 0) s.csi = Math.round((s.lluviaDetectadas / (s.lluviaHoras + s.lluviaFalsas)) * 1000) / 1000;

  // Mañanas (de 5 a 10 h) con las cinco horas medidas y previstas
  const mornings = new Set([...fc.keys()].map((h) => h.slice(0, 10)));
  for (const day of mornings) {
    const hs = [5, 6, 7, 8, 9].map((x) => `${day}T0${x}:00`);
    const temps = hs.map((h) => obs.get(h)?.temp ?? null);
    if (temps.some((t) => t === null) || hs.some((h) => !fc.has(h))) continue;
    const min = Math.min(...(temps as number[]));
    const warned = hs.some((h) => isCold(fc.get(h)!.temp));
    if (min <= COLD_C) {
      s.frioMananas += 1;
      if (warned) s.frioDetectadas += 1;
    }
    if (warned) {
      s.frioAvisos += 1;
      if (min > WARM_C) s.frioFalsas += 1;
    }
  }
  return s;
}

const METRICS: [keyof Score, string][] = [
  ['horas', 'Horas comparadas (con previsión y lluvia medida)'],
  ['lluviaHoras', 'Horas en que llovió (>= 0,2 mm)'],
  ['lluviaDetectadas', 'Horas en que llovió con «Lluvia» esa hora o la de al lado'],
  ['lluviaAvisos', 'Horas con «Lluvia»'],
  ['lluviaFalsas', 'Horas con «Lluvia» sin llover ni esa hora ni la de al lado'],
  ['csi', 'Acierto de «Lluvia» (CSI: detectadas / (horas con lluvia + falsas))'],
  ['puedeHoras', 'Horas con «Puede llover»'],
  ['puedeConLluvia', 'Horas con «Puede llover» en que llovió (esa hora o la de al lado)'],
  ['dias', 'Días comparados (de 6 a 23 h)'],
  ['diasLluvia', 'Días en que llovió'],
  ['diasSinAviso', 'Días en que llovió sin ningún aviso (ni «Lluvia» ni «Puede llover»)'],
  ['diasAvisoSeco', 'Días con «Lluvia» en que no llovió'],
  ['rachasHoras', 'Horas con rachas medidas de 40 km/h o más'],
  ['rachasDetectadas', 'De esas, con aviso de rachas esa hora o la de al lado'],
  ['rachasAvisos', 'Horas con aviso de rachas'],
  ['rachasFalsas', 'Horas con aviso de rachas sin rachas de 40 km/h ni esa hora ni la de al lado'],
  ['frioMananas', 'Mañanas (5 a 10 h) con el aire a 1 °C o menos'],
  ['frioDetectadas', 'De esas, con aviso de frío'],
  ['frioAvisos', 'Mañanas con aviso de frío'],
  ['frioFalsas', 'Mañanas con aviso de frío en que el aire no bajó de 3 °C'],
];

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export interface State {
  lastForecastSaved: number | null;
  latestMeasured: number | null;
  meteocatErrors: number;
  forecastErrors: number;
}

/** Texto de /metrics */
export function metricsText(scores: Map<string, Score>, st: State): string {
  const lines: string[] = [];
  for (const [key, help] of METRICS) {
    const name = `motobrief_acierto_${snake(key)}`;
    lines.push(`# HELP ${name} ${help}. Últimos ${WINDOW_DAYS} días.`, `# TYPE ${name} gauge`);
    for (const [label, s] of scores) {
      const v = s[key];
      if (v === null) continue;
      const [zona, plazo] = label.split('|');
      lines.push(`${name}{zona="${zona}",plazo="${plazo}"} ${v}`);
    }
  }
  const gauge = (name: string, help: string, v: number | null, type = 'gauge') => {
    if (v === null) return;
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, `${name} ${v}`);
  };
  gauge('motobrief_acierto_ultima_prevision_timestamp_seconds', 'Última vez que se guardó una previsión.', st.lastForecastSaved);
  gauge('motobrief_acierto_ultima_medida_timestamp_seconds', 'Hora (UTC, inicio) más reciente con la lluvia de Meteocat completa.', st.latestMeasured);
  gauge('motobrief_acierto_meteocat_errores_total', 'Consultas a Meteocat fallidas.', st.meteocatErrors, 'counter');
  gauge('motobrief_acierto_prevision_errores_total', 'Previsiones de una zona que no se pudieron pedir.', st.forecastErrors, 'counter');
  return `${lines.join('\n')}\n`;
}

export function allScores(db: DatabaseSync, now: string): Map<string, Score> {
  const since = `${new Date(Date.parse(`${now.slice(0, 10)}T00:00Z`) - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)}T00:00`;
  const out = new Map<string, Score>();
  for (const zona of Object.keys(STATIONS)) for (const plazo of PLAZOS) out.set(`${zona}|${plazo}`, score(db, zona, plazo, since));
  return out;
}

export function purge(db: DatabaseSync, now: string): void {
  const before = `${new Date(Date.parse(`${now.slice(0, 10)}T00:00Z`) - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)}T00:00`;
  db.prepare('DELETE FROM previsiones WHERE hora < ?').run(before);
  db.prepare('DELETE FROM medidas WHERE hora < ?').run(before);
}

if (import.meta.main) {
  const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
  const forecastUrl = process.env.FORECAST_URL ?? 'http://motobrief:8080/api/lluvia';
  const heartbeat = process.env.HEARTBEAT_FILE ?? '/tmp/latido';
  const state: State = { lastForecastSaved: null, latestMeasured: null, meteocatErrors: 0, forecastErrors: 0 };
  let metrics = metricsText(new Map(), state);
  let lastMeteocat = 0;
  let lastOk = 0;
  let lastPurgeDay = '';

  const loadForecast = async (zona: string) => {
    const zone = zoneById(zona)!;
    const res = await fetch(forecastUrl + zoneApiPath(zone).slice(zoneApiPath(DEFAULT_ZONE).length), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return assess(fromOpenMeteo(await res.json(), zona).hours, zone.gusts);
  };

  const tick = async () => {
    const now = nowInZone(DEFAULT_ZONE.timezone);
    const savedAt = new Date().toISOString();
    for (const zona of Object.keys(STATIONS)) {
      try {
        const statuses = await loadForecast(zona);
        for (const t of snapshotTargets(now)) saveForecast(db, zona, t.plazo, t.hours, statuses, savedAt);
        state.lastForecastSaved = Math.round(Date.now() / 1000);
      } catch (err) {
        state.forecastErrors += 1;
        console.error(`Previsión de ${zona}:`, (err as Error).message);
      }
    }
    if (Date.now() - lastMeteocat >= METEOCAT_EVERY_MS) {
      try {
        const res = await fetch(meteocatQuery(new Date(Date.now() - 48 * 3_600_000)), {
          headers: { 'User-Agent': 'motobrief-acierto' },
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { byZone, latest } = parseMeteocat((await res.json()) as MeteocatRow[]);
        saveMeasures(db, byZone);
        if (latest !== null) state.latestMeasured = Math.max(state.latestMeasured ?? 0, latest / 1000);
        lastMeteocat = Date.now();
      } catch (err) {
        state.meteocatErrors += 1;
        lastMeteocat = Date.now() - METEOCAT_EVERY_MS + 5 * 60_000; // reintento en 5 min
        console.error('Meteocat:', (err as Error).message);
      }
    }
    if (now.slice(0, 10) !== lastPurgeDay) {
      purge(db, now);
      lastPurgeDay = now.slice(0, 10);
    }
    metrics = metricsText(allScores(db, now), state);
  };

  let running = false;
  const loop = async () => {
    if (running) return;
    running = true;
    try {
      await tick();
      lastOk = Date.now();
      writeFileSync(heartbeat, new Date().toISOString());
    } catch (err) {
      console.error('Vuelta fallida:', (err as Error).message);
    } finally {
      running = false;
    }
  };

  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
      return res.end(metrics);
    }
    if (req.method === 'GET' && req.url === '/salud') {
      // Sano si la última vuelta (cada 5 min) terminó bien hace menos de 15 min
      res.writeHead(Date.now() - lastOk < 15 * 60_000 ? 200 : 503);
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(Number(process.env.PORT ?? 8081));
  console.log(`motobrief-acierto en marcha: ${Object.keys(STATIONS).length} zonas, cada ${TICK_MS / 60_000} min`);
  const timer = setInterval(loop, TICK_MS);
  loop();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      clearInterval(timer);
      server.close();
      db.close();
      process.exit(0);
    });
  }
}
