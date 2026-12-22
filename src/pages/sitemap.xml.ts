import type { APIRoute } from 'astro';
import { ZONES, zonePath } from '../lib/zones';

/** Páginas que se indexan (la 404 no). Al añadir una página, añadirla aquí. Las zonas van solas */
// La lluvia de Barcelona (y de la zona guardada) es /lluvia: zonePath(DEFAULT_ZONE)
const PAGES = ['/', ...ZONES.map(zonePath), '/ida-y-vuelta', '/que-me-pongo', '/ruta-del-finde', '/quedadas', '/gasolineras', '/logs', '/hoja-de-ruta', '/como-funciona'];

export const GET: APIRoute = ({ site }) => {
  const urls = PAGES.map((path) => `  <url><loc>${new URL(path, site)}</loc></url>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
