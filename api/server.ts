/**
 * API de invitaciones de motobrief. Solo la ve el nginx de la web (red Docker interna, sin
 * salida a Internet); nginx decide qué rutas le llegan:
 *
 *   POST /api/beta/aceptar   {"codigo": enlace, código de invitación o código para la app}
 *                            -> 200 {numero, nombre} y cookie de sesión; 404 si no vale
 *   POST /api/beta/app       código XXXX-XXXX para usar la invitación en otro navegador
 *                            (la app del móvil); solo con sesión. 409 si ya tiene app
 *   POST /api/beta/mudanza   {codigo}: código de un solo uso para llevarse esta sesión a
 *                            diademoto.com (desde motobrief.es); solo con sesión
 *   POST /api/beta/mudanza/aceptar {"codigo"}: lo canjea en el dominio nuevo -> 200 {numero,
 *                            nombre} y cookie (la sesión vieja deja de valer); 404 si no vale
 *   GET  /api/beta/yo        200 {numero, nombre, app} si la cookie es de un probador; 401 si no.
 *                            nginx lo usa también con auth_request para proteger /beta
 *   GET  /api/beta/avisos    {clave, aviso}: clave pública VAPID y lo que tiene activado esta
 *                            sesión (o null). Solo con sesión
 *   POST /api/beta/avisos    {suscripcion: {endpoint, keys: {p256dh, auth}}, ida, vuelta, minutos,
 *                            dias, origen, destino}: activa o actualiza los avisos de esta sesión
 *                            (sin origen ni destino, Barcelona, como antes de la 0.13.0)
 *   POST /api/beta/avisos/quitar   los desactiva (y borra lo guardado)
 *   POST /api/beta/avisos/prueba   pide un aviso de prueba (lo envía motobrief-avisos)
 *   GET  /api/beta/resumen   {clave, resumen}: igual, para el resumen de la mañana
 *   POST /api/beta/resumen   {suscripcion, hora, zona, dias}: activa o actualiza el resumen
 *   POST /api/beta/resumen/quitar, /api/beta/resumen/prueba   como los de avisos
 *   GET  /salud              healthcheck del contenedor
 *
 * Los POST solo se aceptan desde la propia web: JSON (otra web no puede mandarlo sin
 * permiso CORS, que no damos) y, si el navegador lo dice, Sec-Fetch-Site same-origin.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  AppAlreadyLinked,
  acceptMove,
  alertFor,
  appLinked,
  createMove,
  createPairing,
  deleteAlert,
  deleteSummary,
  openDb,
  redeem,
  requestSummaryTest,
  requestTest,
  saveAlert,
  saveSummary,
  summaryFor,
  testerForSession,
  validDays,
  vapidKeys,
} from './db.ts';
import { allowedEndpoint, validKeys } from './push.ts';
import { parseCommute } from '../src/lib/commute.ts';
import { validSummaryTime, validZone } from '../src/lib/resumen.ts';

/** Suscripción de push válida y de un servicio conocido: {endpoint, p256dh, auth}; si no, null */
function pushSubscription(raw: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const sub = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
  const endpoint = sub?.endpoint;
  if (typeof endpoint !== 'string' || endpoint.length > 1024 || !allowedEndpoint(endpoint)) return null;
  if (!validKeys(sub?.keys?.p256dh, sub?.keys?.auth)) return null;
  return { endpoint, p256dh: sub!.keys!.p256dh as string, auth: sub!.keys!.auth as string };
}

export const COOKIE = '__Host-mb_beta';
const COOKIE_MAX_AGE = 365 * 24 * 3600;
/** Una suscripción de push son unos 500 bytes (el endpoint de Apple o Google y dos claves) */
const MAX_BODY = 2048;

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  const json = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  });
  res.end(json);
}

