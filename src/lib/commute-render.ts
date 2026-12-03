/** Pinta «Ida y vuelta» (la lógica está en commute.ts). */
import { tripText, windText, type CommuteDay, type Trip } from './commute.ts';
import { el, windIcon } from './render.ts';
import { dayLabel } from './time.ts';

// Clases completas para que Tailwind las encuentre
const FILL = { dry: 'bg-dry', maybe: 'bg-maybe', rain: 'bg-rain', wet: 'bg-wet' };

function trip(t: Trip): HTMLElement {
  const li = el('li', 'flex gap-3 border-t border-line py-3 first:border-t-0');
  const s = t.status;
  const fill = !s ? 'bg-line' : s.level === 'dry' && s.wetRoad ? FILL.wet : FILL[s.level];
  li.append(el('span', `mt-1 size-4 flex-none rounded ${fill}`));
  const body = el('div', 'min-w-0');
  const head = el('p', 'flex flex-wrap items-baseline gap-x-2');
  head.append(el('b', '', t.kind === 'ida' ? 'Ida' : 'Vuelta'), el('span', 'text-sm text-muted', t.when));
  body.append(head);
  if (!s) {
    body.append(el('p', 'text-muted', 'La previsión aún no llega a esta hora'));
  } else {
    const { label, detail } = tripText(s);
    const line = el('p', '', label);
    if (detail) line.append(el('span', 'ml-2 text-sm text-muted', detail));
    body.append(line);
    const wind = windText(s);
    if (wind) {
      const w = el('p', 'flex items-center gap-1.5 text-sm font-semibold');
      w.append(windIcon('size-4 flex-none text-wind'), wind);
      body.append(w);
    }
  }
  li.append(body);
  return li;
}

export function renderCommute(target: HTMLElement, days: CommuteDay[]): void {
  target.replaceChildren(
    ...days.map((d) => {
      const card = el('article', 'rounded-2xl bg-hero/35 p-4');
      const h = el('h3', 'flex flex-wrap items-baseline gap-x-2');
      h.append(el('span', 'text-xl font-extrabold', d.title), el('span', 'text-sm text-muted', dayLabel(d.day)));
      card.append(h, el('p', 'mt-1 text-lg font-bold', d.headline));
      const ul = el('ul', 'mt-2');
      ul.append(...d.trips.map(trip));
      card.append(ul);
      return card;
    }),
  );
}
