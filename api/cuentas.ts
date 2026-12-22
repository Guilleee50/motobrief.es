/**
 * Cuentas opcionales (0.34.0; las puede crear cualquiera desde la 0.37.0):
 * los mismos ajustes en todos tus dispositivos. Sin contraseña: se entra con una passkey
 * (api/passkeys.ts), con un código desde otro dispositivo, con el de recuperación o, si se ha puesto
 * un correo (0.36.0, opcional), con un código que llega a él (lo manda api/correos.ts).
 *
 * - Se guarda: un nombre si lo das, la parte pública de cada passkey, tus dispositivos (qué
 *   tipo de aparato y el último día que se usó) y tus ajustes (CLAVES, los de src/lib/sitio.ts).
 *   El correo, solo si se pone, y solo para entrar. Ni IP (los topes por conexión, solo en memoria: topes.ts).
 * - Sesiones, códigos y retos, solo como SHA-256: con una copia de la base de datos no se entra.
 * - Ajustes: por cada uno, su valor y cuándo cambió. Si cambia en dos dispositivos, vale el
 *   último. El reloj del móvil no cuenta: dice hace cuánto cambió, y la hora la pone el servidor.
 * - Una cuenta sin usar durante MESES_SIN_USO se borra, y una que se creó y se quedó vacía, a los
 *   DIAS_SIN_ESTRENAR (limpiar(), cada día desde server.ts).
 *
 * Aquí solo hay base de datos, sin dependencias: db.ts la usan también avisos.ts y acierto.ts.
 */
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { maximo, MOVE_KEYS } from '../src/lib/sitio.ts';

