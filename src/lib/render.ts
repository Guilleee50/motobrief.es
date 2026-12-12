import type { Forecast } from './forecast.ts';
import { zoneById } from './zones.ts';
import { assess, coldSpells, degrees, segments, windSpells, type HourStatus, type Segment } from './rules.ts';
import { dayLabel, hourOf } from './time.ts';
import { coldText, endHour, gustText, range, verdict, type Verdict } from './verdict.ts';
import { selectView, TOMORROW_NOTE } from './view.ts';
import { hourCharts } from './charts.ts';

// Clases completas (no generadas) para que Tailwind las encuentre al compilar
const FILL = { dry: 'bg-dry', maybe: 'bg-maybe', rain: 'bg-rain', wet: 'bg-wet' };

const mm = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Icono de viento (tres líneas curvas), del color del texto que lo rodea */
export function windIcon(className: string): SVGSVGElement {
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

/** Icono de frío (copo de nieve), del color del texto que lo rodea */
export function coldIcon(className: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

const fill = (s: { level: keyof typeof FILL; wetRoad: boolean }) => FILL[s.wetRoad ? 'wet' : s.level];

/** Nombre de un tramo o de una hora */
function label(s: Pick<HourStatus, 'level' | 'wetRoad'>): string {
  if (s.level === 'rain') return 'Lluvia';
  if (s.level === 'maybe') return s.wetRoad ? 'Suelo mojado, puede llover' : 'Puede llover';
  return s.wetRoad ? 'Suelo mojado' : 'Seco';
}

/** Fila de la tarjeta de respuesta: icono en su cuadrado, frase y consejo (rachas, frío) */
function noteRow(icon: SVGSVGElement, title: string, advice?: string): HTMLElement {
  const row = el('div', 'grid min-h-14 grid-cols-[28px_minmax(0,1fr)] items-center gap-x-3 border-t border-raya py-2');
  const box = el('span', 'flex size-7 items-center justify-center rounded-[9px] bg-pastilla');
  box.append(icon);
  const text = el('div', 'flex flex-col gap-px');
  text.append(el('p', 'text-base font-bold', title));
  if (advice) text.append(el('p', 'text-sm leading-[1.35] text-gris', advice));
  row.append(box, text);
  return row;
}

function heroParts(v: Verdict): HTMLElement[] {
  const headline = el('h2', 'titular', v.headline);
  headline.id = 'respuesta';
  const parts: HTMLElement[] = [headline, el('p', 'mb-1.5 text-base leading-[1.35] text-gris', v.detail)];
  if (v.wind) parts.push(noteRow(windIcon('size-4 text-wind'), v.wind, v.windAdvice));
  if (v.cold) parts.push(noteRow(coldIcon('size-4'), v.cold, v.coldAdvice));
  return parts;
}

/** Barra del día: un trozo por tramo, con su anchura en horas, y las horas debajo */
function bar(segs: Segment[], hours: HourStatus[]): HTMLElement {
  const wrap = el('div', 'mt-2.5 lg:mt-1');
  wrap.setAttribute('aria-hidden', 'true'); // la lista de debajo dice lo mismo
  const track = el('div', 'flex h-7 gap-0.5 lg:h-10 lg:gap-[3px]');
  for (const s of segs) {
    const piece = el('div', `basis-0 rounded lg:rounded-lg ${fill(s)}`);
    piece.style.flexGrow = String(endHour(s.to) - hourOf(s.from));
    track.append(piece);
  }

  const first = hourOf(hours[0].time);
  const ticks = el('div', 'relative mt-2 h-4 text-[13px] leading-4 text-gris tabular-nums');
  for (const hour of [first, 12, 18, 24]) {
    if (hour !== first && hour !== 24 && (hour < first + 3 || hour > 21)) continue;
    const shift = hour === first ? '' : hour === 24 ? '-translate-x-full' : '-translate-x-1/2';
    const tick = el('span', `absolute whitespace-nowrap ${shift}`, `${hour} h`);
    tick.style.left = `${(100 * (hour - first)) / (24 - first)}%`;
    ticks.append(tick);
  }
  wrap.append(track, ticks);
  return wrap;
}

function row(mark: Element, when: string, text: string, extra = ''): HTMLElement {
  const li = el('li', 'flex flex-wrap items-center gap-x-2.5 gap-y-0.5');
  li.append(
    mark,
    el('span', 'w-[84px] flex-none font-bold tabular-nums', when),
    el('span', 'min-w-[5em] flex-1', text),
    el('span', 'flex-none text-gris tabular-nums', extra),
  );
  return li;
}

/** Los tramos con algo que decir; si todo el día es seco, una sola línea */
function list(segs: Segment[], hours: HourStatus[]): HTMLElement {
  const ul = el('ul', 'mt-2.5 space-y-2 lg:mt-1.5');
  const mark = (s: Segment) => el('span', `size-3.5 flex-none rounded ${fill(s)}`);
  const hoursText = (s: { from: string; to: string }) => range(s).replace('de ', '');
  for (const s of segs) {
    const dry = s.level === 'dry' && !s.wetRoad;
    if (dry && segs.length > 1) continue;
    const extra = s.level === 'rain' && s.rainMm > 0 ? `${mm.format(s.rainMm)} mm` : dry || s.level === 'dry' ? '' : `${s.maxProb} %`;
    ul.append(row(mark(s), hoursText(s), dry ? 'Sin lluvia prevista' : label(s), extra));
  }
  for (const w of windSpells(hours)) {
    ul.append(row(windIcon('size-3.5 flex-none text-wind'), hoursText(w), gustText(w)));
  }
  for (const c of coldSpells(hours)) {
    ul.append(row(coldIcon('size-3.5 flex-none'), hoursText(c), `${coldText(c)}: puede haber hielo`));
  }
  return ul;
}

/** Tabla plegada con todas las horas: lluvia, probabilidad y racha */
function hourTable(day: string, hours: HourStatus[], open: boolean): HTMLElement {
  const details = el('details', 'mt-2 text-sm lg:col-start-2 lg:mt-0');
  details.dataset.day = day;
  details.open = open;
  details.append(el('summary', 'cursor-pointer py-2.5 text-gris hover:text-tinta', 'Ver hora a hora'));

  const table = el('table', 'w-full text-left tabular-nums');
  const head = el('tr', 'text-gris');
  for (const [i, text] of ['Hora', 'Estado', 'mm', 'Prob.', 'Racha', 'Temp.'].entries()) {
    const th = el('th', `py-1.5 font-medium ${i > 1 ? 'pl-2 text-right' : ''}`, text);
    th.scope = 'col';
    head.append(th);
  }
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  for (const s of hours) {
    const tr = el('tr', 'border-t border-raya');
    const hour = el('th', 'py-1.5 pr-2 font-bold whitespace-nowrap', `${hourOf(s.time)} h`);
    hour.scope = 'row';
    tr.append(hour, el('td', 'py-1.5', label(s)));
    const gust = s.gustKmh === null ? '–' : String(Math.round(s.gustKmh));
    tr.append(el('td', 'pl-2 text-right', s.rainMm > 0 ? mm.format(s.rainMm) : '–'));
    tr.append(el('td', 'pl-2 text-right whitespace-nowrap', s.rainProb === null ? '–' : `${s.rainProb} %`));
    tr.append(el('td', `pl-2 text-right ${s.wind === 'calm' ? '' : 'font-bold text-wind'}`, gust));
    tr.append(el('td', `pl-2 text-right whitespace-nowrap ${s.cold ? 'font-bold' : ''}`, s.tempC === null ? '–' : degrees(s.tempC)));
    body.append(tr);
  }
  table.append(thead, body);
  const charts = hourCharts(hours);
  if (charts) details.append(charts);
  // Con zoom (o pantallas muy estrechas) las 6 columnas no caben: la tabla se desplaza sola, no la página
  const scroll = el('div', 'overflow-x-auto');
  scroll.append(table);
  details.append(scroll, el('p', 'mt-2 text-xs text-gris', 'Racha máxima en km/h. Temperatura: la más baja de la hora.'));
  return details;
}

function daySection(title: string, day: string, hours: HourStatus[], open: boolean, note?: string): HTMLElement {
  // En PC, una fila: nombre y fecha | barra | leyenda (y la tabla plegada bajo la barra)
  const section = el('section', 'rounded-tarjeta bg-tarjeta p-4 lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)_17.5rem] lg:items-start lg:gap-x-8 lg:p-5');
  const head = el('div');
  // h3: van bajo «Por qué» (h2)
  const h2 = el('h3', 'text-xl font-extrabold [font-stretch:125%] lg:text-[26px] lg:leading-tight', title);
  // El espacio separa «Hoy» de la fecha también para el lector de pantalla (si no, lee «Hoyjueves»)
  h2.append(' ', el('span', 'ml-1 text-sm font-normal text-gris lg:mt-0.5 lg:ml-0 lg:block', dayLabel(day)));
  head.append(h2);
  if (note) head.append(el('p', 'mt-1 text-sm text-gris', note));
  const segs = segments(hours);
  section.append(head, bar(segs, hours), list(segs, hours), hourTable(day, hours, open));
  return section;
}

/**
 * Pinta la respuesta en `hero` y los días en `days`, y pone el estado en el <body> (color de la
 * pantalla). `now` es la hora actual de la zona ("YYYY-MM-DDTHH:00"). Devuelve la respuesta (para compartirla).
 */
export function renderForecast(hero: HTMLElement, days: HTMLElement, forecast: Forecast, now: string): Verdict {
  const view = selectView(assess(forecast.hours, zoneById(forecast.zoneId)?.gusts), now);
  const v = verdict(view);
  // Al repintar (cada hora o al actualizar), las tablas abiertas siguen abiertas
  const open = new Set([...days.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.day));

  const sections = [daySection('Hoy', view.today.day, view.today.hours, open.has(view.today.day))];
  if (view.tomorrow) {
    sections.push(daySection('Mañana', view.tomorrow.day, view.tomorrow.hours, open.has(view.tomorrow.day), TOMORROW_NOTE));
  }

  document.body.dataset.state = v.level;
  hero.replaceChildren(...heroParts(v));
  days.replaceChildren(...sections);
  return v;
}
