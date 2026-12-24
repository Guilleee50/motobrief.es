/**
 * «Cerca de mí» de Gasolineras (0.47.0). La posición no sale del navegador: con ella y un mapa mínimo de
 * dónde hay gasolineras (src/data/gasolineras-celdas.json, tools/generar-celdas.ts) se sabe qué provincias
 * hay alrededor y solo se piden sus precios.
 */
import { buscar, distancia, juntar, type Gasolinera, type Punto, type Respuesta, type Tipo } from './gasolineras.ts';

/** Lado de cada celda, en grados (unos 11 km de norte a sur) */
export const CELDA = 0.1;
/** Por provincia, sus celdas con gasolineras, en tramos de tres números: fila, primera columna y última */
export type Celdas = Readonly<Record<string, readonly number[]>>;

/** Hasta dónde se busca (km en línea recta): si hay menos de SUFICIENTES, el siguiente (medido: a 5 km, la mitad de los sitios no tiene ninguna) */
export const RADIOS_CERCA = [10, 20, 30] as const;
export const SUFICIENTES = 3;
/** Con menos precisión que esto (metros), la posición es aproximada y se dice */
export const IMPRECISA_M = 1000;

/** Las provincias con gasolineras que pueden estar a `km` o menos */
export function provinciasCerca([lat, lon]: Punto, km: number, celdas: Celdas): string[] {
  const res: string[] = [];
  for (const [prov, t] of Object.entries(celdas)) {
    for (let i = 0; i < t.length; i += 3) {
      const [fila, desde, hasta] = [t[i], t[i + 1], t[i + 2]];
      // Lo más cerca que está el tramo
      const cerca: Punto = [Math.min(Math.max(lat, fila * CELDA), (fila + 1) * CELDA), Math.min(Math.max(lon, desde * CELDA), (hasta + 1) * CELDA)];
      if (distancia([lat, lon], [cerca]) > km) continue;
      res.push(prov);
      break;
    }
  }
  return res.sort();
}

export interface Cerca {
  /** null: no hay ninguna provincia alrededor (en el mar o fuera de España) */
  datos: (Respuesta & { deCopia: boolean }) | null;
  /** Hasta dónde se ha mirado */
  radio: number;
  /** Falta alguna provincia de alrededor (sin conexión y sin guardar): puede haber más */
  faltan: boolean;
}
/** Los precios de alrededor, ampliando hasta tener SUFICIENTES. Lanza si no llega ninguno */
export async function pedirCerca(
  punto: Punto,
  que: { tipo: Tipo; ahora: string; soloAbiertas: boolean },
  celdas: Celdas,
  pedir: (provincias: readonly string[]) => Promise<Respuesta & { deCopia: boolean }>,
): Promise<Cerca> {
  const pedidas = new Set<string>();
  let datos: Cerca['datos'] = null;
  let fallo: unknown = null;
  let radio: number = RADIOS_CERCA[0];
  for (radio of RADIOS_CERCA) {
    const nuevas = provinciasCerca(punto, radio, celdas).filter((p) => !pedidas.has(p));
    // De una en una: que falte una (sin conexión) no deja sin las otras
    for (const r of await Promise.allSettled(nuevas.map((p) => pedir([p])))) {
      if (r.status === 'rejected') fallo = r.reason;
      else datos = datos ? { ...juntar([datos, r.value]), deCopia: datos.deCopia || r.value.deCopia } : r.value;
    }
    for (const p of nuevas) pedidas.add(p);
    if (datos && buscar(datos.estaciones, [[punto]], radio, que.tipo, que.ahora, que.soloAbiertas).lista.length >= SUFICIENTES) break;
  }
  if (!datos && fallo) throw fallo;
  return { datos, radio, faltan: fallo !== null };
}

/** De una lista ordenada por precio, la más cercana (a la misma distancia, la más barata) */
export function masCerca(lista: readonly Gasolinera[]): Gasolinera | null {
  return lista.reduce<Gasolinera | null>((m, g) => (m && m.km <= g.km ? m : g), null);
}

/** «a unos 20 m», «a unos 3 km» */
export function precision(metros: number): string {
  if (metros < 1000) return `${Math.max(10, Math.ceil(metros / 10) * 10)} m`;
  return `${Math.round(metros / 1000)} km`;
}
