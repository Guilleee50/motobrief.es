// Direcciones de los dibujos de la portada. Importados uno a uno: si falta un archivo, no hay
// build, y salen en /_astro/ con hash. Como el JS de la portada los nombra, el service worker los
// guarda con ella (walkAssets en public/sw.js) y se ven también sin conexión.
import dia from '../assets/portada/tiempo-dia.webp?url';
import hielo from '../assets/portada/tiempo-hielo.webp?url';
import lluvia from '../assets/portada/tiempo-lluvia.webp?url';
import noche from '../assets/portada/tiempo-noche.webp?url';
import nubesDia from '../assets/portada/tiempo-nubes-dia.webp?url';
import nubesNoche from '../assets/portada/tiempo-nubes-noche.webp?url';
import viento from '../assets/portada/tiempo-viento.webp?url';
import alasNavidad from '../assets/portada/alas-navidad.webp?url';
import alasNormal from '../assets/portada/alas-normal.webp?url';
import pollitoNavidad from '../assets/portada/pollito-navidad.webp?url';
import pollitoNormal from '../assets/portada/pollito-normal.webp?url';
import type { Dibujo, Disfraz } from '../lib/escena';

export const TIEMPO: Record<Dibujo, string> = {
  dia,
  hielo,
  lluvia,
  noche,
  'nubes-dia': nubesDia,
  'nubes-noche': nubesNoche,
  viento,
};

export const POLLITO: Record<Disfraz, { cuerpo: string; alas: string }> = {
  normal: { cuerpo: pollitoNormal, alas: alasNormal },
  navidad: { cuerpo: pollitoNavidad, alas: alasNavidad },
};
