// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import { OPEN_METEO_ORIGIN, openMeteoPath } from './src/lib/sources/open-meteo.ts';
import { DEFAULT_ZONE, zoneById } from './src/lib/zones.ts';
import { openMeteoRutasPath } from './src/lib/rutas.ts';

// https://astro.build/config
export default defineConfig({
  site: 'https://diademoto.com',
  // Astro 7 quita por defecto los espacios entre elementos seguidos («<b>a</b> <i>b</i>» → «ab»):
  // con true se comprime como en Astro 6, sin juntar palabras
  compressHTML: true,
  build: {
    // CSS siempre en archivo aparte (nunca incrustado): la CSP de nginx solo permite estilos propios
    inlineStylesheets: 'never',
  },
  vite: {
    plugins: [tailwindcss()],
    // Nada incrustado en el HTML (ni scripts pequeños ni data: URIs): la CSP solo permite archivos propios
    build: { assetsInlineLimit: 0 },
    server: {
      // Solo en desarrollo (npm run dev): /api/lluvia[/<zona>] va directo a Open-Meteo.
      // En producción lo resuelve nginx con caché.
      proxy: {
        // Gasolineras: arrancar aparte `node api/gasolineras.ts`
        '/api/gasolineras': { target: 'http://127.0.0.1:8081', rewrite: (p) => p.replace(/^\/api/, '') },
        // Estado de la carretera: arrancar aparte `PORT=8082 node api/trafico.ts`
        '/api/trafico': { target: 'http://127.0.0.1:8082', rewrite: (p) => p.replace(/^\/api/, '') },
        '/api/rutas': { target: OPEN_METEO_ORIGIN, changeOrigin: true, rewrite: (p) => openMeteoRutasPath(p.split('/')[3] || 'cataluna') },
        '/api/lluvia': {
          target: OPEN_METEO_ORIGIN,
          changeOrigin: true,
          rewrite: (path) => openMeteoPath(zoneById(path.split(/[/?]/)[3]) ?? DEFAULT_ZONE),
        },
      },
    },
  },
});
