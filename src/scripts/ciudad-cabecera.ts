// Tu ciudad, arriba a la derecha en las páginas interiores (Interior.astro): se ve cuál es y se cambia sin
// volver a la portada. Elegirla es hacerla tuya, como en la portada. Qué pasa después depende de la página
// (data-al-cambiar): 'suave' no recarga (no se pierde lo que se esté escribiendo), 'recarga' vuelve a cargarla
// con la nueva y 'pagina' (Lluvia) va a la de esa ciudad. Con 'trayecto' (Ida y vuelta, Qué me pongo), si hay
// trayecto manda él: el botón lo enseña y lleva a cambiarlo; si no, como 'recarga'.
import { abrirCiudad } from './dialogo-ciudad';
import { contextoGuardado } from './hoy';
import { rutaTrayecto } from '../lib/portada';
import { DEFAULT_ZONE, enCataluna, zoneById, zonePath, type Zone } from '../lib/zones';
import { guardarZona, paisajeDe } from '../lib/zone-choice';
import { GASOLINA_KEY, leerAjustes } from '../lib/gasolineras';
import { parseSpan } from '../lib/commute';

/** Al elegir en una página 'suave' (detail: la ciudad) */
export const CIUDAD_CAMBIADA = 'dm-ciudad';

export function iniciarCiudadCabecera(): void {
  const boton = document.querySelector<HTMLButtonElement>('[data-tu-ciudad]');
  if (!boton) return;
  const nombre = boton.querySelector<HTMLElement>('[data-tu-ciudad-nombre]')!;
  const modo = boton.dataset.alCambiar!;
  const { trayecto, zonaLluvia, elegida } = contextoGuardado();
  let zona: Zone | null = zoneById(boton.dataset.tuCiudad) ?? (elegida ? zonaLluvia : null);

  if (modo === 'trayecto' && trayecto) {
    const a = document.createElement('a');
    a.className = boton.className;
    a.href = `/trayecto?volver=${location.pathname}`;
    a.dataset.tuTrayecto = '';
    // Barlow no tiene la flecha
    a.textContent = rutaTrayecto(trayecto).replace(' → ', ' a ');
    a.setAttribute('aria-label', `Tu trayecto: ${a.textContent}. Cambiarlo`);
    boton.replaceWith(a);
    return;
  }

  const pintar = () => (nombre.textContent = zona?.name ?? 'Elige ciudad');
  pintar();
  boton.classList.add('lista');
  boton.addEventListener('click', () => abrirCiudad({ titulo: 'Tu ciudad', actual: zona, elegir }));

  function elegir(z: Zone) {
    let guardada = true;
    try {
      guardarZona((k, v) => localStorage.setItem(k, v), z);
      ponerEnHerramientas(z);
    } catch {
      guardada = false; // bloqueado: vale para esta visita
    }
    zona = z;
    pintar();
    if (modo === 'pagina') location.href = zonePath(z);
    else if (modo !== 'suave' && guardada) location.reload();
    else {
      document.documentElement.dataset.paisaje = paisajeDe(z);
      document.dispatchEvent(new CustomEvent(CIUDAD_CAMBIADA, { detail: z }));
    }
  }
}

/** La franja de Ida y vuelta y Gasolineras recuerdan su propio sitio: si se cambia la ciudad desde ahí, van con ella */
function ponerEnHerramientas(z: Zone): void {
  if (location.pathname.startsWith('/ida-y-vuelta')) {
    const franja = parseSpan(json(localStorage.getItem('mb-franja')));
    if (franja) localStorage.setItem('mb-franja', JSON.stringify({ ...franja, zone: z.id }));
  }
  if (location.pathname.startsWith('/gasolineras')) {
    const { tipo } = leerAjustes(localStorage.getItem(GASOLINA_KEY), () => true);
    // Fuera de Cataluña no hay precios: la página lo dice y enseña los de Barcelona
    localStorage.setItem(GASOLINA_KEY, JSON.stringify({ tipo, donde: `zona:${(enCataluna(z.id) ? z : DEFAULT_ZONE).id}` }));
  }
}
function json(s: string | null): unknown {
  try {
    return JSON.parse(s ?? 'null');
  } catch {
    return null;
  }
}
