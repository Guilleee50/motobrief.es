// El diálogo para elegir ciudad de las páginas interiores (src/components/DialogoCiudad.astro, uno por página,
// en Interior.astro): lo abren el botón de la cabecera (ciudad-cabecera.ts) y los campos de ciudad (campo-ciudad.ts).
import { iniciarBuscador, type Buscador, type OpcionTrayecto, type Sugeridas } from './buscador';
import type { Zone } from '../lib/zones';

interface Peticion {
  titulo: string;
  /** La de ahora (null: aún no ha elegido) */
  actual: Zone | null;
  sugeridas?: Sugeridas;
  elegir: (z: Zone) => void;
  /** «Mi trayecto» (solo el botón de la cabecera) */
  trayecto?: OpcionTrayecto;
}
let buscador: Buscador | null = null;
let peticion: Peticion | null = null;

export function abrirCiudad(p: Peticion): void {
  const dialogo = document.querySelector<HTMLDialogElement>('[data-ciudades]')!;
  const titulo = dialogo.querySelector<HTMLElement>('#ciudades-titulo')!;
  if (!buscador) {
    buscador = iniciarBuscador(dialogo.querySelector<HTMLElement>('[data-buscador]')!, (z) => {
      dialogo.close();
      peticion?.elegir(z);
    });
    dialogo.querySelector('[data-ciudades-cerrar]')!.addEventListener('click', () => dialogo.close());
    // Tocar fuera (el fondo es el propio <dialog>)
    dialogo.addEventListener('click', (ev) => {
      const r = dialogo.getBoundingClientRect();
      const dentro = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (ev.target === dialogo && !dentro) dialogo.close();
    });
  }
  peticion = p;
  titulo.textContent = p.titulo;
  const { trayecto } = p;
  buscador.preparar(p.actual, p.sugeridas, trayecto && { ...trayecto, elegir: () => (dialogo.close(), trayecto.elegir()) });
  dialogo.showModal();
  // Como en la portada: con el dedo, sin abrir el teclado, y el foco en el título y no en «Cerrar»
  if (matchMedia('(pointer: fine)').matches) buscador.enfocar();
  else titulo.focus();
}
