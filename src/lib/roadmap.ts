/**
 * Lee ROADMAP.md para la página /hoja-de-ruta. Solo entiende lo que usa ese archivo: la línea
 * «Objetivo: ...», secciones «## Hecho | En marcha | Siguiente | Ideas» y debajo
 * «- **Nombre**: descripción» o «- **[Nombre](/ruta)**: descripción», con texto opcional entre
 * el nombre y los dos puntos («(probadores)»). Lo demás (la explicación de arriba) no sale.
 */

export const STATES = ['Hecho', 'En marcha', 'Siguiente', 'Ideas'] as const;
export type State = (typeof STATES)[number];

export interface Tool {
  name: string;
  /** Solo rutas de la propia web */
  href: string | null;
  /** «probadores», si lo pone entre paréntesis */
  note: string | null;
  text: string;
}

export interface Roadmap {
  goal: string;
  sections: { state: State; tools: Tool[] }[];
}

const ITEM = /^- \*\*(?:\[([^\]]+)\]\((\/[^)\s]*)\)|([^*[]+))\*\*(?: \(([^)]+)\))?: (.+)$/;

export function parseRoadmap(markdown: string): Roadmap {
  let goal = '';
  const sections: Roadmap['sections'] = [];
  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('Objetivo: ')) {
      goal = line.slice('Objetivo: '.length);
    } else if (line.startsWith('## ')) {
      const state = line.slice(3) as State;
      if (!STATES.includes(state)) throw new Error(`ROADMAP.md: sección desconocida «${line}» (${STATES.join(', ')})`);
      sections.push({ state, tools: [] });
    } else if (line.startsWith('- ') && sections.length > 0) {
      const m = line.match(ITEM);
      if (!m) throw new Error(`ROADMAP.md: línea mal escrita «${line}» (debe ser «- **Nombre**: descripción»)`);
      sections[sections.length - 1].tools.push({
        name: m[1] ?? m[3],
        href: m[2] ?? null,
        note: m[4] ?? null,
        text: m[5],
      });
    }
  }
  if (!goal) throw new Error('ROADMAP.md: falta la línea «Objetivo: ...»');
  return { goal, sections };
}
