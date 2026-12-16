/**
 * Cuentas de la hoja de la portada en el móvil, sin DOM (las usa src/scripts/hoja.ts).
 * La posición va de 0 (abierta) a `recorrido` (cerrada), en píxeles.
 */

/** Más rápido que esto (px por ms), manda el gesto y no dónde se ha soltado */
export const VELOCIDAD = 0.4;
/** Menos que esto es un toque, no un arrastre */
export const HOLGURA = 6;

/** Cuánto se mira hacia atrás para saber a qué velocidad iba el dedo (ms) */
const MEMORIA = 100;

export interface Punto {
  y: number;
  /** ms */
  t: number;
}

/**
 * Velocidad al soltar, en px/ms: la media de los últimos 100 ms. Con los dos últimos puntos no basta:
 * el navegador los manda a saltos. Si el dedo se ha parado antes de soltar, 0.
 */
export function velocidadFinal(puntos: Punto[], alSoltar: number): number {
  const ultimos = puntos.filter((p) => alSoltar - p.t <= MEMORIA);
  if (ultimos.length < 2) return 0;
  const [a, z] = [ultimos[0], ultimos.at(-1)!];
  return z.t > a.t ? (z.y - a.y) / (z.t - a.t) : 0;
}

/** ¿Queda abierta al soltar? `velocidad` en px/ms, positiva hacia abajo */
export function quedaAbierta(posicion: number, recorrido: number, velocidad: number): boolean {
  if (Math.abs(velocidad) >= VELOCIDAD) return velocidad < 0;
  return posicion < recorrido / 2;
}

/** Dentro de los topes: ni más arriba que abierta ni más abajo que cerrada */
export function sujetar(posicion: number, recorrido: number): number {
  return Math.min(Math.max(posicion, 0), recorrido);
}
