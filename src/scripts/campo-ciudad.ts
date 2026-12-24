// Los campos de ciudad de un formulario (src/components/CampoCiudad.astro). Al elegir, el <input hidden> avisa
// con `input` y `change`, como un desplegable.
import { abrirCiudad } from './dialogo-ciudad';
import type { Sugeridas } from './buscador';
import { zoneById } from '../lib/zones';

export interface Ciudades {
  /** Pone una ciudad en un campo, sin avisar */
  poner(name: string, id: string): void;
}

export function iniciarCiudades(form: HTMLFormElement, sugeridas?: (name: string) => Sugeridas | undefined): Ciudades {
  const campo = (name: string) => form.elements.namedItem(name) as HTMLInputElement;

  function poner(name: string, id: string) {
    const z = zoneById(id);
    if (!z) return;
    campo(name).value = z.id;
    document.getElementById(`${name}-ciudad`)!.textContent = z.name;
  }

  for (const b of form.querySelectorAll<HTMLButtonElement>('[data-ciudad]')) {
    const name = b.dataset.ciudad!;
    b.addEventListener('click', () =>
      abrirCiudad({
        titulo: b.dataset.etiqueta!,
        actual: zoneById(campo(name).value) ?? null,
        sugeridas: sugeridas?.(name),
        elegir(z) {
          if (z.id === campo(name).value) return;
          poner(name, z.id);
          for (const tipo of ['input', 'change']) campo(name).dispatchEvent(new Event(tipo, { bubbles: true }));
        },
      }),
    );
  }
  return { poner };
}
