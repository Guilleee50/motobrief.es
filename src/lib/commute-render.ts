/**
 * Pinta «Tus trayectos» y «Una franja» de Ida y vuelta (0.25.0) con las tarjetas de Lluvia:
 * título y fecha, la frase del día y la lista con iconos (src/lib/ida-vuelta.ts). La lógica está en
 * commute.ts; los estilos, en lluvia.css (ll-*) e ida-vuelta.css (iv-*).
 */
import type { CommuteDay, SpanDay } from './commute.ts';
import { filasFranja, filasTrayectos } from './ida-vuelta.ts';
import type { FilaDia } from './lluvia.ts';
import { el, listaFilas } from './render.ts';
import { dayLabel } from './time.ts';
import { TOMORROW_NOTE } from './view.ts';

/** Tarjeta de un día: título, fecha, frase, notas y la lista */
function tarjeta(title: string, day: string, headline: string, filas: FilaDia[], nota?: string): HTMLElement {
  const section = el('section', 'll-tarjeta');
  const h2 = el('h2', 'll-tarjeta-titulo', title);
  h2.id = `iv-dia-${day}`;
  section.setAttribute('aria-labelledby', h2.id);
  const cabeza = el('div');
  cabeza.append(h2, el('p', 'll-tarjeta-fecha', dayLabel(day)));
  if (nota) cabeza.append(el('p', 'iv-cuando', nota));
  if (title === 'Mañana') cabeza.append(el('p', 'll-nota', TOMORROW_NOTE));
  section.append(cabeza, el('p', 'iv-frase', headline), listaFilas(filas));
  return section;
}

export function renderCommute(target: HTMLElement, days: CommuteDay[]): void {
  target.replaceChildren(...days.map((d) => tarjeta(d.title, d.day, d.headline, filasTrayectos(d))));
}

export function renderSpan(target: HTMLElement, days: SpanDay[]): void {
  target.replaceChildren(
    ...days.map((d) => {
      const nota = d.incomplete ? `${d.when} · la previsión aún no llega al final` : d.when;
      return tarjeta(d.title, d.day, d.headline, filasFranja(d), nota);
    }),
  );
}
