/**
 * Gráficos de «Ver hora a hora» (desde la 0.16.0), encima de la tabla: probabilidad de lluvia
 * (barras) y temperatura (línea). Dos gráficos con las mismas horas, nunca uno con dos ejes.
 * La tabla de debajo dice lo mismo (y es la que leen los lectores de pantalla): aquí todo es
 * aria-hidden. Al tocar o pasar el ratón, una línea encima dice los datos de esa hora.
 */
import { THRESHOLDS, degrees, type HourStatus } from './rules.ts';
import { hourOf } from './time.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** Escala de la temperatura: de la más baja a la más alta del día, con 3 °C dentro si hace casi frío */
export function tempScale(temps: number[]): { lo: number; hi: number } {
  let lo = Math.floor(Math.min(...temps));
  let hi = Math.ceil(Math.max(...temps));
  if (lo <= THRESHOLDS.coldC + 2) lo = Math.min(lo, THRESHOLDS.coldC - 1);
  if (hi - lo < 4) hi = lo + 4; // que un día plano no parezca una montaña rusa
  return { lo, hi };
}

/** "8 h · 40 % · 3 °C" */
export function readout(s: Pick<HourStatus, 'time' | 'rainProb' | 'tempC'>): string {
  return [
    `${hourOf(s.time)} h`,
    s.rainProb === null ? 'sin probabilidad' : `${s.rainProb} % de lluvia`,
    s.tempC === null ? '' : degrees(s.tempC),
  ]
    .filter(Boolean)
    .join(' · ');
}

const DEFAULT_READOUT = 'Toca el gráfico para ver cada hora';

/** Fila de un gráfico: título, el área de dibujo y una columna estrecha a la derecha para etiquetas */
function row(title: string, plot: HTMLElement, labels: HTMLElement): HTMLElement {
  const wrap = el('div', 'mt-3');
  wrap.append(el('p', 'text-xs font-semibold text-muted', title));
  const grid = el('div', 'mt-1 grid grid-cols-[minmax(0,1fr)_2.75rem] gap-x-2');
  grid.append(plot, labels);
  wrap.append(grid);
  return wrap;
}

/** Etiqueta del eje, a la altura `y` (0 abajo, 1 arriba) */
function axisLabel(text: string, y: number): HTMLElement {
  const label = el('span', 'absolute left-0 -translate-y-1/2 text-[11px] leading-none text-muted tabular-nums', text);
  label.style.top = pct(1 - y);
  return label;
}

/** Línea fina horizontal a la altura `y` */
function gridLine(y: number, className = 'bg-line'): HTMLElement {
  const line = el('div', `absolute inset-x-0 h-px ${className}`);
  line.style.top = pct(1 - y);
  return line;
}

