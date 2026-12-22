// «Avísame» de Mantenimiento (0.39.0): activar, elegir la hora, probar y quitar. Hace falta cuenta: el
// servidor lee de ella las motos (api/avisos.ts). La suscripción del navegador es la misma que la de
// Ida y vuelta y la del resumen: al desactivar uno no se anula.
import { keyBytes, pushSupport } from '../lib/avisos';
import { guardarAvisosMoto, HORA_MOTO, probarAvisosMoto, quitarAvisosMoto, verAvisosMoto } from '../lib/avisos-moto';
import { installHint } from '../lib/install';
import { sincronizar } from './cuenta-sync';

const BLOQUEADAS = 'Las notificaciones de diademoto están bloqueadas en este navegador: permítelas en sus ajustes y vuelve a probar.';

export async function avisosMoto(caja: HTMLElement): Promise<void> {
  const $ = <T extends HTMLElement>(x: string) => caja.querySelector<T>(`[data-avisos-${x}]`)!;
  const hora = $<HTMLSelectElement>('hora');
  const [activar, prueba, quitar] = ['activar', 'prueba', 'quitar'].map((x) => $<HTMLButtonElement>(x));
  const decir = (t: string) => void ($('estado').textContent = t);
  let clave = '';
  let sub: PushSubscription | null = null;

  function poner(si: boolean, texto: string) {
    activar.hidden = si;
    prueba.hidden = quitar.hidden = !si;
    decir(texto);
  }
  function imposible(texto: string) {
    for (const b of [activar, prueba, quitar]) b.hidden = true;
    $('campos').hidden = true;
    decir(texto);
  }
  /** Con el botón parado mientras dura; `falla`, qué decir si no sale */
  async function haciendo(b: HTMLButtonElement | HTMLSelectElement, falla: string, fn: () => Promise<void>) {
    b.disabled = true;
    try {
      await fn();
    } catch (err) {
      console.error(err);
      decir(Notification.permission === 'denied' ? BLOQUEADAS : `${falla} Prueba de nuevo en un rato.`);
    } finally {
      b.disabled = false;
    }
  }

  activar.addEventListener('click', () =>
    haciendo(activar, 'No se han podido activar.', async () => {
      // Lo primero tras el toque: Safari solo deja suscribirse como respuesta directa a él
      const reg = await navigator.serviceWorker.ready;
      sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(clave) }));
      await guardarAvisosMoto(sub, hora.value);
      poner(true, 'Activados. Envía uno de prueba para ver cómo llegan.');
      sincronizar().catch(() => {}); // que la moto ya esté en la cuenta
    }),
  );
  hora.addEventListener('change', () => {
    if (!sub || quitar.hidden) return;
    haciendo(hora, 'No se ha podido guardar la hora.', async () => {
      await guardarAvisosMoto(sub!, hora.value);
      decir('Hora guardada.');
    });
  });
  prueba.addEventListener('click', async () => {
    await haciendo(prueba, 'No se ha podido enviar.', async () => {
      await probarAvisosMoto();
      decir('En camino: llegará en menos de un minuto.');
    });
    // Que no se pidan diez seguidos
    prueba.disabled = true;
    setTimeout(() => (prueba.disabled = false), 30_000);
  });
  quitar.addEventListener('click', () =>
    haciendo(quitar, 'No se han podido desactivar.', async () => {
      await quitarAvisosMoto();
      poner(false, 'Desactivados.');
    }),
  );

  const standalone =
    matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const puede = pushSupport({
    hasPush: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    iosBrowser: installHint({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone }) === 'ios',
  });
  if (puede === 'ios-instalar') {
    return imposible('En iPhone y iPad, los avisos solo llegan con diademoto instalada: en Safari, Compartir → «Añadir a pantalla de inicio», ábrela desde allí y actívalos en esta página.');
  }
  if (puede === 'no') return imposible('Este navegador no puede recibir avisos.');
  try {
    const estado = await verAvisosMoto();
    clave = estado.clave;
    hora.value = estado.aviso?.hora ?? HORA_MOTO;
    if (!estado.cuenta) {
      imposible('');
      $('sin-cuenta').hidden = false;
      return;
    }
    sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (estado.aviso && sub) poner(true, 'Activados en este dispositivo.');
    else poner(false, Notification.permission === 'denied' ? BLOQUEADAS : '');
  } catch (err) {
    console.error(err);
    imposible('Ahora no se pueden comprobar los avisos. Prueba de nuevo en un rato.');
  }
}
