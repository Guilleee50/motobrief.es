/**
 * Cuentas (0.34.0), lado del navegador: qué ajustes se sincronizan y cómo se juntan los de este
 * dispositivo con los de la cuenta (la API está en api/cuenta-http.ts). Lo que toca la red y la
 * página está en src/scripts/cuenta-sync.ts; aquí, solo la lógica, sin efectos.
 *
 * Todo sigue leyéndose de localStorage, con cuenta o sin ella: la web va igual de rápido y sin
 * conexión. En SYNC_KEY se guarda lo último que se sabe de la cuenta (`base`) y lo que ha
 * cambiado aquí y aún no se ha enviado (`pendiente`, con su hora).
 */
import { maximo, MOVE_KEYS } from './sitio.ts';

export const CUENTA_API = '/api/cuenta';
/** La sesión: HttpOnly, la página no la ve */
export const CUENTA_COOKIE = '__Host-dm_cuenta';
/**
 * Marca de que hay sesión, sin nada secreto. Es una cookie del servidor y no localStorage porque
 * Safari borra localStorage a los 7 días sin entrar: así, al volver, se recupera todo de la cuenta.
 */
export const CUENTA_MARCA = '__Host-dm_hay_cuenta';
export const SYNC_KEY = 'dm-sync';

export interface Estado {
  base: Record<string, string>;
  pendiente: Record<string, { valor: string; desde: number }>;
}
type Get = (clave: string) => string | null;
type Set = (clave: string, valor: string) => void;

export const hayCuenta = (cookies: string) => cookies.split(';').some((c) => c.trim() === `${CUENTA_MARCA}=1`);

export function leerEstado(raw: string | null): Estado | null {
  try {
    const e = JSON.parse(raw ?? 'null');
    const objeto = (x: unknown) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
    return objeto(e) && objeto(e.base) && objeto(e.pendiente) ? e : null;
  } catch {
    return null;
  }
}

/** Apunta lo que ha cambiado en este dispositivo desde la última vez. Un cambio ya apuntado conserva su hora */
export function detectar(estado: Estado, get: Get, ahora: number): Estado {
  const pendiente: Estado['pendiente'] = {};
  for (const clave of MOVE_KEYS) {
    const valor = get(clave);
    // Lo que falta no se borra de la cuenta: suele ser que el navegador ha vaciado sus datos
    if (!valor || valor.length > maximo(clave) || valor === estado.base[clave]) continue;
    const antes = estado.pendiente[clave];
    pendiente[clave] = antes?.valor === valor ? antes : { valor, desde: ahora };
  }
  return { base: estado.base, pendiente };
}

/** Lo que se manda a la API: hace cuánto cambió cada cosa, no a qué hora (el reloj puede ir mal) */
export function cambios(estado: Estado, ahora: number): Record<string, { valor: string; hace: number }> {
  return Object.fromEntries(
    Object.entries(estado.pendiente).map(([k, p]) => [k, { valor: p.valor, hace: Math.max(0, ahora - p.desde) }]),
  );
}

/**
 * Pone en este dispositivo los ajustes de la cuenta. `enviado`: el estado con el que se pidieron, o
 * null la primera vez (acaba de entrar, o el navegador se ha vaciado): entonces manda la cuenta y lo
 * que solo está aquí queda pendiente de subir. Si algo ha cambiado aquí mientras llegaba la
 * respuesta, no se pisa. Devuelve el estado nuevo y qué ajustes han cambiado aquí.
 */
export function aplicar(
  enviado: Estado | null,
  ajustes: unknown,
  get: Get,
  set: Set,
  ahora: number,
): { estado: Estado; cambiados: string[] } {
  const base = { ...enviado?.base };
  const cambiados: string[] = [];
  const deCuenta = (ajustes && typeof ajustes === 'object' ? ajustes : {}) as Record<string, unknown>;
  for (const clave of MOVE_KEYS) {
    const valor = deCuenta[clave];
    if (typeof valor !== 'string' || !valor || valor.length > maximo(clave)) continue;
    const aqui = get(clave);
    const conocido = enviado?.pendiente[clave]?.valor ?? enviado?.base[clave];
    if (aqui !== valor && (!enviado || !aqui || aqui === conocido)) {
      set(clave, valor);
      cambiados.push(clave);
    }
    base[clave] = valor;
  }
  return { estado: detectar({ base, pendiente: {} }, get, ahora), cambiados };
}
