// /favoritas.css: qué se ve en la portada según las favoritas de cada uno. public/favoritas.js pone
// fav-<id> en <html> antes de pintar y estas reglas enseñan la tarjeta de arriba, acortan su fila
// en el grupo y esconden la pista «Añade otra» cuando ya están todas. Sale del registro
// (src/lib/herramientas.ts): una herramienta nueva tiene sus reglas sin tocar nada. Archivo propio
// porque la CSP no deja estilos incrustados.
import type { APIRoute } from 'astro';
import { abiertas } from '../lib/herramientas';

function css(): string {
  const ids = abiertas().map((h) => h.id);
  const reglas = ids.map((id) =>
    [
      `[data-tarjeta="${id}"],[data-fila-favorita="${id}"]{display:none}`,
      `html.fav-${id} [data-tarjeta="${id}"],html.fav-${id} [data-fila-favorita="${id}"]{display:flex}`,
      `html.fav-${id} [data-fila="${id}"]{display:none}`,
    ].join('\n'),
  );
  reglas.push(`html${ids.map((id) => `.fav-${id}`).join('')} .pista-favorita{display:none}`);
  return `/* Generado por src/pages/favoritas.css.ts */\n${reglas.join('\n')}\n`;
}

export const GET: APIRoute = () => new Response(css(), { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
