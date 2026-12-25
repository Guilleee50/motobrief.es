/**
 * «Avísame» de una quedada (0.42.0), para probadores. Cada dispositivo que lo activa en /q/<código> guarda
 * aquí su suscripción de push y lo que ya sabe de la quedada; motobrief-avisos (api/avisos.ts) llama a
 * avisarQuedadas en cada vuelta y envía:
 *
 * - Al activarlo, uno de confirmación.
 * - Si cambia (ruta, día u horas), se cancela o se recupera. A quien la cambió no (la API pone al día su fila).
 * - La víspera, a HORA_VISPERA, con la previsión de la ruta a esas horas.
 * - Si empeora el tiempo (buena → regular → mala): solo con la previsión que ya no es orientativa, solo a peor
 *   que lo último que se dijo (sin ir y venir) y nunca de noche (de NOCHE_DESDE a NOCHE_HASTA espera).
 *
 * Nada después de la hora de salida. Las filas se van con la quedada (al día siguiente), con la sesión del
 * probador o al desactivarlo. Se guarda: el código, la suscripción y lo que ya se avisó; nada más.
 */
import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { cuando, diasEntre, HORA_VISPERA, horario, previsionQuedada, sumarDias, textoCambio, type Datos, type Quedada } from '../src/lib/quedadas.ts';
import { horaEn, rutaPorId, type Nota, type PorRuta, type ZonaRuta } from '../src/lib/rutas.ts';

export { HORA_VISPERA };

/** Como sessionHash de db.ts (sin importarlo: db.ts importa este esquema) */
const sessionHash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Si a las 20:00 no hay previsión, se espera hasta esta hora y luego se avisa sin ella */
const VISPERA_SIN_PREVISION = '21:00';
export const NOCHE_DESDE = '22:00';
export const NOCHE_HASTA = '07:00';
/** Por dispositivo (las mismas que caben en «Tus quedadas») y en total */
export const MAX_POR_DISPOSITIVO = 20;
export const MAX_AVISOS = 5000;

export const ESQUEMA_QUEDADA_AVISOS = `
  CREATE TABLE IF NOT EXISTS quedada_avisos (
    token_hash TEXT NOT NULL REFERENCES sesiones(token_hash) ON DELETE CASCADE,
    codigo     TEXT NOT NULL REFERENCES quedadas(codigo) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    creada     TEXT NOT NULL,              -- AAAA-MM-DDTHH:MM, hora de Madrid
    prueba     INTEGER NOT NULL DEFAULT 1, -- falta la de confirmación
    datos      TEXT NOT NULL,              -- JSON {ruta, dia, salida, vuelta} que ya conoce
    cancelada  INTEGER NOT NULL,           -- si ya sabe que está cancelada
    vispera    TEXT,                       -- día (AAAA-MM-DD) del que ya se avisó la víspera
    nota       TEXT,                       -- lo peor que ya se le dijo de la previsión (para esos datos)
    PRIMARY KEY (endpoint, codigo)
  );
  CREATE INDEX IF NOT EXISTS quedada_avisos_token ON quedada_avisos (token_hash, codigo);
`;

export interface Sub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface FilaAviso extends Sub {
  codigo: string;
  creada: string;
  prueba: number;
  datos: string;
  cancelada: number;
  vispera: string | null;
  nota: Nota | null;
}

const soloDatos = (q: Datos): Datos => ({ ruta: q.ruta, dia: q.dia, salida: q.salida, vuelta: q.vuelta });
const mismos = (a: Datos, b: Datos) => a.ruta === b.ruta && a.dia === b.dia && a.salida === b.salida && a.vuelta === b.vuelta;

export function avisoActivo(db: DatabaseSync, token: string, codigo: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM quedada_avisos WHERE token_hash = ? AND codigo = ?').get(sessionHash(token), codigo));
}

