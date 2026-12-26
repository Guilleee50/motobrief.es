// Lo que portada y herramientas necesitan para decir «cómo está hoy»: tu trayecto (migrado la
// primera vez desde lo que guardaba Ida y vuelta), la zona de la lluvia y la previsión de las
// zonas que hacen falta.
import { fetchForecast } from '../lib/api';
import { assess } from '../lib/rules';
import { DEFAULT_ZONE, zoneById, type Zone } from '../lib/zones';
import { paisajeDe, SOL_KEY, solDe, zonaPropia } from '../lib/zone-choice';
import { mandaCiudad } from '../lib/manda';
import { guardarTrayecto, leerTrayecto, type Trayecto } from '../lib/trayecto';
import type { PorZona } from '../lib/portada';
import { leerSensibilidad, SENSIBILIDAD_KEY, type Sensibilidad } from '../lib/ropa';

/**
 * `trayecto`: el guardado, si es lo que manda (src/lib/manda.ts); si manda tu ciudad, null, y las herramientas hablan de
 * ella. `guardado`: el que haya, mande o no.
 */
export function contextoGuardado(): { trayecto: Trayecto | null; guardado: Trayecto | null; zonaLluvia: Zone; /** Si la ha elegido (o tiene trayecto); si no, es Barcelona por defecto */ elegida: boolean } {
  let ls: Storage | null = null;
  try {
    ls = localStorage;
  } catch {
    // bloqueado: sin trayecto y Barcelona
  }
  const get = (k: string) => ls?.getItem(k) ?? null;
  const leido = leerTrayecto(get);
  if (leido.trayecto && leido.migrado && ls) guardarTrayecto((k, v) => ls.setItem(k, v), leido.trayecto);
  const propia = zonaPropia(get);
  // Si la zona ha llegado con la cuenta o de una versión anterior, falta su sol y su paisaje (public/portada.js)
  if (propia && ls && get(SOL_KEY) !== solDe(propia)) {
    try {
      ls.setItem(SOL_KEY, solDe(propia));
    } catch {
      // lleno: hoy se verá el cambio al cargar
    }
    document.documentElement.dataset.paisaje = paisajeDe(propia);
  }
  return { trayecto: mandaCiudad(get) ? null : leido.trayecto, guardado: leido.trayecto, zonaLluvia: propia ?? DEFAULT_ZONE, elegida: propia !== null };
}

/**
 * Previsión evaluada de cada zona (si alguna falla, sin ella; si fallan todas, error) y, si alguna
 * es la copia guardada, la hora de la más vieja
 */
export async function cargarPrevision(zonas: string[]): Promise<{ porZona: PorZona; guardadaEl: number | null }> {
  const respuestas = await Promise.allSettled(
    zonas.map(async (id) => {
      const z = zoneById(id) ?? DEFAULT_ZONE;
      const { forecast, savedAt } = await fetchForecast(z);
      return { id, horas: assess(forecast.hours, z.gusts), savedAt };
    }),
  );
  const resultados = respuestas.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!resultados.length) throw (respuestas[0] as PromiseRejectedResult).reason;
  const guardadas = resultados.map((r) => r.savedAt).filter((s): s is number => s !== null);
  return {
    porZona: new Map(resultados.map((r) => [r.id, r.horas])),
    guardadaEl: guardadas.length ? Math.min(...guardadas) : null,
  };
}

/** «Friolero», «Normal» o «Caluroso» (Qué me pongo) */
export function sensibilidadGuardada(): Sensibilidad {
  try {
    return leerSensibilidad(localStorage.getItem(SENSIBILIDAD_KEY));
  } catch {
    return 'normal';
  }
}