/** POST de la propia web con JSON; si no, null */
async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return null;
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return null;
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) return null;
  }
  try {
    const data = JSON.parse(body || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function handler(db: DatabaseSync) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const path = (req.url ?? '/').split('?')[0];
      const token = readCookie(req.headers.cookie, COOKIE);
      const route = `${req.method} ${path}`;
      let body: Record<string, unknown> | null = null;

      if (route === 'POST /api/beta/aceptar' || route === 'POST /api/beta/mudanza/aceptar') {
        const data = await readJson(req);
        if (!data) return send(res, 400, {});
        const codigo = String(data.codigo ?? '');
        const result = route === 'POST /api/beta/aceptar' ? redeem(db, codigo, token) : acceptMove(db, codigo, token);
        if (!result.ok) return send(res, 404, {});
        const headers: Record<string, string> = {};
        if (result.token) {
          headers['Set-Cookie'] =
            `${COOKIE}=${result.token}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
        }
        return send(res, 200, result.tester, headers);
      }

      if (route === 'POST /api/beta/app') {
        if (!(await readJson(req))) return send(res, 400, {});
        const tester = testerForSession(db, token);
        if (!tester) return send(res, 401, {});
        try {
          return send(res, 200, createPairing(db, tester.numero));
        } catch (err) {
          if (err instanceof AppAlreadyLinked) return send(res, 409, {});
          throw err;
        }
      }

      if (route === 'POST /api/beta/mudanza') {
        if (!(await readJson(req))) return send(res, 400, {});
        const move = token ? createMove(db, token) : null;
        return move ? send(res, 200, move) : send(res, 401, {});
      }

      if (route === 'GET /api/beta/yo') {
        const tester = testerForSession(db, token);
        return tester ? send(res, 200, { ...tester, app: appLinked(db, tester.numero) }) : send(res, 401, {});
      }

      if (path === '/api/beta/avisos' || path.startsWith('/api/beta/avisos/')) {
        if (req.method === 'POST') {
          body = await readJson(req);
          if (!body) return send(res, 400, {});
        }
        const tester = testerForSession(db, token);
        if (!tester || !token) return send(res, 401, {});

        if (route === 'GET /api/beta/avisos') {
          return send(res, 200, { clave: vapidKeys(db).publicKey, aviso: alertFor(db, token) });
        }
        if (route === 'POST /api/beta/avisos') {
          const sub = body?.suscripcion as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
          const commute = parseCommute({
            ida: body?.ida,
            vuelta: body?.vuelta,
            minutes: body?.minutos,
            from: body?.origen,
            to: body?.destino,
          });
          const endpoint = sub?.endpoint;
          if (
            !commute ||
            !validDays(body?.dias) ||
            typeof endpoint !== 'string' ||
            endpoint.length > 1024 ||
            !allowedEndpoint(endpoint) ||
            !validKeys(sub?.keys?.p256dh, sub?.keys?.auth)
          ) {
            return send(res, 400, {});
          }
          saveAlert(
            db,
            token,
            { endpoint, p256dh: sub!.keys!.p256dh as string, auth: sub!.keys!.auth as string },
            {
              ida: commute.ida,
              vuelta: commute.vuelta,
              minutos: commute.minutes,
              dias: body!.dias as string,
              origen: commute.from,
              destino: commute.to,
            },
          );
          return send(res, 200, { aviso: alertFor(db, token) });
        }
        if (route === 'POST /api/beta/avisos/quitar') {
          deleteAlert(db, token);
          return send(res, 200, {});
        }
        if (route === 'POST /api/beta/avisos/prueba') {
          return requestTest(db, token) ? send(res, 200, {}) : send(res, 404, {});
        }
        return send(res, 404);
      }

      if (path === '/api/beta/resumen' || path.startsWith('/api/beta/resumen/')) {
        if (req.method === 'POST') {
          body = await readJson(req);
          if (!body) return send(res, 400, {});
        }
        const tester = testerForSession(db, token);
        if (!tester || !token) return send(res, 401, {});

        if (route === 'GET /api/beta/resumen') {
          return send(res, 200, { clave: vapidKeys(db).publicKey, resumen: summaryFor(db, token) });
        }
        if (route === 'POST /api/beta/resumen') {
          const sub = pushSubscription(body?.suscripcion);
          if (!sub || !validSummaryTime(body?.hora) || !validZone(body?.zona) || !validDays(body?.dias)) {
            return send(res, 400, {});
          }
          saveSummary(db, token, sub, { hora: body!.hora as string, zona: body!.zona as string, dias: body!.dias as string });
          return send(res, 200, { resumen: summaryFor(db, token) });
        }
        if (route === 'POST /api/beta/resumen/quitar') {
          deleteSummary(db, token);
          return send(res, 200, {});
        }
        if (route === 'POST /api/beta/resumen/prueba') {
          return requestSummaryTest(db, token) ? send(res, 200, {}) : send(res, 404, {});
        }
        return send(res, 404);
      }

      if (route === 'GET /salud') {
        db.prepare('SELECT 1').get();
        return send(res, 200, 'ok');
      }

      return send(res, 404);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) send(res, 500);
      else res.end();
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