/** Lo activa (o renueva la suscripción). 'lleno' si el dispositivo ya sigue muchas o hay demasiadas */
export function activarAviso(db: DatabaseSync, token: string, q: Quedada, sub: Sub, ahora: string): 'ok' | 'lleno' {
  const hash = sessionHash(token);
  const ya = db.prepare('SELECT 1 FROM quedada_avisos WHERE endpoint = ? AND codigo = ?').get(sub.endpoint, q.codigo);
  if (!ya) {
    const { suyas, total } = db
      .prepare('SELECT count(CASE WHEN endpoint = ? THEN 1 END) AS suyas, count(*) AS total FROM quedada_avisos')
      .get(sub.endpoint) as { suyas: number; total: number };
    if (suyas >= MAX_POR_DISPOSITIVO || total >= MAX_AVISOS) return 'lleno';
  }
  // Si este navegador cambió de suscripción, la vieja sobra
  db.prepare('DELETE FROM quedada_avisos WHERE token_hash = ? AND codigo = ? AND endpoint <> ?').run(hash, q.codigo, sub.endpoint);
  db.prepare(
    `INSERT INTO quedada_avisos (token_hash, codigo, endpoint, p256dh, auth, creada, datos, cancelada)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint, codigo) DO UPDATE SET
       token_hash = excluded.token_hash, p256dh = excluded.p256dh, auth = excluded.auth, prueba = 1`,
  ).run(hash, q.codigo, sub.endpoint, sub.p256dh, sub.auth, ahora, JSON.stringify(soloDatos(q)), q.cancelada ? 1 : 0);
  return 'ok';
}

export function quitarAviso(db: DatabaseSync, token: string, codigo: string): void {
  db.prepare('DELETE FROM quedada_avisos WHERE token_hash = ? AND codigo = ?').run(sessionHash(token), codigo);
}

/** Quien la acaba de cambiar ya lo sabe: que no le llegue el aviso de su propio cambio */
export function yaLoSabe(db: DatabaseSync, token: string, q: Quedada): void {
  const filas = db.prepare('SELECT endpoint, datos FROM quedada_avisos WHERE token_hash = ? AND codigo = ?').all(sessionHash(token), q.codigo) as {
    endpoint: string;
    datos: string;
  }[];
  for (const f of filas) {
    const otros = !mismos(JSON.parse(f.datos) as Datos, q);
    db.prepare(`UPDATE quedada_avisos SET datos = ?, cancelada = ?${otros ? ', nota = NULL' : ''} WHERE endpoint = ? AND codigo = ?`).run(
      JSON.stringify(soloDatos(q)),
      q.cancelada ? 1 : 0,
      f.endpoint,
      q.codigo,
    );
  }
}

/** Todas, con su quedada */
export function listarAvisosQuedadas(db: DatabaseSync): (FilaAviso & { q: Quedada })[] {
  const filas = db
    .prepare(
      `SELECT a.codigo, a.endpoint, a.p256dh, a.auth, a.creada, a.prueba, a.datos, a.cancelada AS a_cancelada, a.vispera, a.nota,
              q.ruta, q.dia, q.salida, q.vuelta, q.antes, q.cancelada AS q_cancelada, q.cambiada
       FROM quedada_avisos a JOIN quedadas q ON q.codigo = a.codigo`,
    )
    .all() as (Omit<FilaAviso, 'cancelada'> & Datos & { a_cancelada: number; q_cancelada: number; antes: string | null; cambiada: string | null })[];
  return filas.map((f) => ({
    codigo: f.codigo,
    endpoint: f.endpoint,
    p256dh: f.p256dh,
    auth: f.auth,
    creada: f.creada,
    prueba: f.prueba,
    datos: f.datos,
    cancelada: f.a_cancelada,
    vispera: f.vispera,
    nota: f.nota,
    q: { codigo: f.codigo, ruta: f.ruta, dia: f.dia, salida: f.salida, vuelta: f.vuelta, cancelada: f.q_cancelada === 1, antes: f.antes ? (JSON.parse(f.antes) as Datos) : null, cambiada: f.cambiada },
  }));
}

