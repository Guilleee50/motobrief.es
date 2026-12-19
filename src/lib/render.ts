/**
 * La página Lluvia en el navegador (0.23.0): el consejo y los avisos de debajo de la cabecera, y
 * las tarjetas de Hoy y Mañana con su línea del día, su lista y «Ver hora a hora». Qué va en cada
 * una lo decide src/lib/lluvia.ts; los estilos, src/styles/lluvia.css. `el`, `windIcon` y
 * `coldIcon` los usa también Ida y vuelta (commute-render.ts).
 */
import type { Forecast } from './forecast.ts';
import { zoneById } from './zones.ts';
import { assess } from './rules.ts';
import { verdict, type Verdict } from './verdict.ts';
import { selectView, TOMORROW_NOTE } from './view.ts';
import { LINEA_PUEDE, PISTA_HORAS, tarjetaDia, type Columna, type TarjetaDia, type Trozo } from './lluvia.ts';
import { ICONOS, type NombreIcono } from '../components/interfaz/iconos.ts';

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

const SVG = 'http://www.w3.org/2000/svg';

/** Icono de línea (iconos.ts), del color del texto que lo rodea */
export function icono(nombre: NombreIcono, tam = 24, trazo = 2): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ width: tam, height: tam, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': trazo, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(k, String(v));
  }
  svg.innerHTML = ICONOS[nombre];
  return svg;
}

/** Icono blanco en su círculo de color (clases c-* de interior.css) */
function circulo(nombre: NombreIcono, tono: string): HTMLElement {
  const span = el('span', `int-icono c-${tono}`);
  span.append(icono(nombre));
  return span;
}

/** «hasta las 20 h» sin que la «h» se quede sola en la línea de abajo */
export const sinCorte = (texto: string) => texto.replace(/ h\b/g, '\u00a0h');

/** Recuadro de aviso (rachas, frío) con su consejo, si lo hay */
function recuadro(nombre: NombreIcono, tono: string, titulo: string, consejo?: string): HTMLElement {
  const box = el('div', `int-recuadro r-${tono}`);
  const textos = el('div', 'int-recuadro-textos');
  textos.append(el('p', 'int-recuadro-titulo', sinCorte(titulo)));
  if (consejo) textos.append(el('p', 'int-recuadro-texto', consejo));
  box.append(circulo(nombre, tono), textos);
  return box;
}

/** El consejo y, si hay rachas o frío, su recuadro */
function consejo(v: Verdict, fuertes: boolean): HTMLElement[] {
  const partes: HTMLElement[] = [el('p', 'll-consejo', v.detail)];
  if (v.wind) partes.push(recuadro('rachas', fuertes ? 'fuertes' : 'rachas', v.wind, v.windAdvice));
  if (v.cold) partes.push(recuadro('helada', 'frio', v.cold, v.coldAdvice));
  return partes;
}

const pct = (x: number) => `${Math.round(x * 10000) / 100}%`;

/** Trozos de la línea o de la franja de viento, en su sitio (con 3 px de hueco entre ellos) */
function pista(clase: string, trozos: Trozo[]): HTMLElement {
  const div = el('div', clase);
  for (const t of trozos) {
    const p = el('span', `ll-trozo t-${t.tono}`);
    p.style.left = pct(t.desde);
    p.style.width = `calc(${pct(t.ancho)} - 3px)`;
    div.append(p);
  }
  return div;
}

function lineaDia(t: TarjetaDia): HTMLElement {
  const wrap = el('div', 'll-linea');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', t.resumen);
  const marcas = el('div', 'll-marcas');
  for (const h of t.marcas) {
    const m = el('span', h === t.primera ? 'ini' : h === 24 ? 'fin' : '', `${h} h`);
    m.style.left = pct((h - t.primera) / (24 - t.primera));
    marcas.append(m);
  }
  wrap.append(pista('ll-dia', t.linea), pista('ll-viento', t.viento), marcas);
  return wrap;
}

function lista(t: TarjetaDia): HTMLElement {
  const ul = el('ul', 'll-lista');
  for (const f of t.filas) {
    const li = el('li', 'll-fila');
    const textos = el('div', 'll-fila-textos');
    textos.append(el('p', 'll-fila-titulo', f.titulo), el('p', 'll-fila-horas', f.horas));
    li.append(circulo(f.icono, f.tono), textos);
    if (f.extra) li.append(el('span', 'll-fila-extra', f.extra));
    ul.append(li);
  }
  return ul;
}

/** Una hora del hora a hora: un botón que se pulsa */
function botonHora(c: Columna, elegida: boolean): HTMLButtonElement {
  const b = el('button', 'll-hora');
  b.type = 'button';
  b.dataset.time = c.time;
  b.setAttribute('aria-pressed', String(elegida));
  b.setAttribute('aria-label', c.etiqueta);
  const barra = el('span', 'll-barra');
  const relleno = el('span', `ll-relleno t-${c.tono}`);
  relleno.style.height = `max(4px, ${pct(c.alto)})`;
  barra.append(relleno);
  const racha = el('span', `ll-racha${c.viento ? ` v-${c.viento}` : ''}`);
  racha.append(icono('rachas', 13, 2.2), c.racha);
  b.append(el('span', 'll-hora-h', c.hora), el('span', 'll-hora-p', c.probabilidad), barra, el('span', 'll-hora-t', c.temperatura), racha);
  return b;
}

