/**
 * Topes por conexión y por dirección de correo (0.37.0, al abrir las cuentas a todos). Solo en
 * memoria: ni la IP ni la dirección llegan a la base de datos, y a las 24 h (o al reiniciar) se olvidan.
 * Los topes en total, que sí tienen que aguantar un reinicio, están en cuentas.ts.
 */
import { isIPv6 } from 'node:net';

const DIA_MS = 24 * 3600_000;

export class Tope {
  #veces = new Map<string, number[]>();
  max: number;
  constructor(max: number) {
    this.max = max;
  }
  #recientes(clave: string): number[] {
    return (this.#veces.get(clave) ?? []).filter((t) => t > Date.now() - DIA_MS);
  }
  lleno(clave: string): boolean {
    return this.#recientes(clave).length >= this.max;
  }
  apuntar(clave: string): void {
    for (const k of this.#veces.keys()) if (!this.#recientes(k).length) this.#veces.delete(k);
    this.#veces.set(clave, [...this.#recientes(clave), Date.now()]);
  }
  get size(): number {
    return this.#veces.size;
  }
}

/** Una casa tiene millones de direcciones IPv6: cuenta su red (/64), no cada una */
export function conexion(ip: string | string[] | undefined): string {
  if (typeof ip !== 'string' || !isIPv6(ip)) return String(ip ?? '');
  const [antes, despues] = ip.toLowerCase().split('::');
  const a = antes ? antes.split(':') : [];
  const b = despues ? despues.split(':') : [];
  const grupos = despues === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return grupos.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

export const crearTopes = () => ({
  /** Cuentas nuevas por conexión: en una red móvil la comparte mucha gente, así que con margen */
  altas: new Tope(10),
  /** Códigos a direcciones sin confirmar: por conexión y, para no molestar a nadie, por dirección */
  correosConexion: new Tope(10),
  correosDireccion: new Tope(3),
  /** Quedadas nuevas por conexión (0.40.0): un grupo crea una o dos a la semana */
  quedadas: new Tope(20),
});
export type Topes = ReturnType<typeof crearTopes>;
