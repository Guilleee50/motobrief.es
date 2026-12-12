// Las favoritas en el navegador (portada y plantilla de herramienta): lista en localStorage
// (dm-favoritas, en el orden del registro), clases fav-<id> en <html> (las lee el CSS de la
// portada, ver public/favoritas.js), aria-pressed de cada ★ y el aviso de 5 s con «Deshacer».
import { abiertas, herramienta } from '../lib/herramientas';

export const FAVORITAS_KEY = 'dm-favoritas';
const AVISO_MS = 5000;

const almacen = (() => {
  try {
    return localStorage;
  } catch {
    return null; // bloqueado: las ★ funcionan mientras la página siga abierta
  }
})();
let enMemoria = '[]';

export function leerFavoritas(): string[] {
  try {
    const v = JSON.parse(almacen?.getItem(FAVORITAS_KEY) ?? enMemoria);
    return Array.isArray(v) ? v.filter((id) => typeof id === 'string' && herramienta(id)) : [];
  } catch {
    return [];
  }
}

/** `alCambiar`: tras cada cambio (y al empezar), con la lista nueva */
export function iniciarFavoritas(alCambiar: (lista: string[]) => void = () => {}): void {
  const html = document.documentElement;
  const estrellas = () => [...document.querySelectorAll<HTMLButtonElement>('[data-favorita]')];

  function aplicar(lista: string[]) {
    for (const h of abiertas()) html.classList.toggle(`fav-${h.id}`, lista.includes(h.id));
    html.classList.toggle('con-favoritas', lista.length > 0);
    estrellas().forEach((b) => b.setAttribute('aria-pressed', String(lista.includes(b.dataset.favorita!))));
    alCambiar(lista);
  }
  function cambiar(id: string, poner: boolean) {
    const lista = leerFavoritas().filter((x) => x !== id);
    if (poner) lista.push(id);
    const ordenada = abiertas()
      .map((h) => h.id)
      .filter((x) => lista.includes(x));
    enMemoria = JSON.stringify(ordenada);
    almacen?.setItem(FAVORITAS_KEY, enMemoria);
    aplicar(ordenada);
  }
  aplicar(leerFavoritas());

  const aviso = document.querySelector<HTMLElement>('[data-aviso]')!;
  const texto = aviso.querySelector<HTMLElement>('[data-aviso-texto]')!;
  const deshacer = aviso.querySelector<HTMLButtonElement>('[data-aviso-deshacer]')!;
  let temporizador = 0;
  let quitada: string | null = null;
  function avisar(frase: string, conDeshacer: boolean) {
    clearTimeout(temporizador);
    texto.textContent = frase;
    deshacer.hidden = !conDeshacer;
    aviso.classList.add('visible');
    temporizador = window.setTimeout(() => {
      aviso.classList.remove('visible');
      texto.textContent = '';
      deshacer.hidden = true;
    }, AVISO_MS);
  }
  /** La ★ que se ve de esa herramienta (la pulsada puede haberse escondido al cambiar) */
  const visible = (id: string) => estrellas().find((b) => b.dataset.favorita === id && b.offsetParent !== null);

  document.addEventListener('click', (e) => {
    const boton = (e.target as Element).closest<HTMLButtonElement>('[data-favorita]');
    if (!boton) return;
    const id = boton.dataset.favorita!;
    const poner = boton.getAttribute('aria-pressed') !== 'true';
    cambiar(id, poner);
    quitada = poner ? null : id;
    avisar(poner ? 'Añadida a tus favoritas' : 'Quitada de tus favoritas', !poner);
    if (boton.offsetParent === null) visible(id)?.focus();
  });
  deshacer.addEventListener('click', () => {
    if (!quitada) return;
    const id = quitada;
    quitada = null;
    cambiar(id, true);
    avisar('Añadida a tus favoritas', false);
    visible(id)?.focus();
  });
}
