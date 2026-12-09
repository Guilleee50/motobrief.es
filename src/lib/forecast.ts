/**
 * Formato propio de la previsión. Cada fuente de datos (Open-Meteo, AEMET...)
 * tiene un adaptador que la traduce a esto; las reglas y la pantalla solo
 * conocen este formato.
 */

/** Datos de una hora. */
export interface HourData {
  /** Hora local de la zona en que empieza la hora, "YYYY-MM-DDTHH:00": "18:00" es de 18 a 19 h */
  time: string;
  /** Lluvia entre `time` y una hora después, en mm */
  rainMm: number;
  /** Probabilidad de lluvia entre `time` y una hora después, 0-100 (null si la fuente no la da, p. ej. en horas pasadas) */
  rainProb: number | null;
  /** Racha máxima de viento entre `time` y una hora después, en km/h (null si la fuente no la da) */
  gustKmh: number | null;
  /** Temperatura más baja entre `time` y una hora después, en °C (si la fuente la da) */
  tempC?: number | null;
}

export interface Forecast {
  zoneId: string;
  /** Horas en orden, incluidas algunas pasadas (para saber si el suelo sigue mojado) */
  hours: HourData[];
}
