/** Mapas de «Ruta del finde», dibujados al compilar (components/rutas/*.astro) con src/data/rutas.json */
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
/** El mar: la costa (de suroeste a nordeste) cerrada por el sureste */
export function mar(m: Marco, costa: readonly LatLon[]): string {
  const lejos = 5000;
  return `${linea(m, costa)}L${lejos} ${n1(m.y(costa.at(-1)![0]))}L${lejos} ${lejos}L${n1(m.x(costa[0][1]))} ${lejos}Z`;
}