export function hourCharts(hours: HourStatus[]): HTMLElement | null {
  if (hours.length < 3) return null; // con una o dos horas, la tabla basta
  const n = hours.length;
  const root = el('div', 'mb-4 select-none');
  root.setAttribute('aria-hidden', 'true');
  const info = el('p', 'min-h-5 text-sm font-semibold tabular-nums', DEFAULT_READOUT);
  root.append(info);

  const highlights: HTMLElement[] = [];
  const column = () => {
    const h = el('div', 'pointer-events-none absolute inset-y-0 hidden rounded bg-fg/10');
    h.style.width = pct(1 / n);
    highlights.push(h);
    return h;
  };

  // Probabilidad: barras de 0 a 100 %, con las líneas de «puede llover» y «lluvia»
  const probPlot = el('div', 'relative h-16');
  const probLabels = el('div', 'relative h-16');
  for (const y of [THRESHOLDS.maybeProb / 100, THRESHOLDS.rainProb / 100]) {
    probPlot.append(gridLine(y));
    probLabels.append(axisLabel(`${Math.round(y * 100)} %`, y));
  }
  probPlot.append(gridLine(0, 'bg-muted/50'), column());
  const bars = el('div', 'absolute inset-0 flex items-end gap-0.5');
  for (const s of hours) {
    const slot = el('div', 'flex h-full flex-1 items-end justify-center');
    if (s.rainProb) {
      const bar = el('div', 'w-full max-w-6 rounded-t bg-rain');
      bar.style.height = `max(2px, ${s.rainProb}%)`;
      slot.append(bar);
    }
    bars.append(slot);
  }
  probPlot.append(bars);
  root.append(row('Probabilidad de lluvia', probPlot, probLabels));

  // Temperatura: línea, con la de frío (3 °C) si entra en la escala
  const temps = hours.map((s) => s.tempC).filter((t): t is number => t !== null);
  let dot: HTMLElement | null = null;
  let yOf = (_t: number) => 0;
  if (temps.length >= 2) {
    const { lo, hi } = tempScale(temps);
    yOf = (t: number) => 0.1 + (0.8 * (t - lo)) / (hi - lo);
    const tempPlot = el('div', 'relative h-16');
    const tempLabels = el('div', 'relative h-16');
    tempLabels.append(axisLabel(degrees(hi), yOf(hi)), axisLabel(degrees(lo), yOf(lo)));
    if (lo <= THRESHOLDS.coldC && THRESHOLDS.coldC <= hi) {
      const y = yOf(THRESHOLDS.coldC);
      tempPlot.append(gridLine(y));
      const tag = el('span', 'absolute left-0 -translate-y-full pb-0.5 text-[11px] leading-none text-muted', 'Frío');
      tag.style.top = pct(1 - y);
      tempPlot.append(tag);
    }
    tempPlot.append(column());

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${n} 100`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'absolute inset-0 size-full overflow-visible text-temp');
    // Un trozo de línea por cada tramo seguido de horas con temperatura
    let points: string[] = [];
    const flush = () => {
      if (points.length >= 2) {
        const line = document.createElementNS(ns, 'polyline');
        line.setAttribute('points', points.join(' '));
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', 'currentColor');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('stroke-linejoin', 'round');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(line);
      }
      points = [];
    };
    hours.forEach((s, i) => {
      if (s.tempC === null) return flush();
      points.push(`${i + 0.5},${(1 - yOf(s.tempC)) * 100}`);
    });
    flush();
    tempPlot.append(svg);
    dot = el('div', 'pointer-events-none absolute hidden size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-temp ring-2 ring-sheet');
    tempPlot.append(dot);
    root.append(row('Temperatura', tempPlot, tempLabels));
  }

  // Horas debajo: la primera y cada 3 h
  const axis = el('div', 'mt-1.5 grid grid-cols-[minmax(0,1fr)_2.75rem] gap-x-2');
  const ticks = el('div', 'relative h-4 text-[11px] leading-4 text-muted tabular-nums');
  hours.forEach((s, i) => {
    const h = hourOf(s.time);
    if (i !== 0 && h % 3 !== 0) return;
    if (i !== 0 && i < 2) return; // no pisar la primera
    const tick = el('span', 'absolute -translate-x-1/2 whitespace-nowrap', `${h} h`);
    tick.style.left = pct((i + 0.5) / n);
    ticks.append(tick);
  });
  axis.append(ticks, el('div'));
  root.append(axis);

  // Tocar o pasar por encima: la hora más cercana
  const show = (i: number | null) => {
    for (const h of highlights) {
      h.classList.toggle('hidden', i === null);
      if (i !== null) h.style.left = pct(i / n);
    }
    const s = i === null ? null : hours[i];
    info.textContent = s ? readout(s) : DEFAULT_READOUT;
    if (dot) {
      const visible = !!s && s.tempC !== null;
      dot.classList.toggle('hidden', !visible);
      if (visible) {
        dot.style.left = pct((i! + 0.5) / n);
        dot.style.top = pct(1 - yOf(s!.tempC!));
      }
    }
  };
  const pick = (e: PointerEvent) => {
    const box = probPlot.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * n);
    show(Math.min(n - 1, Math.max(0, i)));
  };
  root.addEventListener('pointermove', pick);
  root.addEventListener('pointerdown', pick);
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') show(null);
  });
  return root;
}
