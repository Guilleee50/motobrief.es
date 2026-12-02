import type { Forecast } from './forecast.ts';
import { assess, spells, THRESHOLDS, windSpells, type HourStatus, type RainLevel, type Spell, type WindLevel, type WindSpell } from './rules.ts';
import { dayLabel, dayOf, hourOf } from './time.ts';
import { selectView } from './view.ts';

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

const WIND_TEXT: Record<Exclude<WindLevel, 'calm'>, string> = {
  gusts: 'Rachas',
  strong: 'Rachas fuertes',
};

const WIND_ADVICE: Record<Exclude<WindLevel, 'calm'>, string> = {
  gusts: 'Cuidado al adelantar camiones y en zonas abiertas: puentes, rondas y frente al mar.',
  strong: 'En una moto ligera, piénsate si salir. Si sales, más despacio, agarre firme y lejos de camiones.',
};

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const kmh = (gust: number | null) => `${Math.round(gust ?? 0)} km/h`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Icono de viento (tres líneas curvas), del color del texto que lo rodea */
function windIcon(className = 'inline-block size-3.5 align-[-2px]'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.2');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
}

/** "18:00" del día siguiente se muestra como 24 para que "de 22 a 24 h" se entienda */
function spellEnd(spell: { to: string }): number {
  const end = hourOf(spell.to);
  return end === 0 ? 24 : end;
}

function spellText(spell: Spell): string {
  return `${LEVEL_TEXT[spell.level]} de ${hourOf(spell.from)} a ${spellEnd(spell)} h`;
}

function windSpellText(spell: WindSpell): string {
  return `${WIND_TEXT[spell.level]} de hasta ${kmh(spell.maxGust)} de ${hourOf(spell.from)} a ${spellEnd(spell)} h`;
}

/** Línea de viento con icono, en el color del viento */
function windLine(className: string, text: string): HTMLElement {
  const p = el('p', `${className} text-wind`);
  p.append(windIcon(), ` ${text}`);
  return p;
}

function nowCard(current: HourStatus, upcoming: Spell | undefined, upcomingWind: WindSpell | undefined): HTMLElement {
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

  if (current.wind !== 'calm') {
    card.append(windLine('mt-3 font-semibold', `${WIND_TEXT[current.wind]} de hasta ${kmh(current.gustKmh)}`));
    card.append(el('p', 'mt-1 text-fg', WIND_ADVICE[current.wind]));
  }

  if (current.level === 'dry' && upcoming) {
    const when = dayOf(upcoming.from) === dayOf(current.time) ? 'hoy' : 'mañana';
    card.append(
      el('p', 'mt-3 text-sm font-medium text-fg', `Próximo aviso: ${LEVEL_TEXT[upcoming.level].toLowerCase()} ${when} a las ${hourOf(upcoming.from)} h`),
    );
  }
  if (current.wind === 'calm' && upcomingWind) {
    const when = dayOf(upcomingWind.from) === dayOf(current.time) ? 'hoy' : 'mañana';
    card.append(
      windLine('mt-2 text-sm font-medium', `${WIND_TEXT[upcomingWind.level]} de hasta ${kmh(upcomingWind.maxGust)} ${when} a las ${hourOf(upcomingWind.from)} h`),
    );
  }
  return card;
}

function hourCell(s: HourStatus): HTMLElement {
  const wet = s.wetRoad ? 'border-dashed border-rain' : 'border-transparent';
  const li = el('li', `rounded-lg border-2 px-1 py-1.5 text-center ${CELL_CLASS[s.level]} ${wet}`);

  const prob = s.rainProb === null ? '' : `, ${s.rainProb} %`;
  const wind = s.wind === 'calm' ? '' : `, ${WIND_TEXT[s.wind].toLowerCase()} de ${kmh(s.gustKmh)}`;
  const label = `${hourOf(s.time)} h: ${LEVEL_TEXT[s.level].toLowerCase()}${s.wetRoad ? ', suelo mojado' : ''}, ${mm.format(s.rainMm)} mm${prob}${wind}`;
  li.setAttribute('aria-label', label);
  li.title = label;

  li.append(el('span', 'block text-xs text-muted', String(hourOf(s.time))));
  li.append(el('span', `block text-sm font-semibold ${TEXT_CLASS[s.level]}`, s.rainMm > 0 ? mm.format(s.rainMm) : '–'));
  li.append(el('span', 'block text-[11px] text-muted', s.rainProb === null ? '' : `${s.rainProb}%`));
  // Racha solo si hay aviso; la línea existe siempre para que todas las casillas midan igual
  const windRow = el('span', `block h-4 text-[11px] ${s.wind === 'strong' ? 'font-bold' : 'font-medium'} text-wind`);
  if (s.wind !== 'calm') windRow.append(windIcon('inline-block size-3 align-[-1px]'), String(Math.round(s.gustKmh ?? 0)));
  li.append(windRow);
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
  for (const spell of windSpells(statuses)) {
    const li = el('li', 'font-medium text-wind');
    li.append(windIcon(), ` ${windSpellText(spell)}`);
    summary.append(li);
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
  const windItem = el('li', 'flex items-center gap-1.5');
  const windMark = el('span', 'text-wind');
  windMark.append(windIcon());
  windItem.append(windMark, `Rachas (desde ${THRESHOLDS.gustKmh} km/h)`);
  ul.append(windItem);
  const p = el('p', 'mt-2 text-xs text-muted', 'Cada casilla: hora, lluvia en mm, probabilidad y, si hay aviso, la racha en km/h.');
  const wrap = el('div');
  wrap.append(ul, p);
  return wrap;
}

/** Pinta la previsión dentro de `root`. `now` es la hora actual de la zona ("YYYY-MM-DDTHH:00"). */
export function renderForecast(root: HTMLElement, forecast: Forecast, now: string): void {
  const view = selectView(assess(forecast.hours), now);

  const parts: HTMLElement[] = [nowCard(view.current, view.upcoming, view.upcomingWind), daySection('Hoy', view.today.day, view.today.hours)];
  if (view.tomorrow) parts.push(daySection('Mañana', view.tomorrow.day, view.tomorrow.hours));
  parts.push(legend());

  root.replaceChildren(...parts);
}
