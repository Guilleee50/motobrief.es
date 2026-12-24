/**
 * Invitaciones y sesiones de probadores, en SQLite (node:sqlite, sin dependencias).
 *
 * - Una invitación es un enlace personal /i/<código> con el nombre de pila del probador.
 *   Se acepta (botón en la página, no al abrir el enlace: las vistas previas de WhatsApp y
 *   compañía no gastan nada) en MAX_DEVICES navegadores; cada uno recibe su sesión (cookie).
 * - Código para la app: desde un navegador que ya es probador se pide un código corto
 *   (XXXX-XXXX, PAIR_MINUTES minutos, un solo uso) para meterlo en otro, p. ej. la app
 *   instalada en iPhone, que no comparte cookies con Safari. Gasta un dispositivo al usarse.
 *   Una sola app por invitación: pedir otro código anula el anterior, y una vez usado ya no
 *   se pueden pedir más (invitaciones.app; se libera con freeApp, p. ej. al cambiar de móvil).
 * - Ni códigos ni sesiones se guardan en claro: solo su SHA-256. Si la base de datos se
 *   filtrara, no serviría para entrar. Por eso el enlace solo se ve al crear la invitación.
 * - Avisos (desde la 0.11.0): por cada navegador que los activa, su suscripción de push
 *   (endpoint y claves que da el navegador), las horas de ida y vuelta, lo que tarda y los
 *   días. Van ligados a la sesión: se borran al desactivarlos, al revocar la invitación o si
 *   el servicio de push dice que la suscripción ya no existe. Los envía api/avisos.ts.
 * - Resumen del día (desde la 0.14.0): igual, con la hora, la zona y los días (tabla
 *   resumenes, aparte: se puede tener uno sin el otro; el mismo navegador usa la misma suscripción).
 * - Mudanza (0.20.0, de motobrief.es a diademoto.com): desde una sesión del dominio viejo se
 *   pide un código (MOVE_MINUTES minutos, un solo uso) que el dominio nuevo canjea. La sesión
 *   cambia de token y se lleva sus avisos y su resumen: no gasta dispositivo y la cookie vieja
 *   deja de valer. Libera la app (invitaciones.app) para poder instalar la nueva.
 * - «Avísame» de una quedada (0.42.0): tabla quedada_avisos, ver api/quedada-avisos.ts.
 * - Avisos de Mantenimiento (0.39.0): igual, con la hora (tabla mantenimientos). Las motos se leen de la
 *   cuenta, así que van ligados también a la sesión de la cuenta: al salir de ella se borran.
 * - Cuentas (0.34.0): en las tablas cuenta*, ver api/cuentas.ts.
 * - Quedadas (0.40.0): tabla quedadas, ver api/quedadas.ts. Sin nada de quién las crea.
 * - Nada más: ni IP, ni navegador, ni email.
 *
 * La usan dos procesos (api/server.ts y api/avisos.ts, en contenedores distintos con el
 * mismo volumen): busy_timeout para que esperen si coinciden. Sin WAL a propósito: la copia de
 * seguridad abre la base en solo lectura y con WAL podría fallar si nadie la tiene abierta.
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { ESQUEMA_CUENTAS } from './cuentas.ts';
import { ESQUEMA_QUEDADAS } from './quedadas.ts';
import { ESQUEMA_QUEDADA_AVISOS } from './quedada-avisos.ts';
import { LEAD_MINUTES } from '../src/lib/avisos.ts';
import { MOTO_KEY } from '../src/lib/mantenimiento.ts';
import { generateVapidKeys, vapidPublicKey } from './push.ts';

export const MAX_DEVICES = 3;

/** Código de invitación: 16 bytes aleatorios en base64url (22 caracteres) */
export const CODE_RE = /^[A-Za-z0-9_-]{22}$/;
/** Código para la app: 8 caracteres sin los que se confunden (0/O, 1/I/L, U) */
export const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const PAIR_RE = new RegExp(`^[${PAIR_ALPHABET}]{8}$`);
export const PAIR_MINUTES = 15;
/** Sesión: 32 bytes aleatorios en base64url (43 caracteres) */
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Nombre de pila: letras (con tildes), espacios, guion y apóstrofo; hasta 30 */
export const NAME_RE = /^[\p{L}][\p{L} '’-]{0,29}$/u;

export interface Tester {
  numero: number;
  nombre: string;
}

export interface InvitationRow extends Tester {
  creada: string;
  revocada: string | null;
  app: string | null;
  dispositivos: number;
  ultima_visita: string | null;
}

/** Ya se usó un código para la app con esta invitación */
export class AppAlreadyLinked extends Error {}

export type Redeem =
  | { ok: true; token: string | null; tester: Tester }
  | { ok: false };

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** Identificador de una sesión en la base de datos (nunca el token en claro) */
export const sessionHash = sha256;
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS invitaciones (
      numero      INTEGER PRIMARY KEY,
      codigo_hash TEXT NOT NULL UNIQUE,
      nombre      TEXT NOT NULL,
      creada      TEXT NOT NULL,
      revocada    TEXT,
      app         TEXT  -- cuándo se usó su código para la app (una sola por invitación)
    );
    CREATE TABLE IF NOT EXISTS vinculos (
      codigo_hash TEXT PRIMARY KEY,
      numero      INTEGER NOT NULL REFERENCES invitaciones(numero) ON DELETE CASCADE,
      caduca      TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sesiones (
      token_hash TEXT PRIMARY KEY,
      numero     INTEGER NOT NULL REFERENCES invitaciones(numero) ON DELETE CASCADE,
      creada     TEXT NOT NULL,
      vista      TEXT NOT NULL  -- último día (AAAA-MM-DD) que entró en /beta
    );
    -- Mudanza a diademoto.com (0.20.0): código de un solo uso para llevarse una sesión de
    -- motobrief.es al dominio nuevo (las cookies son de cada dominio)
    CREATE TABLE IF NOT EXISTS mudanzas (
      codigo_hash TEXT PRIMARY KEY,
      token_hash  TEXT NOT NULL REFERENCES sesiones(token_hash) ON DELETE CASCADE,
      caduca      TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS avisos (
      token_hash TEXT PRIMARY KEY REFERENCES sesiones(token_hash) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      ida        TEXT NOT NULL,     -- HH:MM
      vuelta     TEXT NOT NULL,
      minutos    INTEGER NOT NULL,  -- lo que tarda cada trayecto
      dias       TEXT NOT NULL,     -- 7 caracteres 0/1, de lunes a domingo
      origen     TEXT NOT NULL DEFAULT 'barcelona',  -- zona de salida (src/lib/zones.ts)
      destino    TEXT NOT NULL DEFAULT 'barcelona',  -- zona de llegada
      creada     TEXT NOT NULL,
      ida_dia    TEXT,              -- último día (AAAA-MM-DD) cuya ida ya se miró
      vuelta_dia TEXT,
      prueba     TEXT,              -- aviso de prueba pedido, pendiente de enviar
      antelacion INTEGER NOT NULL DEFAULT ${LEAD_MINUTES},  -- minutos antes de salir (0.39.0)
      siempre    INTEGER NOT NULL DEFAULT 0    -- 1: avisar también si está seco (0.39.0)
    );
    CREATE TABLE IF NOT EXISTS resumenes (
      token_hash TEXT PRIMARY KEY REFERENCES sesiones(token_hash) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      hora       TEXT NOT NULL,     -- HH:MM
      zona       TEXT NOT NULL,     -- id de src/lib/zones.ts
      dias       TEXT NOT NULL,     -- 7 caracteres 0/1, de lunes a domingo
      creada     TEXT NOT NULL,
      enviado    TEXT,              -- último día (AAAA-MM-DD) que se envió (o se intentó)
      prueba     TEXT               -- resumen de prueba pedido, pendiente de enviar
    );
    -- Acierto (api/acierto.ts, desde la 0.17.0): lo que la web enseñó para cada hora y lo que
    -- midió Meteocat. Horas locales de la zona ("YYYY-MM-DDTHH:00", la hora en que empieza).
    CREATE TABLE IF NOT EXISTS previsiones (
      zona     TEXT NOT NULL,
      hora     TEXT NOT NULL,
      plazo    TEXT NOT NULL,   -- 'hoy' (1 h antes) o 'vispera' (a las 21:00 del día anterior)
      guardada TEXT NOT NULL,
      nivel    TEXT NOT NULL,   -- dry, maybe o rain (rules.ts)
      mojado   INTEGER NOT NULL,
      mm       REAL NOT NULL,
      prob     INTEGER,
      viento   TEXT NOT NULL,   -- calm, gusts o strong
      racha    REAL,
      temp     REAL,
      PRIMARY KEY (zona, hora, plazo)
    );
    CREATE TABLE IF NOT EXISTS medidas (
      zona  TEXT NOT NULL,
      hora  TEXT NOT NULL,
      mm    REAL,               -- media de las estaciones de la zona
      racha REAL,               -- km/h, la más fuerte
      temp  REAL,               -- °C, la más baja
      PRIMARY KEY (zona, hora)
    );
    -- Resumen de cada mes (0.45.0): no se borra, así queda el histórico cuando se borran las horas
    CREATE TABLE IF NOT EXISTS acierto_meses (
      zona  TEXT NOT NULL,
      mes   TEXT NOT NULL,      -- 2026-12
      plazo TEXT NOT NULL,
      datos TEXT NOT NULL,      -- JSON con las cuentas (Score, api/acierto.ts)
      PRIMARY KEY (zona, mes, plazo)
    );
    -- Claves VAPID (con las que motobrief firma sus avisos)
    CREATE TABLE IF NOT EXISTS ajustes (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );
    ${ESQUEMA_CUENTAS}
    ${ESQUEMA_QUEDADAS}
    CREATE TABLE IF NOT EXISTS mantenimientos (
      token_hash    TEXT PRIMARY KEY REFERENCES sesiones(token_hash) ON DELETE CASCADE,
      cuenta_sesion INTEGER NOT NULL REFERENCES cuenta_sesiones(id) ON DELETE CASCADE,
      endpoint      TEXT NOT NULL UNIQUE,
      p256dh        TEXT NOT NULL,
      auth          TEXT NOT NULL,
      hora          TEXT NOT NULL,              -- HH:MM
      creada        TEXT NOT NULL,
      mirado        TEXT,                       -- último día (AAAA-MM-DD) que se miró
      avisado       TEXT NOT NULL DEFAULT '{}', -- JSON: hasta qué hito se ha avisado de cada tarea
      prueba        TEXT
    );
    ${ESQUEMA_QUEDADA_AVISOS}
  `);
  // Bases de datos de la 0.6/0.7.0, sin la columna app
  const columns = db.prepare('PRAGMA table_info(invitaciones)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'app')) db.exec('ALTER TABLE invitaciones ADD COLUMN app TEXT');
  // Avisos de antes de la 0.13.0, sin zonas: eran de Barcelona. Dos procesos abren la base de
  // datos a la vez (API y avisos): si el otro ya ha añadido la columna, no pasa nada
  const alertColumns = (db.prepare('PRAGMA table_info(avisos)').all() as { name: string }[]).map((c) => c.name);
  // Y de antes de la 0.39.0, sin antelación: siguen como estaban
  for (const [col, tipo] of [
    ['origen', "TEXT NOT NULL DEFAULT 'barcelona'"],
    ['destino', "TEXT NOT NULL DEFAULT 'barcelona'"],
    ['antelacion', `INTEGER NOT NULL DEFAULT ${LEAD_MINUTES}`],
    ['siempre', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (alertColumns.includes(col)) continue;
    try {
      db.exec(`ALTER TABLE avisos ADD COLUMN ${col} ${tipo}`);
    } catch (err) {
      if (!/duplicate column/i.test((err as Error).message)) throw err;
    }
  }
  return db;
}

export function createInvitation(db: DatabaseSync, nombre: string): { numero: number; codigo: string } {
  const clean = nombre.trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(clean)) throw new Error(`Nombre no válido: «${nombre}» (solo el nombre de pila, hasta 30 letras)`);
  const codigo = randomBytes(16).toString('base64url');
  const { lastInsertRowid } = db
    .prepare('INSERT INTO invitaciones (codigo_hash, nombre, creada) VALUES (?, ?, ?)')
    .run(sha256(codigo), clean, nowIso());
  return { numero: Number(lastInsertRowid), codigo };
}

/** El probador de una sesión, o null si no existe o su invitación está revocada */
export function testerForSession(db: DatabaseSync, token: string | undefined): Tester | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const hash = sha256(token);
  const row = db
    .prepare(
      `SELECT i.numero, i.nombre FROM sesiones s JOIN invitaciones i USING (numero)
       WHERE s.token_hash = ? AND i.revocada IS NULL`,
    )
    .get(hash) as Tester | undefined;
  if (!row) return null;
  db.prepare('UPDATE sesiones SET vista = ? WHERE token_hash = ? AND vista <> ?').run(today(), hash, today());
  return { numero: row.numero, nombre: row.nombre };
}

/**
 * Lo que escribe o pega el probador: el enlace entero, el código de invitación o el código
 * para la app (con o sin guion, en minúsculas...). null si no se parece a ninguno.
 */
export function parseCode(input: string): { kind: 'invitacion' | 'app'; codigo: string } | null {
  let raw = input.trim();
  const link = raw.match(/\/i\/([A-Za-z0-9_-]+)/);
  if (link) raw = link[1];
  if (CODE_RE.test(raw)) return { kind: 'invitacion', codigo: raw };
  const pair = raw.toUpperCase().replace(/[\s-]/g, '');
  if (PAIR_RE.test(pair)) return { kind: 'app', codigo: pair };
  return null;
}

/** Código para usar la invitación de una sesión en otro navegador (la app del móvil) */
export function createPairing(db: DatabaseSync, numero: number): { codigo: string; caduca: string } {
  if (appLinked(db, numero)) throw new AppAlreadyLinked();
  // Solo vale el último: el nuevo anula el anterior (y de paso se van los caducados)
  db.prepare('DELETE FROM vinculos WHERE numero = ? OR caduca <= ?').run(numero, nowIso());
  const codigo = Array.from({ length: 8 }, () => PAIR_ALPHABET[randomInt(PAIR_ALPHABET.length)]).join('');
  const caduca = new Date(Date.now() + PAIR_MINUTES * 60_000).toISOString();
  db.prepare('INSERT INTO vinculos (codigo_hash, numero, caduca) VALUES (?, ?, ?)').run(sha256(codigo), numero, caduca);
  return { codigo: `${codigo.slice(0, 4)}-${codigo.slice(4)}`, caduca };
}

/**
 * Aceptar una invitación (o un código para la app). Si el navegador ya tiene sesión de esa
 * misma invitación, no gasta otro dispositivo (token null: se queda la cookie que tiene).
 * Si no, crea una sesión nueva mientras queden dispositivos.
 */
export function redeem(db: DatabaseSync, input: string, currentToken: string | undefined): Redeem {
  const parsed = parseCode(input);
  if (!parsed) return { ok: false };
  const hash = sha256(parsed.codigo);
  const inv = (
    parsed.kind === 'invitacion'
      ? db.prepare('SELECT numero, nombre FROM invitaciones WHERE codigo_hash = ? AND revocada IS NULL').get(hash)
      : db
          .prepare(
            `SELECT i.numero, i.nombre FROM vinculos v JOIN invitaciones i USING (numero)
             WHERE v.codigo_hash = ? AND v.caduca > ? AND i.revocada IS NULL`,
          )
          .get(hash, nowIso())
  ) as Tester | undefined;
  if (!inv) return { ok: false };
  const tester = { numero: inv.numero, nombre: inv.nombre };

  const current = testerForSession(db, currentToken);
  if (current?.numero === inv.numero) return { ok: true, token: null, tester };

  const { n } = db.prepare('SELECT count(*) AS n FROM sesiones WHERE numero = ?').get(inv.numero) as { n: number };
  if (n >= MAX_DEVICES) return { ok: false };

  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sesiones (token_hash, numero, creada, vista) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    inv.numero,
    nowIso(),
    today(),
  );
  if (parsed.kind === 'app') {
    db.prepare('DELETE FROM vinculos WHERE numero = ?').run(inv.numero);
    db.prepare('UPDATE invitaciones SET app = ? WHERE numero = ?').run(nowIso(), inv.numero);
  }
  return { ok: true, token, tester };
}

export const MOVE_MINUTES = 15;

/** Código para llevarse esta sesión a diademoto.com (anula el anterior de la misma sesión) */
export function createMove(db: DatabaseSync, token: string): { codigo: string; caduca: string } | null {
  if (!testerForSession(db, token)) return null;
  const hash = sha256(token);
  db.prepare('DELETE FROM mudanzas WHERE token_hash = ? OR caduca <= ?').run(hash, nowIso());
  const codigo = randomBytes(16).toString('base64url');
  const caduca = new Date(Date.now() + MOVE_MINUTES * 60_000).toISOString();
  db.prepare('INSERT INTO mudanzas (codigo_hash, token_hash, caduca) VALUES (?, ?, ?)').run(sha256(codigo), hash, caduca);
  return { codigo, caduca };
}

/**
 * Canjear un código de mudanza en el dominio nuevo. La sesión vieja pasa a un token nuevo con
 * sus avisos y su resumen (el mismo dispositivo para la invitación). Si este navegador ya tiene
 * sesión de la misma invitación, se queda la suya (token null) y la vieja sigue como estaba.
 */
export function acceptMove(db: DatabaseSync, codigo: string, currentToken: string | undefined): Redeem {
  if (!CODE_RE.test(codigo)) return { ok: false };
  const row = db
    .prepare(
      `SELECT m.token_hash, s.numero, s.creada, i.nombre FROM mudanzas m
       JOIN sesiones s USING (token_hash) JOIN invitaciones i USING (numero)
       WHERE m.codigo_hash = ? AND m.caduca > ? AND i.revocada IS NULL`,
    )
    .get(sha256(codigo), nowIso()) as { token_hash: string; numero: number; creada: string; nombre: string } | undefined;
  if (!row) return { ok: false };
  const tester = { numero: row.numero, nombre: row.nombre };
  db.prepare('DELETE FROM mudanzas WHERE codigo_hash = ?').run(sha256(codigo));

  if (testerForSession(db, currentToken)?.numero === row.numero) return { ok: true, token: null, tester };

  const token = randomBytes(32).toString('base64url');
  const hash = sha256(token);
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO sesiones (token_hash, numero, creada, vista) VALUES (?, ?, ?, ?)').run(
      hash,
      row.numero,
      row.creada,
      today(),
    );
    db.prepare('UPDATE avisos SET token_hash = ? WHERE token_hash = ?').run(hash, row.token_hash);
    db.prepare('UPDATE resumenes SET token_hash = ? WHERE token_hash = ?').run(hash, row.token_hash);
    db.prepare('UPDATE mantenimientos SET token_hash = ? WHERE token_hash = ?').run(hash, row.token_hash);
    db.prepare('UPDATE quedada_avisos SET token_hash = ? WHERE token_hash = ?').run(hash, row.token_hash);
    db.prepare('DELETE FROM sesiones WHERE token_hash = ?').run(row.token_hash);
    db.prepare('UPDATE invitaciones SET app = NULL WHERE numero = ?').run(row.numero);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { ok: true, token, tester };
}

/** Si la invitación ya tiene la app vinculada (ya no se pueden pedir códigos) */
export function appLinked(db: DatabaseSync, numero: number): boolean {
  const row = db.prepare('SELECT app FROM invitaciones WHERE numero = ?').get(numero) as { app: string | null } | undefined;
  return Boolean(row?.app);
}

/** Permite pedir otro código para la app (p. ej. cambio de móvil). false si no había app */
export function freeApp(db: DatabaseSync, numero: number): boolean {
  const { changes } = db.prepare('UPDATE invitaciones SET app = NULL WHERE numero = ? AND app IS NOT NULL').run(numero);
  return Number(changes) > 0;
}

export function listInvitations(db: DatabaseSync): InvitationRow[] {
  return db
    .prepare(
      `SELECT i.numero, i.nombre, i.creada, i.revocada, i.app,
              count(s.token_hash) AS dispositivos, max(s.vista) AS ultima_visita
       FROM invitaciones i LEFT JOIN sesiones s USING (numero)
       GROUP BY i.numero ORDER BY i.numero`,
    )
    .all() as unknown as InvitationRow[];
}

/** Revoca la invitación y cierra todas sus sesiones. false si no existía o ya estaba revocada */
export function revoke(db: DatabaseSync, numero: number): boolean {
  const { changes } = db
    .prepare('UPDATE invitaciones SET revocada = ? WHERE numero = ? AND revocada IS NULL')
    .run(nowIso(), numero);
  db.prepare('DELETE FROM sesiones WHERE numero = ?').run(numero);
  db.prepare('DELETE FROM vinculos WHERE numero = ?').run(numero);
  return Number(changes) > 0;
}

// ---- Avisos ----

export { validDays } from '../src/lib/avisos.ts';

export interface AlertSettings {
  ida: string;
  vuelta: string;
  minutos: number;
  dias: string;
  /** Zonas de salida y llegada (ids de src/lib/zones.ts) */
  origen: string;
  destino: string;
  /** Minutos antes de salir */
  antelacion: number;
  /** Avisar también si está seco */
  siempre: boolean;
}

export interface AlertRow extends Omit<AlertSettings, 'siempre'> {
  siempre: number;
  token_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  ida_dia: string | null;
  vuelta_dia: string | null;
  prueba: string | null;
}

/** Clave privada VAPID (JWK) y pública; se crean la primera vez */
export function vapidKeys(db: DatabaseSync): { privateJwk: string; publicKey: string } {
  const { privateJwk } = generateVapidKeys();
  // Si dos procesos llegan a la vez, se queda la primera
  db.prepare("INSERT OR IGNORE INTO ajustes (clave, valor) VALUES ('vapid', ?)").run(privateJwk);
  const row = db.prepare("SELECT valor FROM ajustes WHERE clave = 'vapid'").get() as { valor: string };
  return { privateJwk: row.valor, publicKey: vapidPublicKey(row.valor) };
}

/** Lo que tiene activado la sesión, o null */
export function alertFor(db: DatabaseSync, token: string): AlertSettings | null {
  const row = db
    .prepare('SELECT ida, vuelta, minutos, dias, origen, destino, antelacion, siempre FROM avisos WHERE token_hash = ?')
    .get(sessionHash(token)) as AlertSettings | undefined;
  return row ? { ...row, siempre: Boolean(row.siempre) } : null;
}

/**
 * Activa o actualiza los avisos de una sesión. Si el mismo endpoint estaba en otra sesión (p. ej.
 * el mismo navegador con otra invitación), pasa a esta. Si cambia algo de lo que
 * depende el aviso (horas, zonas, antelación...), se vuelven a mirar los trayectos de hoy. Sin
 * antelación o sin `siempre`, se queda lo que hubiera.
 */
export function saveAlert(
  db: DatabaseSync,
  token: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  settings: Omit<AlertSettings, 'antelacion' | 'siempre'> & Partial<Pick<AlertSettings, 'antelacion' | 'siempre'>>,
): void {
  const hash = sessionHash(token);
  const antes = alertFor(db, token);
  const antelacion = settings.antelacion ?? antes?.antelacion ?? LEAD_MINUTES;
  const siempre = Number(settings.siempre ?? antes?.siempre ?? false);
  db.prepare('DELETE FROM avisos WHERE endpoint = ? AND token_hash <> ?').run(sub.endpoint, hash);
  db.prepare(
    `INSERT INTO avisos (token_hash, endpoint, p256dh, auth, ida, vuelta, minutos, dias, origen, destino, creada, antelacion, siempre)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (token_hash) DO UPDATE SET
       endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
       ida_dia    = CASE WHEN ida    = excluded.ida    AND minutos = excluded.minutos
                          AND origen = excluded.origen AND destino = excluded.destino
                          AND antelacion = excluded.antelacion AND siempre = excluded.siempre THEN ida_dia    END,
       vuelta_dia = CASE WHEN vuelta = excluded.vuelta AND minutos = excluded.minutos
                          AND origen = excluded.origen AND destino = excluded.destino
                          AND antelacion = excluded.antelacion AND siempre = excluded.siempre THEN vuelta_dia END,
       ida = excluded.ida, vuelta = excluded.vuelta, minutos = excluded.minutos, dias = excluded.dias,
       origen = excluded.origen, destino = excluded.destino,
       antelacion = excluded.antelacion, siempre = excluded.siempre`,
  ).run(
    hash, sub.endpoint, sub.p256dh, sub.auth,
    settings.ida, settings.vuelta, settings.minutos, settings.dias, settings.origen, settings.destino, nowIso(),
    antelacion, siempre,
  );
}

export function deleteAlert(db: DatabaseSync, token: string): boolean {
  return Number(db.prepare('DELETE FROM avisos WHERE token_hash = ?').run(sessionHash(token)).changes) > 0;
}

/** Pide un aviso de prueba (lo envía api/avisos.ts en su siguiente vuelta). false si no hay avisos */
export function requestTest(db: DatabaseSync, token: string): boolean {
  return Number(db.prepare('UPDATE avisos SET prueba = ? WHERE token_hash = ?').run(nowIso(), sessionHash(token)).changes) > 0;
}

/** Todos los avisos activos (de invitaciones no revocadas: al revocar se borran las sesiones) */
export function listAlerts(db: DatabaseSync): AlertRow[] {
  return db.prepare('SELECT * FROM avisos').all() as unknown as AlertRow[];
}

export function markChecked(db: DatabaseSync, endpoint: string, kind: 'ida' | 'vuelta', day: string): void {
  db.prepare(`UPDATE avisos SET ${kind === 'ida' ? 'ida_dia' : 'vuelta_dia'} = ? WHERE endpoint = ?`).run(day, endpoint);
}

export function clearTest(db: DatabaseSync, endpoint: string): void {
  db.prepare('UPDATE avisos SET prueba = NULL WHERE endpoint = ?').run(endpoint);
}

/** La suscripción ya no existe (el servicio de push respondió 404/410): fuera avisos, resumen y los de Mantenimiento */
export function deleteEndpoint(db: DatabaseSync, endpoint: string): void {
  db.prepare('DELETE FROM avisos WHERE endpoint = ?').run(endpoint);
  db.prepare('DELETE FROM resumenes WHERE endpoint = ?').run(endpoint);
  db.prepare('DELETE FROM mantenimientos WHERE endpoint = ?').run(endpoint);
  db.prepare('DELETE FROM quedada_avisos WHERE endpoint = ?').run(endpoint);
}

/** Cuántos dispositivos tienen avisos, por invitación (para cli.ts lista) */
export function alertCounts(db: DatabaseSync): Map<number, number> {
  const rows = db
    .prepare('SELECT s.numero, count(*) AS n FROM avisos a JOIN sesiones s USING (token_hash) GROUP BY s.numero')
    .all() as { numero: number; n: number }[];
  return new Map(rows.map((r) => [r.numero, r.n]));
}

// ---- Resumen del día ----

export interface SummarySettings {
  hora: string;
  zona: string;
  dias: string;
}

export interface SummaryRow extends SummarySettings {
  token_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enviado: string | null;
  prueba: string | null;
}

export function summaryFor(db: DatabaseSync, token: string): SummarySettings | null {
  const row = db.prepare('SELECT hora, zona, dias FROM resumenes WHERE token_hash = ?').get(sessionHash(token)) as
    | SummarySettings
    | undefined;
  return row ? { ...row } : null;
}

/**
 * Activa o actualiza el resumen de una sesión (como saveAlert). Si cambia la hora, puede volver
 * a llegar hoy (si la nueva aún no ha pasado).
 */
export function saveSummary(
  db: DatabaseSync,
  token: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  settings: SummarySettings,
): void {
  const hash = sessionHash(token);
  db.prepare('DELETE FROM resumenes WHERE endpoint = ? AND token_hash <> ?').run(sub.endpoint, hash);
  db.prepare(
    `INSERT INTO resumenes (token_hash, endpoint, p256dh, auth, hora, zona, dias, creada)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (token_hash) DO UPDATE SET
       endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
       enviado = CASE WHEN hora = excluded.hora THEN enviado END,
       hora = excluded.hora, zona = excluded.zona, dias = excluded.dias`,
  ).run(hash, sub.endpoint, sub.p256dh, sub.auth, settings.hora, settings.zona, settings.dias, nowIso());
}

export function deleteSummary(db: DatabaseSync, token: string): boolean {
  return Number(db.prepare('DELETE FROM resumenes WHERE token_hash = ?').run(sessionHash(token)).changes) > 0;
}

export function requestSummaryTest(db: DatabaseSync, token: string): boolean {
  return Number(db.prepare('UPDATE resumenes SET prueba = ? WHERE token_hash = ?').run(nowIso(), sessionHash(token)).changes) > 0;
}

export function listSummaries(db: DatabaseSync): SummaryRow[] {
  return db.prepare('SELECT * FROM resumenes').all() as unknown as SummaryRow[];
}

export function markSummarySent(db: DatabaseSync, endpoint: string, day: string): void {
  db.prepare('UPDATE resumenes SET enviado = ? WHERE endpoint = ?').run(day, endpoint);
}

export function clearSummaryTest(db: DatabaseSync, endpoint: string): void {
  db.prepare('UPDATE resumenes SET prueba = NULL WHERE endpoint = ?').run(endpoint);
}

/** Cuántos dispositivos tienen resumen, por invitación (para cli.ts lista) */
export function summaryCounts(db: DatabaseSync): Map<number, number> {
  const rows = db
    .prepare('SELECT s.numero, count(*) AS n FROM resumenes r JOIN sesiones s USING (token_hash) GROUP BY s.numero')
    .all() as { numero: number; n: number }[];
  return new Map(rows.map((r) => [r.numero, r.n]));
}

// ---- Avisos de Mantenimiento (0.39.0) ----

export interface MotoRow {
  token_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  hora: string;
  mirado: string | null;
  avisado: string;
  prueba: string | null;
  /** Lo guardado en la cuenta (MOTO_KEY), o null */
  motos: string | null;
}

export function motoAvisosDe(db: DatabaseSync, token: string): { hora: string } | null {
  const row = db.prepare('SELECT hora FROM mantenimientos WHERE token_hash = ?').get(sessionHash(token)) as { hora: string } | undefined;
  return row ? { ...row } : null;
}

/** Activa o actualiza los de una sesión (como saveSummary). Lo ya avisado se conserva al cambiar de hora */
export function guardarMotoAvisos(
  db: DatabaseSync,
  token: string,
  cuentaSesion: number,
  sub: { endpoint: string; p256dh: string; auth: string },
  hora: string,
): void {
  const hash = sessionHash(token);
  db.prepare('DELETE FROM mantenimientos WHERE endpoint = ? AND token_hash <> ?').run(sub.endpoint, hash);
  db.prepare(
    `INSERT INTO mantenimientos (token_hash, cuenta_sesion, endpoint, p256dh, auth, hora, creada)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (token_hash) DO UPDATE SET
       cuenta_sesion = excluded.cuenta_sesion, endpoint = excluded.endpoint, p256dh = excluded.p256dh,
       auth = excluded.auth, mirado = CASE WHEN hora = excluded.hora THEN mirado END, hora = excluded.hora`,
  ).run(hash, cuentaSesion, sub.endpoint, sub.p256dh, sub.auth, hora, nowIso());
}

export function quitarMotoAvisos(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM mantenimientos WHERE token_hash = ?').run(sessionHash(token));
}

export function pedirPruebaMoto(db: DatabaseSync, token: string): boolean {
  return Number(db.prepare('UPDATE mantenimientos SET prueba = ? WHERE token_hash = ?').run(nowIso(), sessionHash(token)).changes) > 0;
}

export function listMotoAvisos(db: DatabaseSync): MotoRow[] {
  return db
    .prepare(
      `SELECT m.*, d.valor AS motos FROM mantenimientos m JOIN cuenta_sesiones s ON s.id = m.cuenta_sesion
       LEFT JOIN cuenta_datos d ON d.cuenta = s.cuenta AND d.clave = ?`,
    )
    .all(MOTO_KEY) as unknown as MotoRow[];
}

export function marcarMoto(db: DatabaseSync, endpoint: string, dia: string, avisado: string): void {
  db.prepare('UPDATE mantenimientos SET mirado = ?, avisado = ? WHERE endpoint = ?').run(dia, avisado, endpoint);
}

export function quitarPruebaMoto(db: DatabaseSync, endpoint: string): void {
  db.prepare('UPDATE mantenimientos SET prueba = NULL WHERE endpoint = ?').run(endpoint);
}
