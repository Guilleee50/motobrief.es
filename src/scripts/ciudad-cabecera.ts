// El botón de arriba a la derecha de las páginas interiores (Interior.astro): dice qué manda, tu ciudad o «Mi
// trayecto», y abre el desplegable para cambiarlo sin salir de la página. Lo elegido vale en toda la web
// (src/lib/manda.ts). Qué pasa después depende de la página (data-al-cambiar): 'suave' no recarga (no se pierde lo que
// se esté escribiendo; avisa con CIUDAD_CAMBIADA), 'recarga' vuelve a cargarla y 'pagina' (Lluvia) va a la de esa
// ciudad.
import { abrirCiudad } from './dialogo-ciudad';
import { contextoGuardado } from './hoy';
import { elegirCiudad, elegirTrayecto } from '../lib/manda';
import { textoTrayecto } from '../lib/portada';
import { zoneById, zonePath, type Zone } from '../lib/zones';
import { paisajeDe } from '../lib/zone-choice';

/** Al elegir en una página 'suave' (detail: la ciudad; si ha elegido el trayecto, su salida) */
export const CIUDAD_CAMBIADA = 'dm-ciudad';
/** Al guardar o quitar el trayecto sin recargar (/trayecto): el botón se repinta */
export const TRAYECTO_CAMBIADO = 'dm-trayecto-cambiado';
export const MI_TRAYECTO = 'Mi trayecto';

const get = (k: string) => localStorage.getItem(k);
const set = (k: string, v: string) => localStorage.setItem(k, v);

export function iniciarCiudadCabecera(): void {
  const boton = document.querySelector<HTMLButtonElement>('[data-tu-ciudad]');
  if (!boton) return;
  const nombre = boton.querySelector<HTMLElement>('[data-tu-ciudad-nombre]')!;
  const modo = boton.dataset.alCambiar!;
  /** La página de una ciudad (Lluvia): el botón dice cuál es, mande lo que mande */
  const fija = zoneById(boton.dataset.tuCiudad) ?? null;
  /** Elegida con el almacenamiento bloqueado: vale para esta visita */
  let suelta: Zone | null = null;

  const actual = () => {
    const c = contextoGuardado();
    return { ...c, enTrayecto: !fija && !suelta && c.trayecto !== null, zona: fija ?? suelta ?? (c.elegida ? c.zonaLluvia : null) };
  };
  const pintar = () => {
    const { enTrayecto, zona } = actual();
    nombre.textContent = enTrayecto ? MI_TRAYECTO : (zona?.name ?? 'Elige ciudad');
  };
  pintar();
  boton.classList.add('lista');
  document.addEventListener(TRAYECTO_CAMBIADO, pintar);
  boton.addEventListener('click', () => {
    const { enTrayecto, guardado, zona } = actual();
    abrirCiudad({
      titulo: 'Tu ciudad',
      actual: zona,
      elegir: (z) => cambiar(z, () => elegirCiudad(get, set, z), zonePath(z)),
      trayecto: guardado
        ? { texto: textoTrayecto(guardado), activo: enTrayecto, elegir: () => cambiar(zoneById(guardado.salida)!, () => elegirTrayecto(get, set, guardado), '/lluvia') }
        : undefined,
    });
  });

  function cambiar(z: Zone, guardar: () => void, pagina: string) {
    let guardada = true;
    try {
      guardar();
    } catch {
      guardada = false; // bloqueado
      suelta = z;
    }
    if (modo === 'pagina') location.href = pagina;
    else if (modo === 'recarga' && guardada) location.reload();
    else {
      pintar();
      document.documentElement.dataset.paisaje = paisajeDe(z);
      document.dispatchEvent(new CustomEvent(CIUDAD_CAMBIADA, { detail: z }));
    }
  }
}
