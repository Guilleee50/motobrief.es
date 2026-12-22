/** Lo común a las rutas de la API: cookies, respuestas y lectura de JSON (server.ts y cuenta-http.ts) */
import type { IncomingMessage, ServerResponse } from 'node:http';

export const COOKIE = '__Host-mb_beta';
/** Una suscripción de push son unos 500 bytes (el endpoint de Apple o Google y dos claves) */
const MAX_BODY = 2048;

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string | string[]> = {}) {
  const json = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  });
  res.end(json);
}

/** POST de la propia web con JSON; si no, null */
export async function readJson(req: IncomingMessage, max = MAX_BODY): Promise<Record<string, unknown> | null> {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return null;
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return null;
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > max) return null;
  }
  try {
    const data = JSON.parse(body || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}
