// Iconos de trazo de la interfaz (lienzo «III1 pulida» y diseño de la 0.23.0): el dibujo de dentro
// de un <svg viewBox="0 0 24 24">. Los usa Icono.astro y, en el navegador, src/lib/render.ts.
export const ICONOS = {
  // Herramientas
  lluvia: '<path d="M5 14a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4 4 0 0 1 2 9z"/><path d="M8 18l-1 3M13 18l-1 3"/>',
  'ida-y-vuelta': '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  ropa: '<path d="M8 3l4 3 4-3 5 3v6l-3 1v8H6v-8l-3-1V6z"/><path d="M12 6v15"/>',
  guantes: '<path d="M8 21v-4l-3.6-4.6a1.5 1.5 0 0 1 2.3-1.9L8.5 12.5V5.5a1.5 1.5 0 0 1 3 0V11 4.5a1.5 1.5 0 0 1 3 0V11 6a1.5 1.5 0 0 1 3 0v8c0 1.500-.7 2.500-.7 4v3z"/>',
  pantalon: '<path d="M7 3h10l2 18h-5l-2-11-2 11H5zM7 6.500h10"/>',
  termometro: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8"/>',
  trafico: '<path d="M12 3L22 20H2z"/><path d="M12 10v4M12 17v.5"/>',
  zbe: '<path d="M5 19c0-8 6-14 14-14 0 8-6 14-14 14z"/><path d="M5 19l7-7"/>',
  gasolinera: '<path d="M4 21V4h10v17M2 21h14M4 10h10M14 8h3a2 2 0 0 1 2 2v7a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
  aparcamiento: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M10 17V8h3a2.5 2.5 0 0 1 0 5h-3"/>',
  ruta: '<path d="M6 21c0-6 6-4 7-9s6-4 6-9"/><path d="M17 3h4v4"/>',
  quedadas: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M3 20a5 5 0 0 1 10 0M12 20a5 5 0 0 1 10 0"/>',
  presion: '<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',
  cadena: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  mantenimiento: '<path d="M15 4a5 5 0 0 0 6 6L11 20a2.5 2.5 0 0 1-3.5-3.5L17.5 6.5"/>',
  viento: '<path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2"/>',
  frio: '<path d="M12 2v20M3.5 7l17 10M3.5 17l17-10M9 3.5l3 3 3-3M9 20.5l3-3 3 3"/>',
  // Estados (Lluvia y Cómo funciona, 0.23.0)
  gota: '<path d="M12 3c4.5 5.5 6.5 8.5 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 11.5 7.5 8.5 12 3z"/>',
  'puede-llover': '<path d="M7 17a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 17 17zM10 20.5v.1M14 20.5v.1"/>',
  'suelo-mojado': '<path d="M8 3L4 21M16 3l4 18M12 4v3M12 11v3M12 18v3"/>',
  sol: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  rachas: '<path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>',
  helada: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8"/>',
  // Privacidad (Cómo funciona)
  movil: '<path d="M7 2.5h10v19H7zM11 18.5h2"/>',
  servidor: '<path d="M4 4h16v6H4zM4 14h16v6H4zM8 7v.1M8 17v.1"/>',
  copias: '<path d="M5 9c0-6 14-6 14 0v9c0 4-14 4-14 0zM5 9c0 4 14 4 14 0M5 13.5c0 4 14 4 14 0"/>',
  llave: '<circle cx="8" cy="14" r="4.5"/><path d="M11.5 11L20 3M16 6.5l3 3"/>',
  aviso: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10.5 21h3"/>',
  // Interfaz
  ubicacion: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  cuenta: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c0-4 3.3-6.5 7.5-6.5s7.5 2.5 7.5 6.5"/>',
  compartir: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 13v6.5h14V13"/>',
  abajo: '<path d="M6 9l6 6 6-6"/>',
  trayecto: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  candado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  atras: '<path d="M15 5l-7 7 7 7"/>',
  adelante: '<path d="M9 5l7 7-7 7"/>',
  reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hecho: '<path d="M4 12l5 5 11-11"/>',
  campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  'sin-conexion': '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19h.01M3 3l18 18"/>',
  luna: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  estrella: '<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6-4.9-4.5 6.6-.8z"/>',
} as const;

export type NombreIcono = keyof typeof ICONOS;
