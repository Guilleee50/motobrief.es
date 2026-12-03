import type { Verdict } from './verdict.ts';

/**
 * Mensaje al compartir la previsión (WhatsApp, Telegram...). Lleva la hora porque quien lo
 * recibe puede leerlo más tarde; el enlace lo añade el navegador (o la copia, si no hay
 * menú de compartir).
 */
export function shareText(v: Pick<Verdict, 'headline' | 'detail'>, zoneName: string, clock: string): string {
  return `¿Llueve para ir en moto en ${zoneName}? A las ${clock}: ${v.headline}. ${v.detail}`;
}
