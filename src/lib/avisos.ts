/**
 * Avisos de «Ida y vuelta» (probadores), lado de la web. La API está en api/server.ts y quien
 * los envía es api/avisos.ts, con la antelación que elige cada uno (LEAD_MINUTES si no la cambia).
 */
import type { Commute } from './commute.ts';

/** Minutos antes de cada trayecto en que llega el aviso, mientras no se elija otra cosa */
export const LEAD_MINUTES = 45;
/** Lo que se puede elegir (0.39.0) */
export const ANTELACIONES = [
  [15, '15 minutos'],
  [30, '30 minutos'],
  [45, '45 minutos'],
  [60, '1 hora'],
  [90, '1 hora y media'],
  [120, '2 horas'],
] as const;
export const antelacionValida = (x: unknown): x is number => ANTELACIONES.some(([m]) => m === x);
export const textoAntelacion = (min: number) => ANTELACIONES.find(([m]) => m === min)?.[1] ?? `${min} minutos`;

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
 * - "ios-instalar": iPhone o iPad en Safari: solo con diademoto en la pantalla de inicio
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
  /** Minutos antes de salir, uno de ANTELACIONES */
  antelacion: number;
  /** Avisar también si está seco */
  siempre: boolean;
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

/** Sin `cuando` (al cambiar el trayecto en /trayecto), la antelación y lo demás se quedan como estaban */
export async function saveAlerts(
  sub: PushSubscription,
  c: Commute,
  dias: string,
  cuando: Partial<Pick<AlertSettings, 'antelacion' | 'siempre'>> = {},
): Promise<void> {
  await post(API, { ...cuando, suscripcion: sub.toJSON(), ida: c.ida, vuelta: c.vuelta, minutos: c.minutes, dias, origen: c.from, destino: c.to });
}

export async function removeAlerts(): Promise<void> {
  await post(`${API}/quitar`, {});
}

export async function testAlert(): Promise<void> {
  await post(`${API}/prueba`, {});
}
