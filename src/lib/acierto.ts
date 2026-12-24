import ciudades from '../data/acierto-ciudades.json' with { type: 'json' };
import barcelona from '../data/acierto-dias.json' with { type: 'json' };
import { DEFAULT_ZONE } from './zones.ts';

/**
 * Cuánto ha acertado diademoto en cada ciudad en un año, por días: tools/comparar-espana.py (AEMET y, en los
 * alrededores de Barcelona, Meteocat). Barcelona tiene su propia medición, por horas y más estricta
 * (tools/umbrales-probabilidad.py). Se enseña también donde sale mal.
 */
export interface Medida {
  fuente: string;
  /** Días con lluvia y, de ellos, con aviso («Lluvia» o «Puede llover») */
  lluvia: number;
  avisados: number;
  /** Días en que dijo «Lluvia» y no cayó nada */
  enSeco: number | null;
}

/** Con menos días de lluvia que estos, uno arriba o abajo cambia demasiado la cifra */
export const POCOS_DIAS = 20;

const MEDIDAS = new Map<string, Medida>(Object.entries(ciudades.ciudades));
MEDIDAS.set(DEFAULT_ZONE.id, {
  fuente: 'Meteocat',
  lluvia: barcelona.dias.length,
  avisados: barcelona.dias.filter((d) => d.aviso).length,
  enSeco: null,
});

export const medidaDe = (id: string | null | undefined): Medida | undefined => MEDIDAS.get(id ?? '');

const veces = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** Lo que se dice en la página de cada ciudad */
export function fraseAcierto(id: string): string {
  const m = medidaDe(id);
  if (!m) return 'Aquí aún no hemos medido cuánto acierta: no hay cerca una estación meteorológica con datos de todo el año.';
  if (m.lluvia < POCOS_DIAS) return `En un año llovió solo ${veces(m.lluvia)}, pocos para saber cuánto acierta. Avisó en ${m.avisados}.`;
  const base = `En un año avisó en ${m.avisados} de los ${veces(m.lluvia)} con lluvia.`;
  return m.enSeco === null ? base : `${base} Y ${m.enSeco === 0 ? 'nunca dijo «Lluvia» sin que lloviera' : `dijo «Lluvia» en ${veces(m.enSeco)} que no llovió`}.`;
}
