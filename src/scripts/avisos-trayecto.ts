// Los avisos de Ida y vuelta de este dispositivo siguen a «Tu trayecto»: al guardarlo, al llegar cambiado con la cuenta
// (cuenta-sync.ts) y al abrir Ida y vuelta. Sin suscripción en el navegador no se pregunta nada al servidor.
import { getAlerts, removeAlerts, saveAlerts, type AlertSettings } from '../lib/avisos';
import { aCommute, type Trayecto } from '../lib/trayecto';

export type Seguido = 'sin-avisos' | 'ok' | 'error';

/** ¿Los avisos son los de este trayecto? */
export const alDia = (a: AlertSettings, t: Trayecto): boolean =>
  a.ida === t.ida && a.vuelta === t.vuelta && a.minutos === t.minutos && a.origen === t.salida && a.destino === t.llegada && a.dias === t.dias;

/** La suscripción y los avisos de este dispositivo; null: no tiene. Lanza si no se puede saber */
async function activos(): Promise<{ sub: PushSubscription; aviso: AlertSettings } | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  try {
    const { aviso } = await getAlerts();
    return aviso ? { sub, aviso } : null;
  } catch (err) {
    // No es probador: puede tener la suscripción por otra cosa
    if ((err as Error).message === 'HTTP 401') return null;
    throw err;
  }
}

export async function seguirTrayecto(t: Trayecto): Promise<Seguido> {
  try {
    const hay = await activos();
    if (!hay) return 'sin-avisos';
    if (!alDia(hay.aviso, t)) await saveAlerts(hay.sub, aCommute(t), t.dias);
    return 'ok';
  } catch (err) {
    console.error(err);
    return 'error';
  }
}

/** ¿Quedan avisos activos? (al quitar el trayecto). Si no se puede saber, no */
export async function quedanAvisos(): Promise<boolean> {
  return activos().then((x) => x !== null, () => false);
}
export { removeAlerts as desactivarAvisos };
