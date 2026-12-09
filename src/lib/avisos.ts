/**
 * Avisos de «Ida y vuelta» (probadores), lado de la web. La API está en api/server.ts y quien
 * los envía es api/avisos.ts (LEAD_MINUTES antes de cada trayecto).
 */
import type { Commute } from './commute.ts';

/** Minutos antes de cada trayecto en que llega el aviso */
export const LEAD_MINUTES = 45;

/** Días de aviso: 7 caracteres 0/1, de lunes a domingo */
export const DEFAULT_DAYS = '1111100';
export const DAY_LABELS = [
  ['L', 'lunes'],
  ['M', 'martes'],
  ['X', 'miércoles'],
  ['J', 'jueves'],
  ['V', 'viernes'],
  ['S', 'sábado'],
  ['D', 'domingo'],
] as const;

export const validDays = (d: unknown): d is string => typeof d === 'string' && /^[01]{7}$/.test(d) && d.includes('1');

/**
 * Si este navegador puede recibir avisos:
 * - "ok": tiene push (Chrome, Firefox, Edge, Safari en Mac, la app instalada en iPhone)
 * - "ios-instalar": iPhone o iPad en Safari: solo con motobrief en la pantalla de inicio
 * - "no": no puede
 */
export type PushSupport = 'ok' | 'ios-instalar' | 'no';

export function pushSupport(env: { hasPush: boolean; iosBrowser: boolean }): PushSupport {
  if (env.hasPush) return 'ok';
  return env.iosBrowser ? 'ios-instalar' : 'no';
}

/** Clave pública VAPID (base64url) como la pide pushManager.subscribe */
export function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface AlertSettings {
  ida: string;
  vuelta: string;
  minutos: number;
  dias: string;
  origen: string;
  destino: string;
}

const API = '/api/beta/avisos';

async function post(path: string, body: unknown): Promise<Response> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** Clave VAPID y lo que tiene activado esta sesión */
export async function getAlerts(): Promise<{ clave: string; aviso: AlertSettings | null }> {
  const res = await fetch(API, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveAlerts(sub: PushSubscription, c: Commute, dias: string): Promise<void> {
  await post(API, { suscripcion: sub.toJSON(), ida: c.ida, vuelta: c.vuelta, minutos: c.minutes, dias, origen: c.from, destino: c.to });
}

export async function removeAlerts(): Promise<void> {
  await post(`${API}/quitar`, {});
}

export async function testAlert(): Promise<void> {
  await post(`${API}/prueba`, {});
}
