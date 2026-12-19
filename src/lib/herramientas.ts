/**
 * Registro de herramientas: grupo, icono, rutas y estado de cada una. En la portada solo están las
 * que funcionan, con una fila cada una (filasPortada en portada.ts). Las ideas de «Pronto» (pronto())
 * ya no salen en ninguna página desde la 0.25.0: están en la hoja de ruta.
 *
 * - `lista`: abierta a todo el mundo.
 * - `probadores`: con candado. `ruta` es la de los probadores (/beta/...) y `rutaPublica`, la
 *   página que se lo explica a los demás.
 * - `pronto`: aún no existe. Solo sale en «Pronto: …» de su grupo y tiene que ser una idea de
 *   ROADMAP.md (`idea` = su nombre allí; lo comprueba tests/herramientas.test.ts).
 */

export const GRUPOS = [
  { num: 1, id: 'antes', nombre: 'Antes de salir' },
  { num: 2, id: 'camino', nombre: 'Por el camino' },
  { num: 3, id: 'finde', nombre: 'El finde' },
  { num: 4, id: 'moto', nombre: 'Tu moto' },
] as const;

export type Grupo = (typeof GRUPOS)[number];
export type NumGrupo = Grupo['num'];
export type Estado = 'lista' | 'probadores' | 'pronto';

/** Nombres de los iconos de src/components/interfaz/Icono.astro */
export type IconoHerramienta =
  | 'lluvia'
  | 'ida-y-vuelta'
  | 'ropa'
  | 'trafico'
  | 'zbe'
  | 'gasolinera'
  | 'aparcamiento'
  | 'ruta'
  | 'quedadas'
  | 'mantenimiento';

export interface Herramienta {
  /** Fue la clave de favoritas (dm-favoritas, hasta la 0.21): no cambiarlo una vez publicada */
  id: string;
  nombre: string;
  grupo: NumGrupo;
  icono: IconoHerramienta;
  estado: Estado;
  /** Una línea: qué responde */
  descripcion: string;
  /** Página de la herramienta (null si es `pronto`) */
  ruta: string | null;
  /** Solo `probadores`: la página para quien no lo es */
  rutaPublica?: string;
  /** Solo `pronto`: nombre de la idea en ROADMAP.md */
  idea?: string;
}

export const HERRAMIENTAS: readonly Herramienta[] = [
  {
    id: 'lluvia',
    nombre: 'Lluvia',
    grupo: 1,
    icono: 'lluvia',
    estado: 'lista',
    descripcion: 'Si llueve, si puede llover, si el suelo sigue mojado, rachas y frío, hora a hora.',
    ruta: '/lluvia',
  },
  {
    id: 'ida-y-vuelta',
    nombre: 'Ida y vuelta',
    grupo: 1,
    icono: 'ida-y-vuelta',
    estado: 'probadores',
    descripcion: '¿Te mojas a la ida o a la vuelta?, con zona de salida y de llegada.',
    ruta: '/beta/ida-y-vuelta',
    rutaPublica: '/ida-y-vuelta',
  },
  {
    id: 'ropa',
    nombre: 'Qué me pongo',
    grupo: 1,
    icono: 'ropa',
    estado: 'pronto',
    descripcion: 'La ropa para tu trayecto según la temperatura, la lluvia y el viento.',
    ruta: null,
    idea: 'Qué me pongo hoy',
  },
  {
    id: 'trafico',
    nombre: 'Tráfico',
    grupo: 1,
    icono: 'trafico',
    estado: 'pronto',
    descripcion: 'Cortes y accidentes en tu ida y vuelta.',
    ruta: null,
    idea: 'Tráfico en tu trayecto',
  },
  {
    id: 'zbe',
    nombre: 'ZBE',
    grupo: 1,
    icono: 'zbe',
    estado: 'pronto',
    descripcion: 'Si tu moto puede entrar en la Zona de Bajas Emisiones y si hay episodio.',
    ruta: null,
    idea: 'Restricciones y ZBE',
  },
  {
    id: 'gasolineras',
    nombre: 'Gasolineras',
    grupo: 2,
    icono: 'gasolinera',
    estado: 'pronto',
    descripcion: 'Las más baratas en tu camino, con los precios oficiales.',
    ruta: null,
    idea: 'Gasolineras baratas en tu ruta',
  },
  {
    id: 'aparcamiento',
    nombre: 'Aparcamiento',
    grupo: 2,
    icono: 'aparcamiento',
    estado: 'pronto',
    descripcion: 'Plazas para moto cerca de tu destino.',
    ruta: null,
    idea: 'Aparcamiento de motos',
  },
  {
    id: 'ruta-finde',
    nombre: 'Ruta del finde',
    grupo: 3,
    icono: 'ruta',
    estado: 'pronto',
    descripcion: 'Qué día y franja son mejores para tu zona de curvas.',
    ruta: null,
    idea: 'El mejor día para la ruta del finde',
  },
  {
    id: 'quedadas',
    nombre: 'Quedadas',
    grupo: 3,
    icono: 'quedadas',
    estado: 'pronto',
    descripcion: 'Comparte una ruta con hora de salida y cada uno ve su previsión.',
    ruta: null,
    idea: 'Quedadas',
  },
  {
    id: 'mantenimiento',
    nombre: 'Mantenimiento',
    grupo: 4,
    icono: 'mantenimiento',
    estado: 'pronto',
    descripcion: 'ITV, aceite, revisión y presión, guardados solo en tu móvil.',
    ruta: null,
    idea: 'Mantenimiento',
  },
];

/** Las herramientas de un grupo, en orden */
export function deGrupo(num: NumGrupo): Herramienta[] {
  return HERRAMIENTAS.filter((h) => h.grupo === num);
}

/** Las que ya se pueden abrir (no `pronto`): las que tienen página */
export function abiertas(num?: NumGrupo): Herramienta[] {
  return HERRAMIENTAS.filter((h) => h.estado !== 'pronto' && (num === undefined || h.grupo === num));
}

/** Nombres de las `pronto` de un grupo, para «Pronto: A, B y C» */
export function pronto(num: NumGrupo): string[] {
  return deGrupo(num).filter((h) => h.estado === 'pronto').map((h) => h.nombre);
}

export function herramienta(id: string | null | undefined): Herramienta | undefined {
  return HERRAMIENTAS.find((h) => h.id === id);
}