export const CLAVES: readonly string[] = MOVE_KEYS;
export const MINUTOS_CODIGO = 10;
export const MINUTOS_RETO = 5;
/** Los que van por correo, que puede tardar */
export const MINUTOS_CORREO = 30;
/** Correos por cuenta al día, y en total: ni molestar a nadie ni pasar de los 300 gratis al mes */
export const MAX_CORREOS_CUENTA = 5;
export const MAX_CORREOS_DIA = 50;
export const MAX_CORREOS_MES = 280;
/** De esos, los que pueden ir a direcciones sin confirmar: el resto queda para quien ha perdido su cuenta */
export const MAX_CONFIRMAR_DIA = 35;
export const MAX_CONFIRMAR_MES = 180;
export const MAX_DISPOSITIVOS = 10;
export const MAX_LLAVES = 10;
/** Que un fallo o un abuso no llene el disco */
export const MAX_CUENTAS = 5000;
export const MAX_ALTAS_DIA = 100;
export const MESES_SIN_USO = 12;
export const DIAS_SIN_ESTRENAR = 30;
/** Un cambio hecho sin conexión puede llegar días después, pero no se cree cualquier cosa */
const MAX_HACE_MS = 30 * 24 * 3600_000;
/** Sin los que se confunden (0/O, 1/I/L, U) */
const ALFABETO = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const NOMBRE_RE = /^[\p{L}\p{N}][\p{L}\p{N} '’.-]{0,29}$/u;

export const ESQUEMA_CUENTAS = `
  CREATE TABLE IF NOT EXISTS cuentas (
    numero       INTEGER PRIMARY KEY,
    usuario      TEXT NOT NULL UNIQUE,  -- identificador al azar que guarda la passkey
    nombre       TEXT,
    recuperacion TEXT NOT NULL UNIQUE,  -- SHA-256 del código de recuperación
    creada       TEXT NOT NULL,
    vista        TEXT NOT NULL          -- último día (AAAA-MM-DD) que se usó
  );
  CREATE TABLE IF NOT EXISTS cuenta_llaves (
    id          TEXT PRIMARY KEY,       -- el de la passkey (base64url)
    cuenta      INTEGER NOT NULL REFERENCES cuentas(numero) ON DELETE CASCADE,
    publica     BLOB NOT NULL,
    contador    INTEGER NOT NULL,
    transportes TEXT NOT NULL,          -- JSON: cómo se llega a ella (internal, hybrid...)
    aparato     TEXT NOT NULL,          -- dónde se creó
    creada      TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cuenta_sesiones (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    cuenta     INTEGER NOT NULL REFERENCES cuentas(numero) ON DELETE CASCADE,
    aparato    TEXT NOT NULL,
    creada     TEXT NOT NULL,
    vista      TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cuenta_codigos (
    codigo_hash TEXT PRIMARY KEY,
    cuenta      INTEGER NOT NULL REFERENCES cuentas(numero) ON DELETE CASCADE,
    caduca      TEXT NOT NULL
  );
  -- Lo que tiene que firmar la passkey: un solo uso, MINUTOS_RETO minutos
  CREATE TABLE IF NOT EXISTS cuenta_retos (
    reto_hash TEXT PRIMARY KEY,
    tipo      TEXT NOT NULL,            -- crear, entrar o llave
    datos     TEXT NOT NULL,
    caduca    TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cuenta_datos (
    cuenta  INTEGER NOT NULL REFERENCES cuentas(numero) ON DELETE CASCADE,
    clave   TEXT NOT NULL,
    valor   TEXT NOT NULL,
    cambio  INTEGER NOT NULL,           -- milisegundos
    PRIMARY KEY (cuenta, clave)
  );
  -- Correo para entrar si se pierde todo lo demás (0.36.0). Hasta confirmarlo con su código, en pendiente
  CREATE TABLE IF NOT EXISTS cuenta_correos (
    cuenta      INTEGER PRIMARY KEY REFERENCES cuentas(numero) ON DELETE CASCADE,
    correo      TEXT UNIQUE,
    pendiente   TEXT,
    codigo_hash TEXT,
    caduca      TEXT
  );
  -- Lo que tiene que mandar motobrief-correos, y lo mandado (para los topes). Sin la dirección ni el
  -- código. Sin REFERENCES: borrar una cuenta no puede devolver correos al tope
  CREATE TABLE IF NOT EXISTS cuenta_envios (
    id        INTEGER PRIMARY KEY,
    cuenta    INTEGER NOT NULL,
    tipo      TEXT NOT NULL,            -- confirmar o recuperar
    creado    TEXT NOT NULL,
    intentos  INTEGER NOT NULL DEFAULT 0,
    siguiente TEXT                      -- cuándo toca (otra vez); NULL: ya está
  );
`;

export interface Llave {
  id: string;
  cuenta: number;
  publica: Uint8Array;
  contador: number;
  transportes: string[];
}
export interface NuevaLlave {
  id: string;
  publica: Uint8Array;
  contador: number;
  transportes: string[];
}
export interface Sesion {
  id: number;
  cuenta: number;
}
export type TipoReto = 'crear' | 'entrar' | 'llave';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const ahora = () => new Date().toISOString();
const hoy = () => ahora().slice(0, 10);
const dentroDe = (minutos: number) => new Date(Date.now() + minutos * 60_000).toISOString();
const alAzar = (n: number) => Array.from({ length: n }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
const enGrupos = (s: string) => s.match(/.{4}/g)!.join('-');
/** Lo que escribe la persona: con o sin guiones, en minúsculas... */
const limpio = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');

function transaccion<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Qué aparato es, para reconocerlo en la lista. Del navegador solo se guarda esto */
export function aparato(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Otro dispositivo';
}

// ---- Retos ----

export function guardarReto(db: DatabaseSync, reto: string, tipo: TipoReto, datos: unknown = {}): void {
  db.prepare('DELETE FROM cuenta_retos WHERE caduca <= ?').run(ahora());
  db.prepare('INSERT INTO cuenta_retos (reto_hash, tipo, datos, caduca) VALUES (?, ?, ?, ?)').run(
    sha256(reto), tipo, JSON.stringify(datos), dentroDe(MINUTOS_RETO),
  );
}

/** Lo guardado con el reto, que deja de valer; null si no existe, caducó o era para otra cosa */
export function gastarReto<T>(db: DatabaseSync, reto: string, tipo: TipoReto): T | null {
  const fila = db
    .prepare('DELETE FROM cuenta_retos WHERE reto_hash = ? RETURNING tipo, datos, caduca')
    .get(sha256(reto)) as { tipo: string; datos: string; caduca: string } | undefined;
  return fila && fila.tipo === tipo && fila.caduca > ahora() ? (JSON.parse(fila.datos) as T) : null;
}

// ---- Cuenta y sesiones ----

/** ¿Se ha llegado al tope de cuentas, en total o de hoy? */
export function cuentasLlenas(db: DatabaseSync): boolean {
  const { n, nuevas } = db
    .prepare('SELECT count(*) AS n, count(CASE WHEN creada > ? THEN 1 END) AS nuevas FROM cuentas')
    .get(new Date(Date.now() - 24 * 3600_000).toISOString()) as { n: number; nuevas: number };
  return n >= MAX_CUENTAS || nuevas >= MAX_ALTAS_DIA;
}

export function crearCuenta(
  db: DatabaseSync,
  { usuario, nombre, llave, dispositivo }: { usuario: string; nombre: string | null; llave: NuevaLlave; dispositivo: string },
): { cuenta: number; token: string; recuperacion: string } {
  const recuperacion = alAzar(16);
  return transaccion(db, () => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO cuentas (usuario, nombre, recuperacion, creada, vista) VALUES (?, ?, ?, ?, ?)')
      .run(usuario, nombre, sha256(recuperacion), ahora(), hoy());
    const cuenta = Number(lastInsertRowid);
    guardarLlave(db, cuenta, llave, dispositivo);
    return { cuenta, token: abrirSesion(db, cuenta, dispositivo), recuperacion: enGrupos(recuperacion) };
  });
}

/** Sesión nueva. Pasado el tope de dispositivos, se cierra la que lleva más tiempo sin usarse */
export function abrirSesion(db: DatabaseSync, cuenta: number, dispositivo: string): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare(
    `DELETE FROM cuenta_sesiones WHERE id IN
       (SELECT id FROM cuenta_sesiones WHERE cuenta = ? ORDER BY vista DESC, id DESC LIMIT -1 OFFSET ?)`,
  ).run(cuenta, MAX_DISPOSITIVOS - 1);
  db.prepare('INSERT INTO cuenta_sesiones (token_hash, cuenta, aparato, creada, vista) VALUES (?, ?, ?, ?, ?)').run(
    sha256(token), cuenta, dispositivo, ahora(), hoy(),
  );
  db.prepare('UPDATE cuentas SET vista = ? WHERE numero = ?').run(hoy(), cuenta);
  return token;
}

