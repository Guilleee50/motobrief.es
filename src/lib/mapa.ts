/**
 * Mapas de «Ruta del finde» (components/rutas/*.astro): un dibujo de fondo, de día y de noche
 * (src/assets/rutas, ver README) y encima, en SVG, la ruta y los nombres.
 * Los dos usan el mismo marco: si cambia una ruta o un tamaño, hay que volver a dibujar los fondos.
 */
export type LatLon = readonly [number, number];
export interface Marco {
  ancho: number;
  alto: number;
  x: (lon: number) => number;
  y: (lat: number) => number;
}

/** Encaja unas coordenadas en un recuadro, sin deformar (a esta latitud, un grado de longitud mide 0,75) */
export function marco(ps: readonly LatLon[], ancho: number, alto: number, margen: readonly [number, number, number, number]): Marco {
  const lats = ps.map((p) => p[0]);
  const lons = ps.map((p) => p[1]);
  const [n, s, e, o] = [Math.max(...lats), Math.min(...lats), Math.max(...lons), Math.min(...lons)];
  const f = Math.cos((((n + s) / 2) * Math.PI) / 180);
  const [arriba, derecha, abajo, izquierda] = margen;
  const w = ancho - izquierda - derecha;
  const h = alto - arriba - abajo;
  const k = Math.min(w / ((e - o) * f), h / (n - s));
  const dx = izquierda + (w - (e - o) * f * k) / 2;
  const dy = arriba + (h - (n - s) * k) / 2;
  return { ancho, alto, x: (lon) => dx + (lon - o) * f * k, y: (lat) => dy + (n - lat) * k };
}

const n1 = (x: number) => String(Math.round(x * 10) / 10);
/** El trazado en SVG. Sin los puntos a menos de una unidad del anterior: no se ven y van en el HTML */
export function linea(m: Marco, todos: readonly LatLon[]): string {
  let u: LatLon | null = null;
  const ps = todos.filter((p, i) => {
    if (u && i < todos.length - 1 && Math.hypot(m.x(p[1]) - m.x(u[1]), m.y(p[0]) - m.y(u[0])) < 1) return false;
    u = p;
    return true;
  });
  return ps.map((p, i) => `${i ? 'L' : 'M'}${n1(m.x(p[1]))} ${n1(m.y(p[0]))}`).join('');
}
/**
 * Tamaño (unidades del SVG) y márgenes de los mapas. Los generales, uno por zona (los que no son de Cataluña,
 * también en tools/generar-fondos.py); Islas no tiene: son dos rutas a 2.000 km una de la otra
 */
export const GENERALES = {
  cataluna: { fondo: 'general', ancho: 360, alto: 330, margen: [30, 30, 26, 24] },
  norte: { fondo: 'general-norte', ancho: 360, alto: 170, margen: [30, 40, 30, 40] },
  centro: { fondo: 'general-centro', ancho: 360, alto: 200, margen: [30, 44, 30, 44] },
  sur: { fondo: 'general-sur', ancho: 360, alto: 250, margen: [30, 40, 30, 44] },
} as const;
export const RUTA = { ancho: 360, alto: 340, margen: [32, 42, 30, 42] } as const;

/** Lo que abarca un marco: oeste, sur, este y norte, en grados */
export function limites(m: Marco): [number, number, number, number] {
  const gx = m.x(1) - m.x(0);
  const gy = m.y(0) - m.y(1);
  return [-m.x(0) / gx, (m.y(0) - m.alto) / gy, (m.ancho - m.x(0)) / gx, m.y(0) / gy];
}
