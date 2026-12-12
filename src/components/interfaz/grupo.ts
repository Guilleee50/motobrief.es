// Clases de color de cada grupo (1-4). Escritas enteras para que Tailwind las encuentre.
import type { NumGrupo } from "../../lib/herramientas.ts";
export type { NumGrupo };
export const FONDO_GRUPO: Record<NumGrupo, string> = { 1: 'bg-g1', 2: 'bg-g2', 3: 'bg-g3', 4: 'bg-g4' };

/** «A», «A y B», «A, B y C» */
export function enumerar(nombres: string[]): string {
  if (nombres.length <= 1) return nombres.join('');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
}