export function sesionDe(db: DatabaseSync, token: string | undefined): Sesion | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const fila = db.prepare('SELECT id, cuenta, vista FROM cuenta_sesiones WHERE token_hash = ?').get(sha256(token)) as
    | (Sesion & { vista: string })
    | undefined;
  if (!fila) return null;
  if (fila.vista !== hoy()) {
    db.prepare('UPDATE cuenta_sesiones SET vista = ? WHERE id = ?').run(hoy(), fila.id);
    db.prepare('UPDATE cuentas SET vista = ? WHERE numero = ?').run(hoy(), fila.cuenta);
  }
  return { id: fila.id, cuenta: fila.cuenta };
}

/** Cierra una sesión de esa cuenta (nunca de otra). false si no estaba */
export function cerrarSesion(db: DatabaseSync, cuenta: number, id: number): boolean {
  return Number(db.prepare('DELETE FROM cuenta_sesiones WHERE id = ? AND cuenta = ?').run(id, cuenta).changes) > 0;
}

export function borrarCuenta(db: DatabaseSync, cuenta: number): void {
  db.prepare('DELETE FROM cuentas WHERE numero = ?').run(cuenta); // lo demás cae con ella
}

/** Lo que enseña «Mi cuenta» */
export function verCuenta(db: DatabaseSync, { cuenta, id }: Sesion) {
  const c = db.prepare('SELECT nombre, creada FROM cuentas WHERE numero = ?').get(cuenta) as { nombre: string | null; creada: string };
  const dispositivos = db
    .prepare('SELECT id, aparato, creada, vista FROM cuenta_sesiones WHERE cuenta = ? ORDER BY id = ? DESC, vista DESC, id DESC')
    .all(cuenta, id) as { id: number; aparato: string; creada: string; vista: string }[];
  const llaves = db
    .prepare('SELECT id, aparato, creada FROM cuenta_llaves WHERE cuenta = ? ORDER BY creada')
    .all(cuenta) as { id: string; aparato: string; creada: string }[];
  const correo = db.prepare('SELECT correo, pendiente FROM cuenta_correos WHERE cuenta = ?').get(cuenta) as
    | { correo: string | null; pendiente: string | null }
    | undefined;
  return {
    nombre: c.nombre,
    creada: c.creada,
    correo: correo?.correo ?? null,
    correoPendiente: correo?.pendiente ?? null,
    dispositivos: dispositivos.map((d) => ({ ...d, este: d.id === id })),
    llaves: llaves.map((l) => ({ ...l })),
  };
}

