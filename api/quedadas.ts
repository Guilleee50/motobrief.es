/**
 * Quedadas (0.40.0): base de datos y rutas HTTP. La lógica común (qué vale, textos, previsión) está en
 * src/lib/quedadas.ts. Rutas (server.ts pasa aquí todo /api/quedadas...):
 *
 *   POST /api/quedadas            {ruta, dia, salida, vuelta} -> 200 {quedada, clave}; 400 si no vale;
 *                                 403 si hoy ya van muchas (desde esa conexión o en total)
 *   GET  /api/quedadas/<código>   -> 200 quedada; 404 si no existe (o ya pasó y se borró)
 *   POST /api/quedadas/<código>   {clave, ruta, dia, salida, vuelta} cambiarla, o {clave, cancelada}
 *                                 cancelarla o recuperarla -> 200 quedada; 403 sin la clave buena; 404
 *
 * - Se guarda: el código, la ruta, el día, las horas, cómo era antes del último cambio, si está
 *   cancelada y cuándo se creó y cambió. Ni nombres, ni texto libre, ni IP (los topes por conexión van
 *   en memoria: topes.ts). La clave para cambiarla, solo como SHA-256.
 * - Se borra al día siguiente de la quedada (limpiarQuedadas, cada hora desde server.ts).
 * - «Avísame» de cada quedada (probadores): api/quedada-avisos.ts.
 * - Topes contra abusos: por conexión (topes.ts) y en total (MAX_DIA, MAX_ACTIVAS).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { nowInZone } from '../src/lib/commute.ts';
import { ALFABETO, CLAVE_RE, CODIGO_RE, LARGO_CODIGO, leerDatos, TZ, type Datos, type Quedada } from '../src/lib/quedadas.ts';
import { conexion, type Topes } from './topes.ts';
import { COOKIE, readCookie, readJson, send } from './http.ts';
import { yaLoSabe } from './quedada-avisos.ts';

/** Que un fallo o un abuso no llene el disco: en un día normal se crearán unas pocas */
export const MAX_DIA = 500;
export const MAX_ACTIVAS = 5000;
const MAX_BODY = 1024;

export const ESQUEMA_QUEDADAS = `
  CREATE TABLE IF NOT EXISTS quedadas (
    codigo     TEXT PRIMARY KEY,
    clave_hash TEXT NOT NULL,      -- SHA-256 de la clave para cambiarla
    ruta       TEXT NOT NULL,
    dia        TEXT NOT NULL,      -- AAAA-MM-DD
    salida     TEXT NOT NULL,      -- HH:MM
    vuelta     TEXT NOT NULL,
    antes      TEXT,               -- JSON: {ruta, dia, salida, vuelta} antes del último cambio
    cancelada  INTEGER NOT NULL DEFAULT 0,
    creada     TEXT NOT NULL,
    cambiada   TEXT
  );
  CREATE INDEX IF NOT EXISTS quedadas_dia ON quedadas (dia);
`;

