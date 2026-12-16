/**
 * Salida y puesta del sol de una zona, para saber si en la portada es de día, atardece o es de
 * noche. Se calcula aquí (ecuaciones de la NOAA, error de un par de minutos) en vez de pedirlo:
 * así también funciona sin conexión y antes de que llegue la previsión.
 */
import type { Zone } from './zones.ts';

export interface Sol {
  /** Hora local de la zona, "HH:MM" */
  salida: string;
  puesta: string;
}

const RAD = Math.PI / 180;
/** Altura del centro del sol al salir y al ponerse: la refracción y su radio (grados) */
const HORIZONTE = -0.833;

/** `dia`: "YYYY-MM-DD" */
export function sol(dia: string, zona: Pick<Zone, 'lat' | 'lon' | 'timezone'>): Sol {
  const mediodia = Date.parse(`${dia}T12:00:00Z`);
  // Siglos desde el 1 ene 2000 a las 12:00 UTC
  const t = (mediodia - Date.UTC(2000, 0, 1, 12)) / 86_400_000 / 36_525;
  const longitud = 280.46646 + 36_000.76983 * t;
  const anomalia = (357.52911 + 35_999.05029 * t) * RAD;
  const excentricidad = 0.016708634 - 0.000042037 * t;
  const centro = 1.914602 * Math.sin(anomalia) + 0.019993 * Math.sin(2 * anomalia) + 0.000289 * Math.sin(3 * anomalia);
  const aparente = (longitud + centro - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD)) * RAD;
  const oblicuidad = (23.43929 - 0.0130042 * t) * RAD;
  const declinacion = Math.asin(Math.sin(oblicuidad) * Math.sin(aparente));

  // Ecuación del tiempo: lo que se adelanta o atrasa el mediodía solar (minutos)
  const y = Math.tan(oblicuidad / 2) ** 2;
  const l = longitud * RAD;
  const desfase =
    (4 / RAD) *
    (y * Math.sin(2 * l) -
      2 * excentricidad * Math.sin(anomalia) +
      4 * excentricidad * y * Math.sin(anomalia) * Math.cos(2 * l) -
      0.5 * y * y * Math.sin(4 * l) -
      1.25 * excentricidad ** 2 * Math.sin(2 * anomalia));

  const lat = zona.lat * RAD;
  const horario = Math.acos(
    (Math.sin(HORIZONTE * RAD) - Math.sin(lat) * Math.sin(declinacion)) / (Math.cos(lat) * Math.cos(declinacion)),
  );
  const mediodiaSolar = mediodia - (4 * zona.lon + desfase) * 60_000;
  const medioDia = (horario / RAD) * 4 * 60_000;
  return {
    salida: horaLocal(mediodiaSolar - medioDia, zona.timezone),
    puesta: horaLocal(mediodiaSolar + medioDia, zona.timezone),
  };
}

function horaLocal(ms: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    Math.round(ms / 60_000) * 60_000,
  );
}
