// El enlace «Pon tu trayecto» / «Cambiar trayecto» de las herramientas: si hay uno guardado pero manda la ciudad, vuelve a él
import { elegirTrayecto } from '../lib/manda';
import { rutaTrayecto } from '../lib/portada';
import type { Trayecto } from '../lib/trayecto';

/** `texto`: dónde se escribe, dentro de un enlace a /trayecto */
export function enlaceTrayecto(texto: HTMLElement, trayecto: Trayecto | null, guardado: Trayecto | null): void {
  if (trayecto) texto.textContent = `${rutaTrayecto(trayecto)} · Cambiar trayecto`;
  else if (guardado) {
    texto.textContent = 'Volver a mi trayecto';
    texto.closest('a')!.addEventListener('click', (e) => {
      e.preventDefault();
      elegirTrayecto((k) => localStorage.getItem(k), (k, v) => localStorage.setItem(k, v), guardado);
      location.reload();
    });
  }
}
