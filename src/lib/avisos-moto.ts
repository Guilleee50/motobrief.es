/**
 * Avisos de Mantenimiento (0.39.0, probadores): qué hay que recordar hoy. Los manda api/avisos.ts a la
 * hora que elige cada uno, con las motos que hay en su cuenta; la página los activa desde
 * src/scripts/avisos-moto.ts.
 *
 * Cada tarea pasa por unos hitos: a 30 días, a 7 y el día que toca. Lo que se repite cada poco (la presión,
 * cada dos semanas) solo avisa cuando toca. Lo que va por kilómetros, con la fecha estimada por el ritmo.
 * De cada hito se avisa una vez: `avisado` guarda el último de cada tarea, con la fecha o la última vez en
 * su clave, así que al renovarla o apuntarla vuelve a empezar.
 */
import { activas, definicion, dias, estadoTarea, kmHoy, ritmo, sumar, type EstadoTarea, type Moto, type Tarea } from './mantenimiento.ts';

/** De 6:00 a 22:00, cada media hora */
export const HORAS_MOTO: string[] = [];
for (let m = 6 * 60; m <= 22 * 60; m += 30) HORAS_MOTO.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
export const HORA_MOTO = '09:00';
export const horaMotoValida = (h: unknown): h is string => typeof h === 'string' && HORAS_MOTO.includes(h);

/** Con cuántos días se avisa de algo que se repite cada `total` días */
const hitos = (total: number) => (total >= 150 ? [30, 7, 0] : total >= 60 ? [7, 0] : [0]);

/** El último hito al que ha llegado; null si aún falta */
const alcanzado = (faltan: number, de: number[]) => de.findLast((h) => faltan <= h) ?? null;

/** Clave de este plazo (cambia al hacerlo o al cambiar cada cuánto toca) y hito al que ha llegado */
function plazo(m: Moto, t: Tarea, hoy: string): { clave: string; hito: number | null } | null {
  const def = definicion(t);
  if (def.fecha) {
    if (!t.vence) return null;
    return { clave: `${m.id}/${t.id}/${t.vence}`, hito: alcanzado(dias(hoy, t.vence), [30, 7, 0]) };
  }
  const ultimo = m.historial.find((h) => h[0] === t.id);
  if (!ultimo) return null;
  const llegados: (number | null)[] = [];
  if (t.tiempo !== null) {
    const limite = sumar(ultimo[1], t.tiempo, def.unidad);
    llegados.push(alcanzado(dias(hoy, limite), hitos(dias(ultimo[1], limite))));
  }
  if (t.km !== null && ultimo[2] !== null) {
    const falta = ultimo[2] + t.km - kmHoy(m, hoy).km;
    const alDia = ritmo(m);
    if (falta <= 0) llegados.push(0);
    else if (alDia) llegados.push(alcanzado(Math.ceil(falta / alDia), hitos(t.km / alDia)));
    // Sin ritmo no hay fecha: cuando queda poco, salvo en lo que se hace a menudo (la cadena)
    else if (t.km >= 3000 && falta <= 500) llegados.push(7);
  }
  const si = llegados.filter((h) => h !== null);
  return { clave: `${m.id}/${t.id}/${ultimo[1]}/${ultimo[2]}/${t.km}/${t.tiempo}`, hito: si.length ? Math.min(...si) : null };
}

export type Avisado = Record<string, number>;
export interface Pendiente {
  moto: string;
  hito: number;
  estado: EstadoTarea;
}

/** Lo que hay que avisar hoy (lo que ya toca, primero) y cómo queda `avisado` si se avisa */
export function pendientes(motos: readonly Moto[], hoy: string, avisado: Avisado): { lista: Pendiente[]; avisado: Avisado } {
  const lista: Pendiente[] = [];
  const nuevo: Avisado = {};
  for (const m of motos) {
    for (const t of activas(m)) {
      const p = plazo(m, t, hoy);
      if (!p) continue;
      const antes = avisado[p.clave];
      const ahora = p.hito;
      if (ahora !== null && (antes === undefined || ahora < antes)) {
        lista.push({ moto: m.nombre, hito: ahora, estado: estadoTarea(m, t, hoy) });
        nuevo[p.clave] = ahora;
      } else if (antes !== undefined) nuevo[p.clave] = antes;
    }
  }
  return { lista: lista.sort((a, b) => a.hito - b.hito), avisado: nuevo };
}

const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const CABEN = 3;

/** Una sola notificación, haya lo que haya. `varias`: tiene más de una moto, y hay que decir cuál */
export function mensajeMoto(lista: readonly Pendiente[], varias: boolean): { title: string; body: string } {
  if (lista.length === 1) {
    const [{ moto, hito, estado: e }] = lista;
    const title = hito > 0 ? `Pronto, ${e.con}` : `${e.plural ? 'Tocan' : 'Toca'} ${e.con}`;
    return { title, body: varias ? `${moto}: ${minuscula(e.texto)}.` : `${e.texto}.` };
  }
  const partes = lista.slice(0, CABEN).map((p) => `${p.estado.nombre}${varias ? ` (${p.moto})` : ''}: ${minuscula(p.estado.texto)}.`);
  if (lista.length > CABEN) partes.push(`Y ${lista.length - CABEN} más.`);
  return { title: `Mantenimiento: ${lista.length} cosas`, body: partes.join(' ') };
}

// ---- Lado de la web ----

const API = '/api/beta/mantenimiento';
export interface AvisosMoto {
  clave: string;
  /** Hay sesión de cuenta en este navegador */
  cuenta: boolean;
  aviso: { hora: string } | null;
}
export async function verAvisosMoto(): Promise<AvisosMoto> {
  const res = await fetch(API, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function post(ruta: string, body: unknown): Promise<void> {
  const res = await fetch(API + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
export const guardarAvisosMoto = (sub: PushSubscription, hora: string) => post('', { suscripcion: sub.toJSON(), hora });
export const quitarAvisosMoto = () => post('/quitar', {});
export const probarAvisosMoto = () => post('/prueba', {});
