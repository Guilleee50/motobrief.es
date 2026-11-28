/**
 * Formato propio de la previsión. Cada fuente de datos (Open-Meteo, AEMET...)
 * tiene un adaptador que la traduce a esto; las reglas y la pantalla solo
 * conocen este formato.
 */

/** Datos de una hora. */
export interface HourData {
  /** Hora local de la zona, "YYYY-MM-DDTHH:00" */
  time: string;
  /** Lluvia caída durante la hora anterior, en mm */
  rainMm: number;
  /** Probabilidad de lluvia, 0-100 (null si la fuente no la da, p. ej. en horas pasadas) */
  rainProb: number | null;
}

export interface Forecast {
  zoneId: string;
  /** Horas en orden, incluidas algunas pasadas (para saber si el suelo sigue mojado) */
  hours: HourData[];
}
