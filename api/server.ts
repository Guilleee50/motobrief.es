/**
 * API de invitaciones de motobrief. Solo la ve el nginx de la web (red Docker interna, sin
 * salida a Internet); nginx decide qué rutas le llegan:
 *
 *   GET /i/<código>     canjea la invitación: cookie de sesión y a /beta (o a /invitacion-no-valida)
 *   GET /api/beta/yo    200 {numero, nombre} si la cookie es de un probador; 401 si no.
 *                       nginx lo usa también con auth_request para proteger /beta
 *   GET /salud          healthcheck del contenedor
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { openDb, redeem, testerForSession } from './db.ts';

export const COOKIE = '__Host-mb_beta';
const COOKIE_MAX_AGE = 365 * 24 * 3600;

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

function send(res: ServerResponse, status: number, headers: Record<string, string> = {}, body = '') {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

export function handler(db: DatabaseSync) {
  return (req: IncomingMessage, res: ServerResponse) => {
    try {
      const path = (req.url ?? '/').split('?')[0];
      if (req.method !== 'GET') return send(res, 405, { Allow: 'GET' });
      const token = readCookie(req.headers.cookie, COOKIE);

      if (path.startsWith('/i/')) {
        const result = redeem(db, path.slice(3), token);
        if (!result.ok) return send(res, 303, { Location: '/invitacion-no-valida' });
        const headers: Record<string, string> = { Location: '/beta' };
        if (result.token) {
          headers['Set-Cookie'] =
            `${COOKIE}=${result.token}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
        }
        return send(res, 303, headers);
      }

      if (path === '/api/beta/yo') {
        const tester = testerForSession(db, token);
        if (!tester) return send(res, 401, { 'Content-Type': 'application/json' }, '{}');
        return send(res, 200, { 'Content-Type': 'application/json' }, JSON.stringify(tester));
      }

      if (path === '/salud') {
        db.prepare('SELECT 1').get();
        return send(res, 200, { 'Content-Type': 'text/plain' }, 'ok\n');
      }

      return send(res, 404);
    } catch (err) {
      console.error(err);
      return send(res, 500);
    }
  };
}

if (import.meta.main) {
  const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
  const port = Number(process.env.PORT ?? 8081);
  const server = createServer(handler(db)).listen(port, () => console.log(`motobrief-api en :${port}`));
  // docker stop: cerrar limpio para no dejar la base de datos a medias
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => server.close(() => (db.close(), process.exit(0))));
  }
}