/** Todo lo que hay de la cuenta, para descargarlo */
export function exportarCuenta(db: DatabaseSync, sesion: Sesion) {
  const { dispositivos, llaves, ...cuenta } = verCuenta(db, sesion);
  const datos = db.prepare('SELECT clave, valor, cambio FROM cuenta_datos WHERE cuenta = ? ORDER BY clave').all(sesion.cuenta) as
    { clave: string; valor: string; cambio: number }[];
  return {
    ...cuenta,
    dispositivos: dispositivos.map(({ aparato, creada, vista }) => ({ aparato, creada, vista })),
    llaves,
    ajustes: datos.map((d) => ({ clave: d.clave, valor: d.valor, cambio: new Date(d.cambio).toISOString() })),
  };
}

// ---- Passkeys ----

export function guardarLlave(db: DatabaseSync, cuenta: number, llave: NuevaLlave, dispositivo: string): void {
  db.prepare(
    'INSERT INTO cuenta_llaves (id, cuenta, publica, contador, transportes, aparato, creada) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(llave.id, cuenta, llave.publica, llave.contador, JSON.stringify(llave.transportes), dispositivo, ahora());
}

const comoLlave = (f: Record<string, unknown>): Llave => ({ ...f, transportes: JSON.parse(f.transportes as string) }) as unknown as Llave;

export function llavePorId(db: DatabaseSync, id: string): Llave | null {
  const f = db.prepare('SELECT id, cuenta, publica, contador, transportes FROM cuenta_llaves WHERE id = ?').get(id);
  return f ? comoLlave(f) : null;
}

export function llavesDe(db: DatabaseSync, cuenta: number): Llave[] {
  return db.prepare('SELECT id, cuenta, publica, contador, transportes FROM cuenta_llaves WHERE cuenta = ?').all(cuenta).map(comoLlave);
}

export function usuarioDe(db: DatabaseSync, cuenta: number): { usuario: string; nombre: string | null } {
  return db.prepare('SELECT usuario, nombre FROM cuentas WHERE numero = ?').get(cuenta) as { usuario: string; nombre: string | null };
}

export function usarLlave(db: DatabaseSync, id: string, contador: number): void {
  db.prepare('UPDATE cuenta_llaves SET contador = ? WHERE id = ?').run(contador, id);
}

/** Quita una passkey; la última no, para no dejar la cuenta solo con el código de recuperación */
export function quitarLlave(db: DatabaseSync, cuenta: number, id: string): 'quitada' | 'ultima' | 'no' {
  const llaves = llavesDe(db, cuenta);
  if (!llaves.some((l) => l.id === id)) return 'no';
  if (llaves.length === 1) return 'ultima';
  db.prepare('DELETE FROM cuenta_llaves WHERE id = ? AND cuenta = ?').run(id, cuenta);
  return 'quitada';
}

// ---- Códigos ----

/** Código para entrar desde otro dispositivo: un solo uso, y el nuevo anula el anterior */
export function crearCodigo(db: DatabaseSync, cuenta: number): { codigo: string; caduca: string } {
  db.prepare('DELETE FROM cuenta_codigos WHERE cuenta = ? OR caduca <= ?').run(cuenta, ahora());
  const codigo = alAzar(8);
  const caduca = dentroDe(MINUTOS_CODIGO);
  db.prepare('INSERT INTO cuenta_codigos (codigo_hash, cuenta, caduca) VALUES (?, ?, ?)').run(sha256(codigo), cuenta, caduca);
  return { codigo: enGrupos(codigo), caduca };
}

/** Código de recuperación nuevo; el anterior deja de valer */
export function nuevaRecuperacion(db: DatabaseSync, cuenta: number): string {
  const codigo = alAzar(16);
  db.prepare('UPDATE cuentas SET recuperacion = ? WHERE numero = ?').run(sha256(codigo), cuenta);
  return enGrupos(codigo);
}

/**
 * Entrar con un código: el de otro dispositivo (8 caracteres) o el de recuperación (16), que se
 * cambia por uno nuevo al usarlo.
 */
export function entrarConCodigo(
  db: DatabaseSync,
  escrito: string,
  dispositivo: string,
): { token: string; recuperacion: string | null } | null {
  const codigo = limpio(escrito);
  return transaccion(db, () => {
    if (codigo.length === 8) {
      const fila = db.prepare('DELETE FROM cuenta_codigos WHERE codigo_hash = ? RETURNING cuenta, caduca').get(sha256(codigo)) as
        | { cuenta: number; caduca: string }
        | undefined;
      return fila && fila.caduca > ahora() ? { token: abrirSesion(db, fila.cuenta, dispositivo), recuperacion: null } : null;
    }
    if (codigo.length === 16) {
      const fila = db.prepare('SELECT numero FROM cuentas WHERE recuperacion = ?').get(sha256(codigo)) as { numero: number } | undefined;
      return fila
        ? { token: abrirSesion(db, fila.numero, dispositivo), recuperacion: nuevaRecuperacion(db, fila.numero) }
        : null;
    }
    return null;
  });
}

// ---- Correo ----

export type TipoEnvio = 'confirmar' | 'recuperar';
export interface Envio {
  id: number;
  cuenta: number;
  tipo: TipoEnvio;
  intentos: number;
}

/** Una dirección normal, en minúsculas; null si no lo parece. Si existe lo dice el código */
export function leerCorreo(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  return s.length <= 254 && /^[a-z0-9_%+'-]+(\.[a-z0-9_%+'-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(s) ? s : null;
}

const enviosDesde = (db: DatabaseSync, dias: number, de: { cuenta?: number; tipo?: TipoEnvio } = {}) =>
  (db
    .prepare('SELECT count(*) AS n FROM cuenta_envios WHERE creado > ? AND cuenta = coalesce(?, cuenta) AND tipo = coalesce(?, tipo)')
    .get(new Date(Date.now() - dias * 24 * 3600_000).toISOString(), de.cuenta ?? null, de.tipo ?? null) as { n: number }).n;

/** ¿Se ha llegado al tope de correos entre todos? */
export function correosAgotados(db: DatabaseSync, tipo: TipoEnvio): boolean {
  if (enviosDesde(db, 1) >= MAX_CORREOS_DIA || enviosDesde(db, 31) >= MAX_CORREOS_MES) return true;
  return tipo === 'confirmar' && (enviosDesde(db, 1, { tipo }) >= MAX_CONFIRMAR_DIA || enviosDesde(db, 31, { tipo }) >= MAX_CONFIRMAR_MES);
}

/** false si esa cuenta ya ha pedido demasiados hoy */
function pedirEnvio(db: DatabaseSync, cuenta: number, tipo: TipoEnvio): boolean {
  if (enviosDesde(db, 1, { cuenta }) >= MAX_CORREOS_CUENTA) return false;
  db.prepare('INSERT INTO cuenta_envios (cuenta, tipo, creado, siguiente) VALUES (?, ?, ?, ?)').run(cuenta, tipo, ahora(), ahora());
  return true;
}

/** Correo nuevo, a la espera de su código. El que hubiera confirmado sigue valiendo hasta entonces */
export function ponerCorreo(db: DatabaseSync, cuenta: number, correo: string): boolean {
  return transaccion(db, () => {
    if (!pedirEnvio(db, cuenta, 'confirmar')) return false;
    db.prepare(
      `INSERT INTO cuenta_correos (cuenta, pendiente) VALUES (?, ?)
       ON CONFLICT (cuenta) DO UPDATE SET pendiente = excluded.pendiente, codigo_hash = NULL, caduca = NULL`,
    ).run(cuenta, correo);
    return true;
  });
}

/** Con el código que ha llegado. Si ese correo estaba en otra cuenta, pasa a esta: es de quien lo lee */
export function confirmarCorreo(db: DatabaseSync, cuenta: number, escrito: string): boolean {
  return transaccion(db, () => {
    const f = db
      .prepare('SELECT pendiente FROM cuenta_correos WHERE cuenta = ? AND pendiente IS NOT NULL AND codigo_hash = ? AND caduca > ?')
      .get(cuenta, sha256(limpio(escrito)), ahora()) as { pendiente: string } | undefined;
    if (!f) return false;
    db.prepare('UPDATE cuenta_correos SET correo = NULL WHERE correo = ?').run(f.pendiente);
    db.prepare('UPDATE cuenta_correos SET correo = pendiente, pendiente = NULL, codigo_hash = NULL, caduca = NULL WHERE cuenta = ?').run(cuenta);
    return true;
  });
}

export function quitarCorreo(db: DatabaseSync, cuenta: number): void {
  db.prepare('DELETE FROM cuenta_correos WHERE cuenta = ?').run(cuenta);
}

/** Pide un código para entrar. No dice si ese correo es de alguna cuenta: quien pregunta no lo sabe */
export function recuperarPorCorreo(db: DatabaseSync, correo: string): void {
  const f = db.prepare('SELECT cuenta FROM cuenta_correos WHERE correo = ?').get(correo) as { cuenta: number } | undefined;
  if (f) pedirEnvio(db, f.cuenta, 'recuperar');
}

export function enviosPendientes(db: DatabaseSync): Envio[] {
  return db
    .prepare('SELECT id, cuenta, tipo, intentos FROM cuenta_envios WHERE siguiente IS NOT NULL AND siguiente <= ? ORDER BY id LIMIT 20')
    .all(ahora()) as unknown as Envio[];
}

/** El código y a dónde va, con su SHA-256 ya guardado; null si ya no hace falta */
export function prepararEnvio(db: DatabaseSync, { cuenta, tipo }: Envio): { correo: string; codigo: string } | null {
  const f = db.prepare('SELECT correo, pendiente FROM cuenta_correos WHERE cuenta = ?').get(cuenta) as
    | { correo: string | null; pendiente: string | null }
    | undefined;
  const correo = tipo === 'confirmar' ? f?.pendiente : f?.correo;
  if (!correo) return null;
  const codigo = alAzar(8);
  const caduca = dentroDe(MINUTOS_CORREO);
  if (tipo === 'confirmar') db.prepare('UPDATE cuenta_correos SET codigo_hash = ?, caduca = ? WHERE cuenta = ?').run(sha256(codigo), caduca, cuenta);
  // Como el de otro dispositivo: se escribe en la misma casilla (entrarConCodigo)
  else db.prepare('INSERT INTO cuenta_codigos (codigo_hash, cuenta, caduca) VALUES (?, ?, ?)').run(sha256(codigo), cuenta, caduca);
  return { correo, codigo: enGrupos(codigo) };
}

export function aplazarEnvio(db: DatabaseSync, id: number, segundos: number): void {
  db.prepare('UPDATE cuenta_envios SET intentos = intentos + 1, siguiente = ? WHERE id = ?').run(dentroDe(segundos / 60), id);
}
export function cerrarEnvio(db: DatabaseSync, id: number): void {
  db.prepare('UPDATE cuenta_envios SET siguiente = NULL WHERE id = ?').run(id);
}

// ---- Ajustes ----

export interface Cambio {
  valor: string;
  /** Hace cuántos milisegundos cambió, según el dispositivo */
  hace: number;
}

/** Los cambios que manda un dispositivo, o null si algo no cuadra (se rechaza todo) */
export function leerCambios(raw: unknown): Record<string, Cambio> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cambios: Record<string, Cambio> = {};
  for (const [clave, c] of Object.entries(raw as Record<string, { valor?: unknown; hace?: unknown } | null>)) {
    if (!CLAVES.includes(clave) || typeof c?.valor !== 'string' || !c.valor || c.valor.length > maximo(clave)) return null;
    if (typeof c.hace !== 'number' || !Number.isFinite(c.hace)) return null;
    cambios[clave] = { valor: c.valor, hace: Math.min(Math.max(c.hace, 0), MAX_HACE_MS) };
  }
  return cambios;
}

/** Guarda los cambios que sean más nuevos que lo que hay y devuelve cómo quedan todos los ajustes */
export function sincronizar(db: DatabaseSync, cuenta: number, cambios: Record<string, Cambio>): Record<string, string> {
  const t = Date.now();
  return transaccion(db, () => {
    const poner = db.prepare(
      `INSERT INTO cuenta_datos (cuenta, clave, valor, cambio) VALUES (?, ?, ?, ?)
       ON CONFLICT (cuenta, clave) DO UPDATE SET valor = excluded.valor, cambio = excluded.cambio
       WHERE excluded.cambio >= cuenta_datos.cambio`,
    );
    for (const [clave, { valor, hace }] of Object.entries(cambios)) poner.run(cuenta, clave, valor, Math.round(t - hace));
    const filas = db.prepare('SELECT clave, valor FROM cuenta_datos WHERE cuenta = ?').all(cuenta) as { clave: string; valor: string }[];
    return Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
  });
}

/** Fuera las cuentas sin usar en MESES_SIN_USO, las que nunca se estrenaron y lo caducado. Cuántas cuentas ha borrado */
export function limpiar(db: DatabaseSync): number {
  const limite = new Date();
  limite.setMonth(limite.getMonth() - MESES_SIN_USO);
  db.prepare('DELETE FROM cuenta_codigos WHERE caduca <= ?').run(ahora());
  db.prepare('DELETE FROM cuenta_retos WHERE caduca <= ?').run(ahora());
  db.prepare('DELETE FROM cuenta_envios WHERE creado < ?').run(new Date(Date.now() - 32 * 24 * 3600_000).toISOString());
  // Una dirección que nadie ha confirmado puede no ser suya: no se queda
  db.prepare('UPDATE cuenta_correos SET pendiente = NULL, codigo_hash = NULL, caduca = NULL WHERE caduca <= ?').run(ahora());
  db.prepare('DELETE FROM cuenta_correos WHERE correo IS NULL AND pendiente IS NULL').run();
  const vacias = db
    .prepare(
      `DELETE FROM cuentas WHERE creada < ? AND vista = substr(creada, 1, 10)
         AND numero NOT IN (SELECT cuenta FROM cuenta_datos) AND numero NOT IN (SELECT cuenta FROM cuenta_correos)`,
    )
    .run(new Date(Date.now() - DIAS_SIN_ESTRENAR * 24 * 3600_000).toISOString()).changes;
  return Number(vacias) + Number(db.prepare('DELETE FROM cuentas WHERE vista < ?').run(limite.toISOString().slice(0, 10)).changes);
}
