/**
 * Quedadas en el navegador: llamadas a la API, «Tus quedadas» en localStorage y el formulario.
 * Lo comparten /quedadas y /q/<código>. La lógica sin DOM, en quedadas.ts.
 */
import { nowInZone } from './commute.ts';
import { leerDatos, leerMias, leerQuedada, conMia, sinMia, MAX_DIAS_ANTES, QUEDADAS_API, QUEDADAS_KEY, sumarDias, textoCompartir, TZ, type Datos, type Mia, type Quedada } from './quedadas.ts';

export const hoy = () => nowInZone(TZ).slice(0, 10);

function almacen(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null; // bloqueado: la quedada se ve, pero no se recuerda
  }
}

export const mias = (): Mia[] => conMia(leerMias(almacen()?.getItem(QUEDADAS_KEY) ?? null), null, hoy());

function guardarMias(xs: Mia[]): void {
  try {
    const ls = almacen();
    if (!ls) return;
    if (xs.length) ls.setItem(QUEDADAS_KEY, JSON.stringify(xs));
    else ls.removeItem(QUEDADAS_KEY);
  } catch {
    // lleno: vale para esta visita
  }
}

/**
 * Guarda (o actualiza) una en «Tus quedadas»; con `clave`, es tuya. `visto`: la estás viendo en su página
 * (la lista deja de marcarla como cambiada); desde la lista, no
 */
export function recordar(q: Quedada, { clave, visto = false }: { clave?: string; visto?: boolean } = {}): void {
  guardarMias(conMia(mias(), { codigo: q.codigo, ...(clave ? { clave } : {}), q, ...(visto ? { visto: q.cambiada } : {}) }, hoy()));
}
export const olvidar = (codigo: string) => guardarMias(sinMia(mias(), codigo, hoy()));
export const claveDe = (codigo: string) => mias().find((m) => m.codigo === codigo)?.clave;

export class ErrorApi extends Error {
  constructor(public status: number) {
    super(`La API ha respondido ${status}`);
  }
}

async function pedir(ruta: string, body?: unknown, base = QUEDADAS_API): Promise<unknown> {
  const res = await fetch(`${base}${ruta}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new ErrorApi(res.status);
  return res.json();
}

export async function crear(datos: Datos): Promise<{ quedada: Quedada; clave: string }> {
  const r = (await pedir('', datos)) as { quedada: unknown; clave: unknown };
  const quedada = leerQuedada(r.quedada);
  if (!quedada || typeof r.clave !== 'string') throw new Error('Respuesta inesperada');
  return { quedada, clave: r.clave };
}

export async function ver(codigo: string): Promise<Quedada> {
  const q = leerQuedada(await pedir(`/${codigo}`));
  if (!q) throw new Error('Respuesta inesperada');
  return q;
}

export async function cambiar(codigo: string, clave: string, cambio: Datos | { cancelada: boolean }): Promise<Quedada> {
  const q = leerQuedada(await pedir(`/${codigo}`, { clave, ...cambio }));
  if (!q) throw new Error('Respuesta inesperada');
  return q;
}

/** Pone los límites del día (hoy a MAX_DIAS_ANTES) y, si se da, lo que ya tiene la quedada */
export function prepararForm(form: HTMLFormElement, datos?: Datos): void {
  const h = hoy();
  const dia = form.elements.namedItem('dia') as HTMLInputElement;
  dia.min = h;
  dia.max = sumarDias(h, MAX_DIAS_ANTES);
  if (datos) {
    (form.elements.namedItem('ruta') as HTMLSelectElement).value = datos.ruta;
    dia.value = datos.dia;
    (form.elements.namedItem('salida') as HTMLInputElement).value = datos.salida;
    (form.elements.namedItem('vuelta') as HTMLInputElement).value = datos.vuelta;
  } else if (!dia.value) {
    // El próximo sábado (si hoy es sábado, hoy)
    const d = new Date(`${h}T12:00:00Z`).getUTCDay();
    dia.value = sumarDias(h, (6 - d + 7) % 7);
  }
}

/** Lo del formulario, o un texto que explica qué falla */
export function leerForm(form: HTMLFormElement): Datos | string {
  const f = new FormData(form);
  const raw = { ruta: f.get('ruta'), dia: f.get('dia'), salida: f.get('salida'), vuelta: f.get('vuelta') };
  const datos = leerDatos(raw, hoy());
  if (datos) return datos;
  if (!raw.dia) return 'Elige el día.';
  if (typeof raw.dia === 'string' && raw.dia < hoy()) return 'Ese día ya ha pasado.';
  if (typeof raw.dia === 'string' && raw.dia > sumarDias(hoy(), MAX_DIAS_ANTES)) return `Como mucho, con ${MAX_DIAS_ANTES} días de antelación.`;
  if (!raw.salida || !raw.vuelta) return 'Pon la hora de salida y la de vuelta.';
  return 'La vuelta tiene que ser al menos media hora después de la salida, el mismo día.';
}

/**
 * Comparte con el menú del móvil o, si no hay, copia el texto. Devuelve qué decir (null si se compartió
 * o se canceló). Solo `text` (con el enlace dentro): con `url` aparte, WhatsApp lo pone dos veces
 */
export async function compartir(q: Quedada): Promise<string | null> {
  const url = `${location.origin}/q/${q.codigo}`;
  const texto = textoCompartir(q, hoy(), url);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Quedada en moto', text: texto });
      return null;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return null;
    }
  }
  try {
    await navigator.clipboard.writeText(texto);
    return 'Copiado. Pégalo en el grupo.';
  } catch {
    return `Copia el enlace: ${url}`;
  }
}

/** Por qué no ha ido una llamada, en palabras */
export function porQue(err: unknown): string {
  if (err instanceof ErrorApi) {
    if (err.status === 403) return 'Hoy ya se han creado muchas quedadas desde aquí. Prueba mañana.';
    if (err.status === 429) return 'Demasiados intentos seguidos. Espera un minuto.';
    if (err.status === 400) return 'Algo no cuadra en los datos. Revisa el día y las horas.';
  }
  return navigator.onLine ? 'Ahora no se puede. Prueba en un rato.' : 'Sin conexión. Prueba cuando vuelva la cobertura.';
}

// ── «Avísame» (0.42.0, probadores): api/quedada-avisos.ts ──

const AVISAME_API = '/api/beta/quedadas';

/** Clave VAPID y si este navegador lo tiene activado; null si no es probador */
export async function verAvisame(codigo: string): Promise<{ clave: string; activo: boolean } | null> {
  try {
    return (await pedir(`/${codigo}`, undefined, AVISAME_API)) as { clave: string; activo: boolean };
  } catch (err) {
    if (err instanceof ErrorApi && err.status === 401) return null;
    throw err;
  }
}

export async function activarAvisame(codigo: string, sub: PushSubscription): Promise<void> {
  await pedir(`/${codigo}`, { suscripcion: sub.toJSON() }, AVISAME_API);
}

export async function quitarAvisame(codigo: string): Promise<void> {
  await pedir(`/${codigo}/quitar`, {}, AVISAME_API);
}
