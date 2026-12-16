/**
 * Lee CHANGELOG.md para la página /logs. Solo entiende lo que usa ese archivo:
 * secciones «## X.Y.Z — AAAA-MM-DD» con una lista «- ...» debajo, y `código` y
 * **negrita** dentro de las líneas. Lo de antes de la primera sección (la explicación de las versiones) no sale.
 */

/** Trozo de una línea: texto normal, `código` o **negrita** */
export interface Segment {
  text: string;
  code: boolean;
  strong?: true;
}

export interface Release {
  version: string;
  /** AAAA-MM-DD */
  date: string;
  items: Segment[][];
}

const HEADING = /^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/;

/** "Lleva `www` a **otro sitio**" -> texto / código / texto / negrita */
export function segments(line: string): Segment[] {
  return line
    .split('**')
    .flatMap((part, n) => part.split('`').map((text, i) => ({ text, code: i % 2 === 1, ...(n % 2 === 1 && { strong: true as const }) })))
    .filter((s) => s.text !== '');
}

export function parseChangelog(markdown: string): Release[] {
  const releases: Release[] = [];
  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd();
    const heading = line.match(HEADING);
    if (heading) {
      releases.push({ version: heading[1], date: heading[2], items: [] });
    } else if (line.startsWith('## ')) {
      throw new Error(`CHANGELOG.md: título de versión mal escrito: «${line}» (debe ser «## X.Y.Z — AAAA-MM-DD»)`);
    } else if (line.startsWith('- ') && releases.length > 0) {
      releases[releases.length - 1].items.push(segments(line.slice(2)));
    }
  }
  return releases;
}

/** "2026-12-03" -> "3 de diciembre de 2026" */
export function releaseDate(date: string): string {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${date}T12:00:00Z`),
  );
}
