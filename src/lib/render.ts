import type { Forecast } from './forecast';
import { assess, spells, type HourStatus, type RainLevel, type Spell } from './rules';
import { dayLabel, dayOf, hourOf } from './time';

/** Primera hora que se muestra para mañana (antes casi nadie sale) */
const FIRST_HOUR = 6;

const LEVEL_TEXT: Record<RainLevel, string> = {
  dry: 'Seco',
  maybe: 'Puede llover',
  rain: 'Lluvia',
};

// Clases completas (no generadas) para que Tailwind las encuentre al compilar
const CARD_CLASS: Record<RainLevel, string> = {
  dry: 'bg-dry-soft border-dry',
  maybe: 'bg-maybe-soft border-maybe',
  rain: 'bg-rain-soft border-rain',
};
const CELL_CLASS: Record<RainLevel, string> = {
  dry: 'bg-dry-soft',
  maybe: 'bg-maybe-soft',
  rain: 'bg-rain-soft',
};
const TEXT_CLASS: Record<RainLevel, string> = {
  dry: 'text-dry',
  maybe: 'text-maybe',
  rain: 'text-rain',
};

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "18:00" del día siguiente se muestra como 24 para que "de 22 a 24 h" se entienda */
function spellEnd(spell: Spell): number {
  const end = hourOf(spell.to);
  return end === 0 ? 24 : end;
}

function spellText(spell: Spell): string {
  return `${LEVEL_TEXT[spell.level]} de ${hourOf(spell.from)} a ${spellEnd(spell)} h`;
}

function nowCard(current: HourStatus, upcoming: Spell | undefined): HTMLElement {
  const card = el('section', `rounded-2xl border-2 p-5 ${CARD_CLASS[current.level]}`);
  card.setAttribute('aria-labelledby', 'now-title');

  card.append(el('p', 'text-sm text-muted', `Ahora · ${hourOf(current.time)} h`));

  const title =
    current.level === 'dry' && current.wetRoad ? 'Seco, pero el suelo está mojado' : LEVEL_TEXT[current.level];
  const h2 = el('h2', `mt-1 text-3xl font-bold ${TEXT_CLASS[current.level]}`, title);
  h2.id = 'now-title';
  card.append(h2);

  let detail: string;
  if (current.level === 'rain') {
    detail = 'Si sales, traje de agua, más distancia de frenado y cuidado con la pintura del suelo.';
  } else if (current.level === 'maybe') {
    detail = `Probabilidad del ${current.rainProb ?? 0} %. Lleva el traje de agua por si acaso.`;
  } else if (current.wetRoad) {
    detail = 'Ha llovido en las últimas horas: las líneas blancas, los pasos de cebra y las tapas metálicas resbalan.';
  } else {
    detail = 'No se espera lluvia esta hora.';
  }
  card.append(el('p', 'mt-2 text-fg', detail));

  if (current.level === 'dry' && upcoming) {
    const when = dayOf(upcoming.from) === dayOf(current.time) ? 'hoy' : 'mañana';
    card.append(
      el('p', 'mt-3 text-sm font-medium text-fg', `Próximo aviso: ${LEVEL_TEXT[upcoming.level].toLowerCase()} ${when} a las ${hourOf(upcoming.from)} h`),
    );
  }
  return card;
}

function hourCell(s: HourStatus): HTMLElement {
  const wet = s.wetRoad ? 'border-dashed border-rain' : 'border-transparent';
  const li = el('li', `rounded-lg border-2 px-1 py-1.5 text-center ${CELL_CLASS[s.level]} ${wet}`);

  const prob = s.rainProb === null ? '' : `, ${s.rainProb} %`;
  const label = `${hourOf(s.time)} h: ${LEVEL_TEXT[s.level].toLowerCase()}${s.wetRoad ? ', suelo mojado' : ''}, ${mm.format(s.rainMm)} mm${prob}`;
  li.setAttribute('aria-label', label);
  li.title = label;

  li.append(el('span', 'block text-xs text-muted', String(hourOf(s.time))));
  li.append(el('span', `block text-sm font-semibold ${TEXT_CLASS[s.level]}`, s.rainMm > 0 ? mm.format(s.rainMm) : '–'));
  li.append(el('span', 'block text-[11px] text-muted', s.rainProb === null ? '' : `${s.rainProb}%`));
  return li;
}

function daySection(title: string, day: string, statuses: HourStatus[]): HTMLElement {
  const section = el('section');
  const h2 = el('h2', 'text-lg font-semibold', title);
  h2.append(el('span', 'ml-2 text-sm font-normal text-muted', dayLabel(day)));
  section.append(h2);

  const daySpells = spells(statuses);
  const summary = el('ul', 'mt-2 space-y-1 text-sm');
  if (daySpells.length === 0) {
    summary.append(el('li', 'text-dry font-medium', 'Sin lluvia prevista'));
  }
  for (const spell of daySpells) {
    summary.append(el('li', `font-medium ${TEXT_CLASS[spell.level]}`, spellText(spell)));
  }
  section.append(summary);

  const grid = el('ol', 'mt-3 grid grid-cols-6 gap-1.5 sm:grid-cols-9');
  grid.setAttribute('aria-label', `Previsión por horas, ${title.toLowerCase()}`);
  statuses.forEach((s) => grid.append(hourCell(s)));
  section.append(grid);
  return section;
}

function legend(): HTMLElement {
  const items: [string, string][] = [
    ['bg-dry-soft border-transparent', 'Seco'],
    ['bg-maybe-soft border-transparent', 'Puede llover (30-60 %)'],
    ['bg-rain-soft border-transparent', 'Lluvia'],
    ['bg-dry-soft border-dashed border-rain', 'Suelo mojado'],
  ];
  const ul = el('ul', 'flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted');
  for (const [cls, text] of items) {
    const li = el('li', 'flex items-center gap-1.5');
    li.append(el('span', `inline-block size-3.5 rounded border-2 ${cls}`));
    li.append(text);
    ul.append(li);
  }
  const p = el('p', 'mt-2 text-xs text-muted', 'Cada casilla: hora, lluvia en mm y probabilidad.');
  const wrap = el('div');
  wrap.append(ul, p);
  return wrap;
}

/** Pinta la previsión dentro de `root`. `now` es la hora actual de la zona ("YYYY-MM-DDTHH:00"). */
export function renderForecast(root: HTMLElement, forecast: Forecast, now: string): void {
  const statuses = assess(forecast.hours);
  const currentIndex = statuses.findIndex((s) => s.time === now);
  if (currentIndex === -1) throw new Error('La previsión no incluye la hora actual');

  const current = statuses[currentIndex];
  const ahead = statuses.slice(currentIndex);
  const today = dayOf(now);
  const todayHours = ahead.filter((s) => dayOf(s.time) === today);
  const tomorrowHours = ahead.filter((s) => dayOf(s.time) !== today && hourOf(s.time) >= FIRST_HOUR);
  const tomorrow = tomorrowHours[0] ? dayOf(tomorrowHours[0].time) : undefined;
  const upcoming = spells(ahead.slice(1))[0];

  const parts: HTMLElement[] = [nowCard(current, upcoming), daySection('Hoy', today, todayHours)];
  if (tomorrow) parts.push(daySection('Mañana', tomorrow, tomorrowHours));
  parts.push(legend());

  root.replaceChildren(...parts);
}
