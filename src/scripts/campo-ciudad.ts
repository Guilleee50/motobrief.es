// Los campos de ciudad de un formulario (src/components/CampoCiudad.astro) con el buscador en un diálogo
// (DialogoCiudad.astro). Al elegir, el <input hidden> avisa con `input` y `change`, como un desplegable.
import { iniciarBuscador, type Sugeridas } from './buscador';
import { zoneById, type Zone } from '../lib/zones';

export interface Ciudades {
  /** Pone una ciudad en un campo, sin avisar */
  poner(name: string, id: string): void;
}

export function iniciarCiudades(form: HTMLFormElement, sugeridas?: (name: string) => Sugeridas | undefined): Ciudades {
  const dialogo = document.querySelector<HTMLDialogElement>('[data-ciudades]')!;
  const titulo = dialogo.querySelector<HTMLElement>('#ciudades-titulo')!;
  const campo = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  let abierto = '';

  function poner(name: string, id: string) {
    const z = zoneById(id);
    if (!z) return;
    campo(name).value = z.id;
    document.getElementById(`${name}-ciudad`)!.textContent = z.name;
  }

  const buscador = iniciarBuscador(dialogo.querySelector<HTMLElement>('[data-buscador]')!, (z: Zone) => {
    dialogo.close();
    if (z.id === campo(abierto).value) return;
    poner(abierto, z.id);
    for (const tipo of ['input', 'change']) campo(abierto).dispatchEvent(new Event(tipo, { bubbles: true }));
  });

  for (const b of form.querySelectorAll<HTMLButtonElement>('[data-ciudad]')) {
    b.addEventListener('click', () => {
      abierto = b.dataset.ciudad!;
      titulo.textContent = b.dataset.etiqueta!;
      buscador.preparar(zoneById(campo(abierto).value) ?? null, sugeridas?.(abierto));
      dialogo.showModal();
      // Como en la portada: con el dedo, sin abrir el teclado, y el foco en el título y no en «Cerrar»
      if (matchMedia('(pointer: fine)').matches) buscador.enfocar();
      else titulo.focus();
    });
  }
  dialogo.querySelector('[data-ciudades-cerrar]')!.addEventListener('click', () => dialogo.close());
  // Tocar fuera (el fondo es el propio <dialog>)
  dialogo.addEventListener('click', (ev) => {
    const r = dialogo.getBoundingClientRect();
    const dentro = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    if (ev.target === dialogo && !dentro) dialogo.close();
  });
  return { poner };
}