function detalle(c: Columna): HTMLElement[] {
  const arriba = el('div', 'll-detalle-arriba');
  arriba.append(el('p', 'll-detalle-hora', c.hora), el('p', `ll-detalle-estado e-${c.tono}`, c.estado));
  const datos = el('dl', 'll-detalle-datos');
  for (const [k, v] of [
    ['Lluvia', c.detalle.lluvia],
    ['Probabilidad', c.detalle.probabilidad],
    ['Racha', c.detalle.racha],
    ['Mínima', c.detalle.minima],
  ]) {
    const d = el('div');
    d.append(el('dt', '', `${k}:`), ' ', el('dd', '', v));
    datos.append(d);
  }
  return [arriba, datos];
}

/** «Ver hora a hora»: el botón que lo abre y, debajo, las columnas y el detalle */
function horaAHora(t: TarjetaDia, estado: { abierto: boolean; elegida?: string }): HTMLElement[] {
  const id = `horas-${t.dia}`;
  const boton = el('button', 'int-boton int-boton-claro ll-ver');
  boton.type = 'button';
  boton.dataset.verHoras = t.dia;
  boton.setAttribute('aria-expanded', String(estado.abierto));
  boton.setAttribute('aria-controls', id);
  const etiqueta = el('span', '', estado.abierto ? 'Ocultar hora a hora' : 'Ver hora a hora');
  boton.append(etiqueta, icono('abajo', 16, 2.4));

  const caja = el('div', 'll-horas');
  caja.id = id;
  caja.hidden = !estado.abierto;
  const elegida = t.columnas.find((c) => c.time === estado.elegida) ?? t.columnas[0];
  const fila = el('div', 'll-columnas');
  fila.style.setProperty('--linea', String(LINEA_PUEDE));
  const botones = t.columnas.map((c) => botonHora(c, c === elegida));
  fila.append(...botones);
  const info = el('div', 'll-detalle');
  info.setAttribute('aria-live', 'polite');
  info.append(...detalle(elegida));
  caja.append(el('p', 'll-pista', PISTA_HORAS), fila, info);

  for (const b of botones) {
    b.addEventListener('click', () => {
      for (const o of botones) o.setAttribute('aria-pressed', String(o === b));
      const c = t.columnas.find((x) => x.time === b.dataset.time)!;
      info.replaceChildren(...detalle(c));
    });
  }
  boton.addEventListener('click', () => {
    const abrir = boton.getAttribute('aria-expanded') !== 'true';
    boton.setAttribute('aria-expanded', String(abrir));
    etiqueta.textContent = abrir ? 'Ocultar hora a hora' : 'Ver hora a hora';
    caja.hidden = !abrir;
    // La hora elegida, a la vista (mañana tiene 18 columnas)
    if (abrir) fila.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  return [boton, caja];
}

function tarjeta(titulo: string, t: TarjetaDia, estado: { abierto: boolean; elegida?: string }, nota?: string): HTMLElement {
  const section = el('section', 'll-tarjeta');
  section.dataset.day = t.dia;
  const h2 = el('h2', 'll-tarjeta-titulo', titulo);
  h2.id = `dia-${t.dia}`;
  section.setAttribute('aria-labelledby', h2.id);
  const cabeza = el('div');
  cabeza.append(h2, el('p', 'll-tarjeta-fecha', t.fecha));
  if (nota) cabeza.append(el('p', 'll-nota', nota));
  section.append(cabeza, lineaDia(t), lista(t), ...horaAHora(t, estado));
  return section;
}

/**
 * Pinta el titular en `titular`, el consejo en `arriba` y los días en `dias`. `now`: la hora
 * actual de la zona ("YYYY-MM-DDTHH:00"). Lo abierto y la hora elegida siguen igual al repintar
 * (cada hora o al actualizar). Devuelve la respuesta (para compartirla).
 */
export function renderForecast(
  titular: HTMLElement,
  arriba: HTMLElement,
  dias: HTMLElement,
  forecast: Forecast,
  now: string,
): Verdict {
  const view = selectView(assess(forecast.hours, zoneById(forecast.zoneId)?.gusts), now);
  const v = verdict(view);
  const antes = new Map(
    [...dias.querySelectorAll<HTMLElement>('[data-day]')].map((s) => [
      s.dataset.day,
      {
        abierto: s.querySelector('[data-ver-horas]')?.getAttribute('aria-expanded') === 'true',
        elegida: s.querySelector<HTMLElement>('.ll-hora[aria-pressed="true"]')?.dataset.time,
      },
    ]),
  );
  const estado = (d: string) => antes.get(d) ?? { abierto: false };

  const tarjetas = [tarjeta('Hoy', tarjetaDia(view.today.day, view.today.hours), estado(view.today.day))];
  if (view.tomorrow) {
    tarjetas.push(tarjeta('Mañana', tarjetaDia(view.tomorrow.day, view.tomorrow.hours), estado(view.tomorrow.day), TOMORROW_NOTE));
  }
  const fuertes = !!v.wind?.startsWith('Rachas fuertes');
  titular.textContent = sinCorte(v.headline);
  arriba.replaceChildren(...consejo(v, fuertes));
  dias.replaceChildren(...tarjetas);
  return v;
}