function apuntar(db: DatabaseSync, f: Pick<FilaAviso, 'endpoint' | 'codigo'>, cambios: Partial<Record<'prueba' | 'datos' | 'cancelada' | 'vispera' | 'nota', string | number | null>>): void {
  const cols = Object.keys(cambios);
  if (!cols.length) return;
  db.prepare(`UPDATE quedada_avisos SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE endpoint = ? AND codigo = ?`).run(
    ...cols.map((c) => cambios[c as keyof typeof cambios] ?? null),
    f.endpoint,
    f.codigo,
  );
}

// ---- Mensajes ----

export interface Mensaje {
  title: string;
  body: string;
}

const nombre = (q: Datos) => rutaPorId(q.ruta)?.nombre ?? 'la ruta';
const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const RANGO: Record<Nota, number> = { buena: 0, regular: 1, mala: 2 };

export function mensajeConfirmacion(q: Quedada, hoy: string): Mensaje {
  return {
    title: `Te avisaré: ${nombre(q)}, ${cuando(q.dia, hoy)}`,
    body: `La víspera a las ${HORA_VISPERA.replace(/^0/, '')} con la previsión, si cambia o se cancela y si empeora el tiempo.`,
  };
}

export function mensajeCambio(q: Quedada, antes: Datos, estabaCancelada: boolean, hoy: string): Mensaje {
  const cuando_ = `${nombre(q)}, ${cuando(q.dia, hoy)}`;
  if (q.cancelada) return { title: `Quedada cancelada: ${cuando_}`, body: 'Quien la creó la ha cancelado. Si la recupera, te aviso.' };
  const cambio = mismos(antes, q) ? null : textoCambio({ ...q, antes }, hoy);
  if (estabaCancelada) return { title: `Vuelve la quedada: ${cuando_}`, body: `${horario(q)}.${cambio ? ` ${cambio}` : ''}` };
  return { title: `Ha cambiado la quedada: ${cuando_}`, body: `${horario(q)}.${cambio ? ` ${cambio}` : ''}` };
}

type Ok = Extract<ReturnType<typeof previsionQuedada>, { tipo: 'ok' }>;

export function mensajeVispera(q: Quedada, p: Ok | null): Mensaje {
  if (!p) return { title: `Mañana, ${nombre(q)}`, body: `${horario(q)}. Ahora no hay previsión: mírala en la página antes de salir.` };
  const noche = p.deNoche ? ` El sol se pone a las ${p.puesta.replace(/^0/, '')}: la vuelta será de noche.` : '';
  return {
    title: `Mañana, ${nombre(q)}: ${minuscula(p.respuesta)}`,
    body: `${horario(q)}. ${p.motivo}${p.temperaturas ? ` ${p.temperaturas}.` : ''}${noche}`,
  };
}

export function mensajeEmpeora(q: Quedada, p: Ok, hoy: string): Mensaje {
  return {
    title: `Empeora el tiempo: ${nombre(q)}, ${cuando(q.dia, hoy)}`,
    body: `${p.respuesta}. ${p.motivo} ${horario(q)}.`,
  };
}

// ---- El envío (desde motobrief-avisos) ----

export type Resultado = 'ok' | 'gone' | 'error';

export interface DepsQuedadas {
  db: DatabaseSync;
  /** La previsión de las rutas de una zona (leerRutas); puede fallar */
  cargarRutas: (zona: ZonaRuta) => Promise<PorRuta>;
  enviar: (sub: Sub, payload: unknown, ttlSegundos: number) => Promise<Resultado>;
  /** Cuando una suscripción ya no vale (borra todo lo de ese endpoint) */
  olvidarEndpoint: (endpoint: string) => void;
  log: (msg: string) => void;
}

const aMinutos = (diaHora: string) => Date.parse(`${diaHora}:00Z`) / 60_000;

