/** Pinta «Ida y vuelta» y «Franja» (la lógica está en commute.ts). */
import { coldTripText, partRange, spanColdText, spanWindText, tripText, windText, type CommuteDay, type SpanDay, type Trip } from './commute.ts';
import type { Segment } from './rules.ts';
import { coldIcon, el, windIcon } from './render.ts';
import { dayLabel } from './time.ts';
import { TOMORROW_NOTE } from './view.ts';

// Clases completas para que Tailwind las encuentre
const FILL = { dry: 'bg-dry', maybe: 'bg-maybe', rain: 'bg-rain', wet: 'bg-wet' };

function trip(t: Trip): HTMLElement {
  const li = el('li', 'flex gap-3 border-t border-raya py-3 first:border-t-0');
  const s = t.status;
  const fill = !s ? 'bg-apagado' : s.level === 'dry' && s.wetRoad ? FILL.wet : FILL[s.level];
  li.append(el('span', `mt-1 size-4 flex-none rounded ${fill}`));
  const body = el('div', 'min-w-0');
  const head = el('p', 'flex flex-wrap items-baseline gap-x-2');
  head.append(el('b', '', t.kind === 'ida' ? 'Ida' : 'Vuelta'), el('span', 'text-sm text-gris', t.when));
  body.append(head);
  if (!s) {
    body.append(el('p', 'text-gris', 'La previsión aún no llega a esta hora'));
  } else {
    const { label, detail } = tripText(s);
    const line = el('p', '', label);
    if (detail) line.append(el('span', 'ml-2 text-sm text-gris', detail));
    body.append(line);
    const wind = windText(s);
    if (wind) {
      const w = el('p', 'flex items-center gap-1.5 text-sm font-semibold');
      w.append(windIcon('size-4 flex-none text-wind'), wind);
      body.append(w);
    }
    const cold = coldTripText(s);
    if (cold) {
      const c = el('p', 'flex items-center gap-1.5 text-sm font-semibold');
      c.append(coldIcon('size-4 flex-none'), cold);
      body.append(c);
    }
  }
  li.append(body);
  return li;
}

/** Tarjeta de un día: título, fecha, frase y la lista */
function dayCard(title: string, day: string, headline: string, items: HTMLElement[], note?: string): HTMLElement {
  const card = el('article', 'rounded-tarjeta bg-tarjeta p-4 lg:p-5');
  const h = el('h3', 'flex flex-wrap items-baseline gap-x-2');
  // El espacio separa el título de la fecha para el lector de pantalla (en flex no se ve)
  h.append(el('span', 'text-xl font-extrabold [font-stretch:125%]', title), ' ', el('span', 'text-sm text-gris', dayLabel(day)));
  card.append(h, el('p', 'mt-1 text-lg font-bold', headline));
  if (title === 'Mañana') card.append(el('p', 'text-sm text-gris', TOMORROW_NOTE));
  if (note) card.append(el('p', 'text-sm text-gris', note));
  const ul = el('ul', 'mt-2');
  ul.append(...items);
  card.append(ul);
  return card;
}

export function renderCommute(target: HTMLElement, days: CommuteDay[]): void {
  target.replaceChildren(...days.map((d) => dayCard(d.title, d.day, d.headline, d.trips.map(trip))));
}

function part(p: Segment): HTMLElement {
  const li = el('li', 'flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-t border-raya py-2.5 first:border-t-0');
  const fill = p.level === 'dry' && p.wetRoad ? FILL.wet : FILL[p.level];
  li.append(el('span', `size-4 flex-none translate-y-0.5 self-start rounded ${fill}`));
  li.append(el('b', 'w-24 flex-none', partRange(p)));
  const { label, detail } = tripText(p);
  const text = el('span', 'min-w-[5em] flex-1', label);
  if (detail) text.append(el('span', 'ml-2 text-sm text-gris', detail));
  li.append(text);
  return li;
}

export function renderSpan(target: HTMLElement, days: SpanDay[]): void {
  target.replaceChildren(
    ...days.map((d) => {
      const items = d.parts.map(part);
      for (const w of d.winds) {
        const li = el('li', 'flex items-center gap-3 border-t border-raya py-2.5 text-sm font-semibold');
        li.append(windIcon('size-4 flex-none text-wind'), spanWindText(w));
        items.push(li);
      }
      for (const c of d.colds) {
        const li = el('li', 'flex items-center gap-3 border-t border-raya py-2.5 text-sm font-semibold');
        li.append(coldIcon('size-4 flex-none'), spanColdText(c));
        items.push(li);
      }
      const note = d.incomplete ? `${d.when} · la previsión aún no llega al final` : d.when;
      return dayCard(d.title, d.day, d.headline, items, note);
    }),
  );
}
