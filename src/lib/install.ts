/**
 * Aviso de instalar de la portada. Donde el navegador ofrece instalar (Chrome, Edge, Samsung)
 * avisa con el evento beforeinstallprompt, y el aviso sale con un botón; eso no se decide aquí.
 * - "ios": iPhone o iPad. No hay evento: se explica a mano (Compartir → Añadir a pantalla de inicio).
 * - null: ya instalada (abierta como app), o se espera al evento.
 */
export type InstallHint = 'ios' | null;

export interface InstallEnv {
  userAgent: string;
  /** navigator.maxTouchPoints: el iPad se presenta como Mac, pero táctil */
  maxTouchPoints: number;
  /** Abierta como app: display-mode standalone o navigator.standalone (iOS) */
  standalone: boolean;
}

export function installHint(env: InstallEnv): InstallHint {
  if (env.standalone) return null;
  const ios = /iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1);
  return ios ? 'ios' : null;
}

/** Tras «Ahora no», el aviso no vuelve a salir en este tiempo */
export const INSTALL_SNOOZE_MS = 30 * 24 * 3_600_000;

export function installSnoozed(dismissedAt: string | null, now: number): boolean {
  const t = Number(dismissedAt);
  return dismissedAt !== null && Number.isFinite(t) && now - t < INSTALL_SNOOZE_MS;
}