/** `ahoraPeninsula`: "YYYY-MM-DDTHH:MM". Cada quedada va con la hora de su ruta */
export async function avisarQuedadas(d: DepsQuedadas, ahoraPeninsula: string): Promise<void> {
  const porZona = new Map<ZonaRuta, PorRuta | null>();
  const prevision = async (q: Quedada): Promise<Ok | null> => {
    const zona = rutaPorId(q.ruta)?.zona;
    if (!zona) return null;
    if (!porZona.has(zona)) {
      try {
        porZona.set(zona, await d.cargarRutas(zona));
      } catch (err) {
        d.log(`quedadas: sin previsión de las rutas (${(err as Error).message})`);
        porZona.set(zona, null);
      }
    }
    const rutas = porZona.get(zona);
    if (!rutas) return null;
    const p = previsionQuedada(q, rutas.get(q.ruta) ?? [], ahoraPeninsula);
    return p.tipo === 'ok' ? p : null;
  };

  const muertos = new Set<string>();
  for (const f of listarAvisosQuedadas(d.db)) {
    if (muertos.has(f.endpoint)) continue;
    const { q } = f;
    const ahora = horaEn(rutaPorId(q.ruta), ahoraPeninsula);
    const hoy = ahora.slice(0, 10);
    const hh = ahora.slice(11, 16);
    const deNoche = hh >= NOCHE_DESDE || hh < NOCHE_HASTA;
    const corto = `quedada ${q.codigo.slice(0, 3)}… …${f.endpoint.slice(-8)}`;
    const salida = `${q.dia}T${q.salida}`;
    const ttl = Math.max(60, (aMinutos(salida) - aMinutos(ahora)) * 60);
    const enviar = async (m: Mensaje, tipo: string): Promise<boolean> => {
      const r = await d.enviar(f, { ...m, url: `/q/${q.codigo}`, tag: `quedada-${q.codigo}-${tipo}` }, Math.min(ttl, 24 * 3600));
      d.log(`${corto}: ${tipo} ${r}`);
      if (r === 'gone') {
        d.olvidarEndpoint(f.endpoint);
        muertos.add(f.endpoint);
        return false;
      }
      return true;
    };

    if (f.prueba) {
      apuntar(d.db, f, { prueba: 0 });
      if (!(await enviar(mensajeConfirmacion(q, hoy), 'activado'))) continue;
    }
    if (salida <= ahora) continue;

    // Cambios: lo que sabe este dispositivo frente a cómo está
    const sabe = JSON.parse(f.datos) as Datos;
    const cancelada = f.cancelada === 1;
    if (q.cancelada !== cancelada || (!q.cancelada && !mismos(sabe, q))) {
      // Antes de enviar: si algo se corta, mejor perder un aviso que repetirlo cada 20 s
      apuntar(d.db, f, { datos: JSON.stringify(soloDatos(q)), cancelada: q.cancelada ? 1 : 0, ...(mismos(sabe, q) ? {} : { nota: null }) });
      if (!(await enviar(mensajeCambio(q, sabe, cancelada, hoy), q.cancelada ? 'cancelada' : 'cambiada'))) continue;
      f.nota = mismos(sabe, q) ? f.nota : null;
    }
    if (q.cancelada) continue;

    // La víspera
    const vispera = sumarDias(q.dia, -1);
    if (f.vispera !== q.dia && hoy === vispera && hh >= HORA_VISPERA) {
      if (f.creada >= `${vispera}T${HORA_VISPERA}`) {
        // La activó después de la hora: ya ha visto cómo está
        apuntar(d.db, f, { vispera: q.dia });
      } else {
        const p = await prevision(q);
        if (!p && hh < VISPERA_SIN_PREVISION) continue;
        apuntar(d.db, f, { vispera: q.dia, nota: p ? p.nota : f.nota });
        if (!(await enviar(mensajeVispera(q, p), 'vispera'))) continue;
        continue;
      }
    }

    // Si empeora: con la previsión fiable (no orientativa) y de día
    if (deNoche || diasEntre(hoy, q.dia) > 2) continue;
    const p = await prevision(q);
    if (!p || p.orientativo) continue;
    if (f.nota === null) {
      apuntar(d.db, f, { nota: p.nota });
      continue;
    }
    if (RANGO[p.nota] > RANGO[f.nota]) {
      apuntar(d.db, f, { nota: p.nota });
      await enviar(mensajeEmpeora(q, p, hoy), `empeora-${p.nota}`);
    }
  }
}
