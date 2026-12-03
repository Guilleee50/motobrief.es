/** Lo que la web sabe de los probadores (la API está en api/server.ts) */

export interface Tester {
  numero: number;
  nombre: string;
  /** Ya usó su código para la app (solo lo da /api/beta/yo) */
  app?: boolean;
}

/**
 * Marca local de "este navegador es de probador", solo para enseñar el acceso en la cabecera
 * (la cookie de sesión es HttpOnly: JavaScript no la ve). No da acceso a nada: eso lo decide la API.
 */
const FLAG = 'mb-probador';
export const markTester = (yes: boolean) => (yes ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG));
export const isTester = () => localStorage.getItem(FLAG) === '1';

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

/** Acepta una invitación: enlace, código de invitación o código para la app. null si no vale */
export async function accept(codigo: string): Promise<Tester | null> {
  const res = await post('/api/beta/aceptar', { codigo });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  markTester(true);
  return res.json();
}

/** Probador de este navegador; null si no lo es */
export async function whoAmI(): Promise<Tester | null> {
  const res = await fetch('/api/beta/yo', { cache: 'no-store' });
  if (res.status === 401) {
    markTester(false);
    return null;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  markTester(true);
  return res.json();
}

/** Código XXXX-XXXX para usar la invitación en la app del móvil; null si ya tiene app (una por invitación) */
export async function appCode(): Promise<{ codigo: string; caduca: string } | null> {
  const res = await post('/api/beta/app', {});
  if (res.status === 409) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
