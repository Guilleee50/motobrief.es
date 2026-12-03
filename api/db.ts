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
 * - Nada más: ni IP, ni navegador, ni email.
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';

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
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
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
  `);
  // Bases de datos de la 0.6/0.7.0, sin la columna app
  const columns = db.prepare('PRAGMA table_info(invitaciones)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'app')) db.exec('ALTER TABLE invitaciones ADD COLUMN app TEXT');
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
