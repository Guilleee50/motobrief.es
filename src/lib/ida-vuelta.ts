/**
 * Ida y vuelta (diseño de las páginas interiores, 0.25.0): las filas de cada tarjeta de día, con
 * los mismos iconos y colores que Lluvia (FilaDia de lluvia.ts). Sin DOM: lo pinta
 * src/lib/commute-render.ts. Los textos y la lógica son los de commute.ts.
 */
import { coldTripText, partRange, tripText, windText, type CommuteDay, type SpanDay, type TripStatus } from './commute.ts';
import { coldText, gustText } from './verdict.ts';
import { tono, type FilaDia } from './lluvia.ts';
import type { Segment } from './rules.ts';

/** Icono de cada tono de lluvia */
function iconoDe(t: FilaDia['tono']): FilaDia['icono'] {
  if (t === 'lluvia') return 'gota';
  if (t === 'puede') return 'puede-llover';
  if (t === 'mojado') return 'suelo-mojado';
  return 'sol';
}

/** Una fila de lluvia: título el estado («Llueve en Sabadell»), debajo cuándo y a la derecha el dato */
function filaLluvia(s: Pick<TripStatus, 'level' | 'wetRoad' | 'rainMm' | 'maxProb' | 'where'>, horas: string): FilaDia {
  const t = tono(s);
  const { label, detail } = tripText(s);
  return { tono: t, icono: iconoDe(t), titulo: label, horas, extra: detail || undefined };
}

/** Tus trayectos: por cada uno, la lluvia y, si los hay, sus avisos de rachas y frío */
export function filasTrayectos(d: CommuteDay): FilaDia[] {
  const filas: FilaDia[] = [];
  for (const t of d.trips) {
    const nombre = t.kind === 'ida' ? 'Ida' : 'Vuelta';
    const horas = `${nombre}, ${t.when}`;
    const s = t.status;
    if (!s) {
      filas.push({ tono: 'seco', icono: 'reloj', titulo: 'La previsión aún no llega a esta hora', horas, apagada: true });
      continue;
    }
    filas.push(filaLluvia(s, horas));
    const viento = windText(s);
    if (viento) filas.push({ tono: s.wind === 'strong' ? 'fuertes' : 'rachas', icono: 'rachas', titulo: viento, horas: nombre });
    const frio = coldTripText(s);
    if (frio) filas.push({ tono: 'frio', icono: 'helada', titulo: frio, horas: nombre });
  }
  return filas;
}

/** Una franja: cada tramo, y después las rachas y el frío */
export function filasFranja(d: SpanDay): FilaDia[] {
  return [
    ...d.parts.map((p: Segment) => filaLluvia(p, partRange(p))),
    // Los mismos textos que Lluvia: «Rachas de hasta 52 km/h» y, debajo, «13 a 14 h»
    ...d.winds.map((w): FilaDia => ({ tono: w.level === 'strong' ? 'fuertes' : 'rachas', icono: 'rachas', titulo: gustText(w), horas: partRange(w) })),
    ...d.colds.map((c): FilaDia => ({ tono: 'frio', icono: 'helada', titulo: `${coldText(c)}: puede haber hielo`, horas: partRange(c) })),
  ];
}
