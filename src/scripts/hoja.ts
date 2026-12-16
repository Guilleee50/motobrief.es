// La hoja de la portada en el móvil: cerrada asoma por abajo; abierta, sube hasta dejar a la vista el
// titular, el dibujo del cielo se aparta y sale el pollito. Se abre con su botón (ratón, teclado),
// arrastrándola o tocándola. Todo el movimiento es CSS (portada.css, clase "abierta" en .marco); en
// iPad, PC y con el móvil tumbado no hay hoja: el panel se ve entero y este script no hace nada.
import { HOLGURA, quedaAbierta, sujetar, velocidadFinal, type Punto } from '../lib/hoja';

/** Mismas medidas que en portada.css */
const HAY_HOJA = '(orientation: portrait) and (max-width: 699.98px) and (min-height: 560px)';

/** Devuelve la función que hay que llamar cuando cambian las filas */
export function iniciarHoja(): () => void {
  const marco = document.querySelector<HTMLElement>('.marco')!;
  const panel = marco.querySelector<HTMLElement>('.panel')!;
  const lista = panel.querySelector<HTMLElement>('.panel-lista')!;
  const boton = panel.querySelector<HTMLButtonElement>('[data-hoja]')!;
  const etiqueta = boton.querySelector<HTMLElement>('[data-hoja-etiqueta]')!;
  const medida = matchMedia(HAY_HOJA);
  const abierta = () => marco.classList.contains('abierta');
  /** Cuánto baja la hoja al cerrarse (--recorrido, en px gracias a @property) */
  const recorrido = () => parseFloat(getComputedStyle(panel).getPropertyValue('--recorrido')) || 0;

  /** Lo que no se ve (o menos de la mitad) no recibe el foco. Con la hoja abierta (o sin hoja), todo se puede usar */
  function ajustar() {
    const cerrada = medida.matches && !abierta();
    const arriba = panel.getBoundingClientRect().top;
    const visible = panel.clientHeight - recorrido();
    for (const el of panel.querySelectorAll<HTMLElement>('.filas > li, .panel-pie a')) {
      const { top, bottom } = el.getBoundingClientRect();
      el.inert = cerrada && (top + bottom) / 2 - arriba > visible;
    }
    // Si no hay nada que desplazar, la hoja abierta se puede arrastrar desde cualquier sitio
    panel.classList.toggle('cabe', lista.scrollHeight <= lista.clientHeight + 1);
  }

  function poner(abrir: boolean) {
    if (!abrir) {
      lista.scrollTop = 0;
      // Cerrar con Escape desde una fila: el foco, al botón, que sigue a la vista
      if (lista.contains(document.activeElement)) boton.focus({ preventScroll: true });
    }
    marco.classList.toggle('abierta', abrir);
    boton.setAttribute('aria-expanded', String(abrir));
    etiqueta.textContent = abrir ? 'Cerrar' : 'Ver todo';
    ajustar();
  }

  boton.addEventListener('click', () => poner(!abierta()));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && medida.matches && abierta() && !document.querySelector('dialog[open]')) poner(false);
  });
  // Tocar la hoja cerrada donde no hay enlace (también uno a medias, que no responde) la abre;
  // tocar el paisaje con la hoja abierta la cierra
  marco.addEventListener('click', (ev) => {
    if (!medida.matches || (ev.target as Element).closest('a, button')) return;
    if (panel.contains(ev.target as Node) !== abierta()) poner(!abierta());
  });

  // ── Arrastre ──
  let dedo: { id: number; y: number; desde: number; tope: number; moviendo: boolean; puntos: Punto[] } | null = null;
  let acabaDeArrastrar = false;

  panel.addEventListener('pointerdown', (ev) => {
    acabaDeArrastrar = false;
    if (!medida.matches || !ev.isPrimary || ev.button !== 0) return;
    // Abierta y con lista larga, dentro de la lista manda el desplazamiento
    if (abierta() && !panel.classList.contains('cabe') && lista.contains(ev.target as Node)) return;
    const tope = recorrido();
    dedo = { id: ev.pointerId, y: ev.clientY, desde: abierta() ? 0 : tope, tope, moviendo: false, puntos: [{ y: ev.clientY, t: ev.timeStamp }] };
  });
  panel.addEventListener('pointermove', (ev) => {
    if (!dedo || ev.pointerId !== dedo.id) return;
    if (!dedo.moviendo) {
      if (Math.abs(ev.clientY - dedo.y) < HOLGURA) return;
      dedo.moviendo = true;
      dedo.y = ev.clientY;
      panel.setPointerCapture(dedo.id);
      marco.classList.add('arrastrando');
    }
    dedo.puntos.push({ y: ev.clientY, t: ev.timeStamp });
    const posicion = sujetar(dedo.desde + ev.clientY - dedo.y, dedo.tope);
    marco.style.setProperty('--arrastre', `${posicion - dedo.desde}px`);
  });
  function soltar(ev: PointerEvent) {
    if (!dedo || ev.pointerId !== dedo.id) return;
    const d = dedo;
    dedo = null;
    if (!d.moviendo) return;
    acabaDeArrastrar = true;
    marco.classList.remove('arrastrando');
    marco.style.removeProperty('--arrastre');
    const velocidad = ev.type === 'pointercancel' ? 0 : velocidadFinal(d.puntos, ev.timeStamp);
    poner(quedaAbierta(sujetar(d.desde + d.puntos.at(-1)!.y - d.y, d.tope), d.tope, velocidad));
  }
  panel.addEventListener('pointerup', soltar);
  panel.addEventListener('pointercancel', soltar);
  // El navegador manda un clic al soltar: después de arrastrar no cuenta
  panel.addEventListener(
    'click',
    (ev) => {
      if (!acabaDeArrastrar || ev.detail === 0) return;
      acabaDeArrastrar = false;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
  // Con el ratón, que arrastrar desde una fila no arrastre el enlace
  panel.addEventListener('dragstart', (ev) => ev.preventDefault());

  medida.addEventListener('change', () => poner(false));
  addEventListener('resize', ajustar);
  document.fonts.ready.then(ajustar);
  ajustar();
  return ajustar;
}
