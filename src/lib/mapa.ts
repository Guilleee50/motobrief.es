/**
 * Mapas de «Ruta del finde» (components/rutas/*.astro): una imagen de fondo del ICGC
 * (src/assets/rutas, la descarga tools/generar-mapas.ts) y encima, en SVG, la ruta y los nombres.
 * Los dos usan el mismo marco: si cambia una ruta o un tamaño, hay que volver a generar las imágenes.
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
export function linea(m: Marco, ps: readonly LatLon[]): string {
  return ps.map((p, i) => `${i ? 'L' : 'M'}${n1(m.x(p[1]))} ${n1(m.y(p[0]))}`).join('');
}
/** Tamaño (unidades del SVG) y márgenes de los dos mapas */
export const GENERAL = { ancho: 360, alto: 330, margen: [30, 30, 26, 24] } as const;
export const RUTA = { ancho: 360, alto: 340, margen: [32, 42, 30, 42] } as const;

/** Lo que abarca un marco: oeste, sur, este y norte, en grados */
export function limites(m: Marco): [number, number, number, number] {
  const gx = m.x(1) - m.x(0);
  const gy = m.y(0) - m.y(1);
  return [-m.x(0) / gx, (m.y(0) - m.alto) / gy, (m.ancho - m.x(0)) / gx, m.y(0) / gy];
}
