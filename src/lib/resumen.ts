/**
 * Resumen del día (hasta la 0.38.0, «de la mañana»; probadores, desde la 0.14.0), lado de la web: a la hora elegida, la
 * respuesta de la portada para una zona. La API está en api/server.ts y quien lo envía es
 * api/avisos.ts.
 */
import { DEFAULT_DAYS } from './avisos.ts';
import { DEFAULT_ZONE, zoneById } from './zones.ts';

/** Horas que se pueden elegir: de 5:00 a 22:00, cada 15 min (hasta la 0.38.0, solo por la mañana) */
export const SUMMARY_TIMES: string[] = [];
for (let m = 5 * 60; m <= 22 * 60; m += 15) {
  SUMMARY_TIMES.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
}

export interface SummarySettings {
  /** "HH:MM", una de SUMMARY_TIMES */
  hora: string;
  /** id de zones.ts */
  zona: string;
  /** 7 caracteres 0/1, de lunes a domingo */
  dias: string;
}

export const DEFAULT_SUMMARY: SummarySettings = { hora: '07:30', zona: DEFAULT_ZONE.id, dias: DEFAULT_DAYS };

export const validSummaryTime = (h: unknown): h is string => typeof h === 'string' && SUMMARY_TIMES.includes(h);
export const validZone = (z: unknown): z is string => typeof z === 'string' && zoneById(z) !== undefined;

/** "07:30" -> "7:30" */
export const clock = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1');

const API = '/api/beta/resumen';

async function post(path: string, body: unknown): Promise<void> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Clave VAPID y lo que tiene activado esta sesión */
export async function getSummary(): Promise<{ clave: string; resumen: SummarySettings | null }> {
  const res = await fetch(API, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveSummary(sub: PushSubscription, s: SummarySettings): Promise<void> {
  await post(API, { suscripcion: sub.toJSON(), ...s });
}

export async function removeSummary(): Promise<void> {
  await post(`${API}/quitar`, {});
}

export async function testSummary(): Promise<void> {
  await post(`${API}/prueba`, {});
}
