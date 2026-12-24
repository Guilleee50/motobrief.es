/**
 * Kilómetros y minutos por carretera (0.48.0), para «Cerca de mí» de Gasolineras. Va dentro de
 * motobrief-gasolineras (gasolineras.ts), que no tiene base de datos ni volúmenes: recibe una posición y unas
 * gasolineras en el cuerpo, se lo pregunta a motobrief-carretera (OSRM) y lo olvida. Nada de esto se escribe en
 * ningún registro: ni aquí, ni en nginx (solo apunta la dirección, sin el cuerpo), ni en OSRM (sin registro de
 * peticiones, ver el compose de homelab).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { consulta, leerPeticion, leerTabla } from '../src/lib/carretera.ts';

export const OSRM = process.env.OSRM_URL ?? 'http://motobrief-carretera:5000';
/** 40 gasolineras ocupan alrededor de 1 KB */
const MAX_BYTES = 2048;

async function cuerpo(req: IncomingMessage): Promise<unknown> {
  let texto = '';
  for await (const trozo of req) {
    texto += trozo;
    if (texto.length > MAX_BYTES) return null;
  }
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

export async function carretera(req: IncomingMessage, res: ServerResponse, pedir: typeof fetch = fetch): Promise<void> {
  const responde = (estado: number, x: unknown) => {
    res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(x));
  };
  const p = leerPeticion(await cuerpo(req));
  if (!p) return responde(400, { error: 'peticion' });
  try {
    const r = await pedir(OSRM + consulta(p.de, p.a), { signal: AbortSignal.timeout(4_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    responde(200, { tramos: leerTabla(await r.json(), p.a.length) });
  } catch (err) {
    // Sin la dirección de la petición: lleva la posición
    console.error('Calculador de carretera:', (err as Error).name, /^(HTTP \d+|Respuesta de OSRM.*)$/.test((err as Error).message) ? (err as Error).message : '');
    responde(503, { error: 'sin-calculador' });
  }
}
