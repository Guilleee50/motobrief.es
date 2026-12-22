// Decoración de Navidad del 13 de diciembre al 6 de enero (hora de Madrid): favicon con gorro y
// felicitación en el pie (la guirnalda iba en la cabecera vieja, quitada en la 0.29.0). Se decide en el navegador para que se
// quite sola sin desplegar; todo depende de la clase "navidad" en <html> (estilos en
// global.css). Para probar otra fecha: ?fecha=AAAA-MM-DD. Nunca toca el color de la respuesta.

export const DESDE = '12-13';
export const HASTA = '01-06';
export const FAVICON = '/favicon.svg?v=2';
export const FAVICON_NAVIDAD = '/favicon-navidad.svg?v=2';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ¿Toca decorar en esta fecha (AAAA-MM-DD)? */
export function esNavidad(fecha: string): boolean {
  if (!FECHA_RE.test(fecha)) return false;
  const md = fecha.slice(5);
  return md >= DESDE || md <= HASTA;
}

/** Hoy en Madrid, AAAA-MM-DD */
export function hoyEnMadrid(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(ahora);
}

/** La fecha de ?fecha=AAAA-MM-DD (para probar) o, si no hay o no vale, hoy en Madrid */
export function fechaDeHoy(search: string, ahora: Date = new Date()): string {
  const prueba = new URLSearchParams(search).get('fecha');
  return prueba && FECHA_RE.test(prueba) ? prueba : hoyEnMadrid(ahora);
}

/** Pone la clase "navidad" en <html> y el favicon con gorro si toca */
export function decorarSiToca(): void {
  if (!esNavidad(fechaDeHoy(location.search))) return;
  document.documentElement.classList.add('navidad');
  const icono = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icono) icono.href = FAVICON_NAVIDAD;
}
