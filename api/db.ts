/**
 * Invitaciones y sesiones de probadores, en SQLite (node:sqlite, sin dependencias).
 *
 * - Una invitación es un enlace personal /i/<código> con el nombre de pila del probador.
 *   Se puede abrir en MAX_DEVICES navegadores; cada uno recibe su propia sesión (cookie).
 * - Ni códigos ni sesiones se guardan en claro: solo su SHA-256. Si la base de datos se
 *   filtrara, no serviría para entrar. Por eso el enlace solo se ve al crear la invitación.
 * - Nada más: ni IP, ni navegador, ni email.
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';

export const MAX_DEVICES = 3;

/** Código de invitación: 16 bytes aleatorios en base64url (22 caracteres) */
export const CODE_RE = /^[A-Za-z0-9_-]{22}$/;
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
  dispositivos: number;
  ultima_visita: string | null;
}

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
      revocada    TEXT
    );
    CREATE TABLE IF NOT EXISTS sesiones (
      token_hash TEXT PRIMARY KEY,
      numero     INTEGER NOT NULL REFERENCES invitaciones(numero) ON DELETE CASCADE,
      creada     TEXT NOT NULL,
      vista      TEXT NOT NULL  -- último día (AAAA-MM-DD) que entró en /beta
    );
  `);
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
 * Abrir /i/<código>. Si el navegador ya tiene sesión de esa misma invitación, no gasta otro
 * dispositivo (token null: se queda la cookie que tiene). Si no, crea una sesión nueva
 * mientras queden dispositivos.
 */
export function redeem(db: DatabaseSync, codigo: string, currentToken: string | undefined): Redeem {
  if (!CODE_RE.test(codigo)) return { ok: false };
  const inv = db
    .prepare('SELECT numero, nombre FROM invitaciones WHERE codigo_hash = ? AND revocada IS NULL')
    .get(sha256(codigo)) as Tester | undefined;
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
  return { ok: true, token, tester };
}

export function listInvitations(db: DatabaseSync): InvitationRow[] {
  return db
    .prepare(
      `SELECT i.numero, i.nombre, i.creada, i.revocada,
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
  return Number(changes) > 0;
}
