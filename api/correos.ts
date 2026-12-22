/**
 * Correos de las cuentas (0.36.0): confirmar una dirección y entrar cuando no queda otra llave.
 * Corre en su propio contenedor (motobrief-correos), el único que sale a la API de Scaleway
 * (Transactional Email, región de París). La API de la web solo apunta en cuenta_envios qué cuenta
 * necesita qué; aquí se crea el código, se guarda su SHA-256 y se manda: en claro solo existe en el
 * correo. Nunca en el asunto (Scaleway lo conserva) ni en los logs.
 *
 *   TEM_CLAVE_FILE   archivo con la clave secreta (permiso TransactionalEmailEmailApiCreate, nada más)
 *   TEM_PROYECTO     id del proyecto de Scaleway
 *   CORREO_SIMULADO  vista previa: escribe el correo en el log en vez de mandarlo
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import * as c from './cuentas.ts';
import { openDb } from './db.ts';
import { CONTACTO, DOMAIN } from '../src/lib/sitio.ts';

const URL_TEM = 'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails';
const REMITENTE = { name: 'Día de moto', email: `cuenta@${DOMAIN}` };
const CADA_MS = 5000;
/** Esperas entre intentos; después se deja: el código ya no lo espera nadie */
export const ESPERAS_S = [30, 120, 600];

export interface Correo {
  para: string;
  asunto: string;
  texto: string;
  html: string;
}
/** ok; 'no': no lo aceptan y repetir no sirve; 'luego': fallo pasajero; 'clave': la nuestra no vale */
export type Resultado = 'ok' | 'no' | 'luego' | 'clave';

export function redactar(tipo: c.TipoEnvio, para: string, codigo: string): Correo {
  const [asunto, antes, donde] =
    tipo === 'confirmar'
      ? ['Confirma tu correo', 'Para confirmar que este correo es tuyo, escribe este código en «Tu cuenta»:', `Si no lo has pedido, no hagas nada: sin el código, tu dirección no se guarda en ninguna cuenta.`]
      : ['Tu código para entrar', `Para entrar en tu cuenta, escribe este código en ${DOMAIN}/cuenta:`, 'Si no lo has pedido, no hagas nada: sin el código no se puede entrar. No se lo des a nadie.'];
  const caduca = `Vale ${c.MINUTOS_CORREO} minutos y un solo uso.`;
  const firma = `Día de moto · ${DOMAIN} · ${CONTACTO}`;
  return {
    para,
    asunto: `${asunto} · Día de moto`,
    texto: [antes, codigo, caduca, donde, firma].join('\n\n') + '\n',
    // Todo es texto nuestro: no hay nada escrito por nadie que escapar
    html: `<!doctype html><html lang="es"><body style="margin:0;padding:24px;font:16px/1.5 system-ui,sans-serif;color:#172b45"><p>${antes}</p><p style="font-size:28px;font-weight:700;letter-spacing:2px">${codigo}</p><p>${caduca}</p><p>${donde}</p><p style="color:#5b6770;font-size:14px">${firma}</p></body></html>`,
  };
}

/** Una vuelta: manda lo que toque. Lanza si la clave no vale, para que el contenedor salga unhealthy */
export async function vuelta(db: DatabaseSync, mandar: (x: Correo) => Promise<Resultado>, log: (t: string) => void): Promise<void> {
  for (const e of c.enviosPendientes(db)) {
    const preparado = c.prepararEnvio(db, e);
    // Cuenta borrada o dirección quitada mientras esperaba
    if (!preparado) {
      c.cerrarEnvio(db, e.id);
      continue;
    }
    const r = await mandar(redactar(e.tipo, preparado.correo, preparado.codigo));
    log(`correo ${e.id} (${e.tipo}), intento ${e.intentos + 1}: ${r}`);
    if (r === 'clave') throw new Error('Scaleway no acepta la clave o el proyecto');
    const espera = ESPERAS_S[e.intentos];
    if (r === 'luego' && espera) c.aplazarEnvio(db, e.id, espera);
    else c.cerrarEnvio(db, e.id);
  }
}

export function conScaleway(clave: string, proyecto: string): (x: Correo) => Promise<Resultado> {
  return async (x) => {
    try {
      const res = await fetch(URL_TEM, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Token': clave },
        body: JSON.stringify({ from: REMITENTE, to: [{ email: x.para }], subject: x.asunto, text: x.texto, html: x.html, project_id: proyecto }),
        signal: AbortSignal.timeout(15_000),
      });
      await res.body?.cancel(); // la respuesta repite la dirección: ni se lee ni se apunta
      if (res.ok) return 'ok';
      console.error(`Scaleway: HTTP ${res.status}`);
      if (res.status === 401 || res.status === 403) return 'clave';
      return res.status === 429 || res.status >= 500 ? 'luego' : 'no';
    } catch (err) {
      console.error('Scaleway no responde:', (err as Error).name);
      return 'luego';
    }
  };
}

if (import.meta.main) {
  const simulado = process.env.CORREO_SIMULADO === '1';
  const clave = simulado ? '' : readFileSync(process.env.TEM_CLAVE_FILE ?? '/run/secrets/scaleway_tem', 'utf8').trim();
  const proyecto = process.env.TEM_PROYECTO ?? '';
  if (!simulado && (!clave || !proyecto)) throw new Error('Falta la clave o el proyecto de Scaleway');
  const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
  const mandar = simulado
    ? async (x: Correo): Promise<Resultado> => (console.log(`[simulado] ${x.asunto}\n${x.texto}`), 'ok')
    : conScaleway(clave, proyecto);
  console.log(`motobrief-correos en marcha${simulado ? ' (simulado)' : ''}`);
  let ocupado = false;
  const loop = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      await vuelta(db, mandar, (t) => console.log(t));
      writeFileSync(process.env.HEARTBEAT_FILE ?? '/tmp/latido', new Date().toISOString());
    } catch (err) {
      console.error('Vuelta fallida:', (err as Error).message);
    } finally {
      ocupado = false;
    }
  };
  const timer = setInterval(loop, CADA_MS);
  loop();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => (clearInterval(timer), db.close(), process.exit(0)));
}
