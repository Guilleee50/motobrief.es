// Sincroniza los ajustes con la cuenta, si la hay (lógica en src/lib/cuenta.ts). Sin cuenta no hace
// nada: ni una petición. Cuándo: al abrir una página, al volver a ella, poco después de cambiar algo
// y al salir si queda algo sin enviar.
import { leerTrayecto, TRAYECTO_KEY } from '../lib/trayecto';
import { seguirTrayecto } from './avisos-trayecto';
import { aplicar, cambios, CUENTA_API, detectar, hayCuenta, leerEstado, SYNC_KEY, type Estado } from '../lib/cuenta';

/** Al ir de página en página no se pregunta cada vez */
const CADA_MS = 60_000;
const PAUSA_MS = 1500;
const ULTIMA = 'dm-sync-ultima';
const RECARGA = 'dm-sync-recarga';

const get = (k: string) => localStorage.getItem(k);
const set = (k: string, v: string) => localStorage.setItem(k, v);
const pendientes = (e: Estado) => Object.keys(e.pendiente).length > 0;

async function pedir(estado: Estado | null, keepalive: boolean): Promise<unknown | null> {
  const res = await fetch(`${CUENTA_API}/datos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cambios: estado ? cambios(estado, Date.now()) : {} }),
    cache: 'no-store',
    keepalive,
  });
  if (res.status === 401) {
    // Sesión cerrada desde otro dispositivo o cuenta borrada: los ajustes se quedan aquí
    localStorage.removeItem(SYNC_KEY);
    return null;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { ajustes: unknown }).ajustes;
}

let enMarcha: Promise<string[]> | null = null;

/** Envía lo pendiente y trae lo de la cuenta. Devuelve qué ajustes han cambiado en este dispositivo */
export function sincronizar(keepalive = false): Promise<string[]> {
  enMarcha ??= (async () => {
    const cambiados: string[] = [];
    // La primera vez son dos vueltas: traer lo de la cuenta y subir lo que solo estaba aquí
    for (let vuelta = 0; vuelta < 2; vuelta++) {
      let estado = leerEstado(get(SYNC_KEY));
      if (estado) {
        estado = detectar(estado, get, Date.now());
        // Antes de enviar: si falla o se cierra la página, el cambio conserva su hora
        set(SYNC_KEY, JSON.stringify(estado));
      }
      const ajustes = await pedir(estado, keepalive);
      if (ajustes === null) return cambiados;
      const r = aplicar(estado, ajustes, get, set, Date.now());
      set(SYNC_KEY, JSON.stringify(r.estado));
      sessionStorage.setItem(ULTIMA, String(Date.now()));
      cambiados.push(...r.cambiados);
      if (!pendientes(r.estado)) break;
    }
    // Cambiado en otro dispositivo: que los avisos de este no sigan con las horas de antes
    const { trayecto } = leerTrayecto(get);
    if (trayecto && cambiados.includes(TRAYECTO_KEY)) await seguirTrayecto(trayecto);
    return cambiados;
  })().finally(() => (enMarcha = null));
  return enMarcha;
}

function hayAlgoNuevo(): boolean {
  const estado = leerEstado(get(SYNC_KEY));
  return !estado || pendientes(detectar(estado, get, Date.now()));
}

/** En las páginas (la de la cuenta llama a sincronizar() por su lado) */
export function empezar(): void {
  if (!hayCuenta(document.cookie)) return;
  let tocada = false;
  let espera: number | undefined;
  for (const tipo of ['pointerdown', 'keydown']) addEventListener(tipo, () => (tocada = true), { once: true, capture: true });

  const alAbrir = async () => {
    if (!hayAlgoNuevo() && Date.now() - Number(sessionStorage.getItem(ULTIMA)) < CADA_MS) return;
    const cambiados = await sincronizar();
    // La página ya se ha pintado con lo de antes: se repite, salvo que ya la estén usando
    if (!cambiados.length || tocada || Date.now() - Number(sessionStorage.getItem(RECARGA)) < 10_000) return;
    sessionStorage.setItem(RECARGA, String(Date.now()));
    location.reload();
  };
  const callado = (p: Promise<unknown>) => p.catch(() => {}); // sin conexión: será la próxima vez

  callado(alAbrir());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') callado(alAbrir());
    else if (hayAlgoNuevo()) callado(sincronizar(true));
  });
  for (const tipo of ['change', 'click']) {
    document.addEventListener(tipo, () => {
      clearTimeout(espera);
      espera = window.setTimeout(() => hayAlgoNuevo() && callado(sincronizar()), PAUSA_MS);
    });
  }
}