interface Fila {
  codigo: string;
  ruta: string;
  dia: string;
  salida: string;
  vuelta: string;
  antes: string | null;
  cancelada: number;
  cambiada: string | null;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const hoyEnMadrid = () => nowInZone(TZ).slice(0, 10);

function codigoNuevo(): string {
  return Array.from({ length: LARGO_CODIGO }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
}

function aQuedada(f: Fila): Quedada {
  let antes: Datos | null = null;
  try {
    antes = f.antes ? (JSON.parse(f.antes) as Datos) : null;
  } catch {
    antes = null;
  }
  return { codigo: f.codigo, ruta: f.ruta, dia: f.dia, salida: f.salida, vuelta: f.vuelta, cancelada: f.cancelada === 1, antes, cambiada: f.cambiada };
}

const COLUMNAS = 'codigo, ruta, dia, salida, vuelta, antes, cancelada, cambiada';

export function verQuedada(db: DatabaseSync, codigo: string): Quedada | null {
  if (!CODIGO_RE.test(codigo)) return null;
  const f = db.prepare(`SELECT ${COLUMNAS} FROM quedadas WHERE codigo = ?`).get(codigo) as Fila | undefined;
  return f ? aQuedada(f) : null;
}

/** Hoy ya se han creado muchas, o hay demasiadas por delante */
export function quedadasLlenas(db: DatabaseSync): boolean {
  const { n, nuevas } = db
    .prepare('SELECT count(*) AS n, count(CASE WHEN creada > ? THEN 1 END) AS nuevas FROM quedadas')
    .get(new Date(Date.now() - 24 * 3600_000).toISOString()) as { n: number; nuevas: number };
  return n >= MAX_ACTIVAS || nuevas >= MAX_DIA;
}

export function crearQuedada(db: DatabaseSync, datos: Datos): { quedada: Quedada; clave: string } {
  const clave = randomBytes(32).toString('base64url');
  // Con 6·10^14 códigos no se repiten, pero si pasara, otro
  for (;;) {
    const codigo = codigoNuevo();
    const r = db
      .prepare(
        `INSERT INTO quedadas (codigo, clave_hash, ruta, dia, salida, vuelta, creada)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (codigo) DO NOTHING`,
      )
      .run(codigo, sha256(clave), datos.ruta, datos.dia, datos.salida, datos.vuelta, new Date().toISOString());
    if (Number(r.changes) === 1) return { quedada: verQuedada(db, codigo)!, clave };
  }
}

export type Cambio = { datos: Datos } | { cancelada: boolean };

/** Con la clave buena, la quedada como queda. Si no existe, 'no'; si la clave no vale, 'clave' */
export function cambiarQuedada(db: DatabaseSync, codigo: string, clave: string, cambio: Cambio): Quedada | 'no' | 'clave' {
  if (!CODIGO_RE.test(codigo)) return 'no';
  const f = db.prepare(`SELECT ${COLUMNAS}, clave_hash FROM quedadas WHERE codigo = ?`).get(codigo) as (Fila & { clave_hash: string }) | undefined;
  if (!f) return 'no';
  if (!CLAVE_RE.test(clave) || sha256(clave) !== f.clave_hash) return 'clave';
  const ahora = new Date().toISOString();
  if ('cancelada' in cambio) {
    db.prepare('UPDATE quedadas SET cancelada = ?, cambiada = ? WHERE codigo = ?').run(cambio.cancelada ? 1 : 0, ahora, codigo);
  } else {
    const { datos } = cambio;
    const igual = datos.ruta === f.ruta && datos.dia === f.dia && datos.salida === f.salida && datos.vuelta === f.vuelta;
    if (!igual) {
      const antes = JSON.stringify({ ruta: f.ruta, dia: f.dia, salida: f.salida, vuelta: f.vuelta });
      db.prepare('UPDATE quedadas SET ruta = ?, dia = ?, salida = ?, vuelta = ?, antes = ?, cambiada = ? WHERE codigo = ?').run(
        datos.ruta,
        datos.dia,
        datos.salida,
        datos.vuelta,
        antes,
        ahora,
        codigo,
      );
    }
  }
  return verQuedada(db, codigo)!;
}

/** Las de días ya pasados (ayer o antes, en Madrid). Devuelve cuántas */
export function limpiarQuedadas(db: DatabaseSync, hoy = hoyEnMadrid()): number {
  return Number(db.prepare('DELETE FROM quedadas WHERE dia < ?').run(hoy).changes);
}

export async function rutaQuedadas(db: DatabaseSync, topes: Topes, req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const resto = path.slice('/api/quedadas'.length);
  if (req.method === 'POST') {
    const body = await readJson(req, MAX_BODY);
    if (!body) return send(res, 400, {});

    if (resto === '') {
      const datos = leerDatos(body, hoyEnMadrid());
      if (!datos) return send(res, 400, {});
      // La pone Cloudflare; a nginx no se llega por otro camino
      const desde = conexion(req.headers['cf-connecting-ip']);
      const motivo = topes.quedadas.lleno(desde) ? 'una conexión' : quedadasLlenas(db) ? 'en total' : null;
      if (motivo) {
        console.warn(`Tope de quedadas nuevas: ${motivo}`);
        return send(res, 403, {});
      }
      topes.quedadas.apuntar(desde);
      return send(res, 200, crearQuedada(db, datos));
    }

    const codigo = resto.slice(1);
    if (!/^\/[A-Z0-9]+$/.test(resto)) return send(res, 404);
    let cambio: Cambio;
    if (typeof body.cancelada === 'boolean' && Object.keys(body).length === 2) cambio = { cancelada: body.cancelada };
    else {
      // Las mismas reglas que al crearla: de hoy a MAX_DIAS_ANTES
      const datos = leerDatos(body, hoyEnMadrid());
      if (!datos) return send(res, 400, {});
      cambio = { datos };
    }
    // En una transacción: que motobrief-avisos no vea el cambio antes de saber quién lo hizo
    const token = readCookie(req.headers.cookie, COOKIE);
    let r: ReturnType<typeof cambiarQuedada>;
    db.exec('BEGIN IMMEDIATE');
    try {
      r = cambiarQuedada(db, codigo, String(body.clave ?? ''), cambio);
      // Si quien la cambia tiene «Avísame» en este navegador, no le llega el aviso de su propio cambio
      if (typeof r === 'object' && token) yaLoSabe(db, token, r);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    if (r === 'no') return send(res, 404, {});
    if (r === 'clave') return send(res, 403, {});
    return send(res, 200, r);
  }

  if (req.method === 'GET' && /^\/[A-Z0-9]+$/.test(resto)) {
    const q = verQuedada(db, resto.slice(1));
    return q ? send(res, 200, q) : send(res, 404, {});
  }
  return send(res, 404);
}
