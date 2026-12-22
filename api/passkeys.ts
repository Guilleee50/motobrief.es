/**
 * Passkeys de las cuentas (WebAuthn), comprobadas con @simplewebauthn/server: es la única
 * dependencia de la API. La llave privada no sale del dispositivo; aquí llega la pública y, al
 * entrar, un reto firmado con ella. La cara o la huella tampoco salen: solo desbloquean la llave.
 *
 * Una passkey solo vale en su dominio. CUENTA_ORIGEN: de qué web (o webs, con comas, todas del
 * mismo dominio) se aceptan; en la vista previa, http://localhost:18080.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { gastarReto, guardarReto, llavePorId, llavesDe, usarLlave, usuarioDe, type NuevaLlave } from './cuentas.ts';
import { DOMAIN, SITE_NAME } from '../src/lib/sitio.ts';

const ORIGENES = (process.env.CUENTA_ORIGEN ?? `https://${DOMAIN}`).split(',');
const RP_ID = new URL(ORIGENES[0]).hostname;

const seleccion = { residentKey: 'required', userVerification: 'required' } as const;

/** El reto que dice haber firmado el navegador (luego se comprueba que es uno nuestro y la firma) */
function retoDe(respuesta: unknown): string | null {
  try {
    const { clientDataJSON } = (respuesta as { response: { clientDataJSON: string } }).response;
    const { challenge } = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8'));
    return typeof challenge === 'string' ? challenge : null;
  } catch {
    return null;
  }
}

async function opcionesLlave(usuario: string, nombre: string | null, excluir: { id: string; transports: string[] }[] = []) {
  return generateRegistrationOptions({
    rpName: SITE_NAME,
    rpID: RP_ID,
    userID: new Uint8Array(Buffer.from(usuario, 'base64url')),
    userName: nombre ?? `Mi cuenta de ${SITE_NAME}`,
    userDisplayName: nombre ?? '',
    attestationType: 'none',
    authenticatorSelection: seleccion,
    excludeCredentials: excluir,
  });
}

export async function opcionesCrear(db: DatabaseSync, nombre: string | null) {
  const usuario = randomBytes(16).toString('base64url');
  const opciones = await opcionesLlave(usuario, nombre);
  guardarReto(db, opciones.challenge, 'crear', { usuario, nombre });
  return opciones;
}

export async function opcionesOtraLlave(db: DatabaseSync, cuenta: number) {
  const { usuario, nombre } = usuarioDe(db, cuenta);
  const opciones = await opcionesLlave(
    usuario, nombre, llavesDe(db, cuenta).map((l) => ({ id: l.id, transports: l.transportes })),
  );
  guardarReto(db, opciones.challenge, 'llave', { cuenta });
  return opciones;
}

/** La passkey recién creada y lo que se guardó con su reto; null si algo no cuadra */
export async function comprobarNueva<T>(
  db: DatabaseSync,
  respuesta: unknown,
  tipo: 'crear' | 'llave',
): Promise<{ llave: NuevaLlave; datos: T } | null> {
  const reto = retoDe(respuesta);
  const datos = reto && gastarReto<T>(db, reto, tipo);
  if (!reto || !datos) return null;
  try {
    const r = await verifyRegistrationResponse({
      response: respuesta as Parameters<typeof verifyRegistrationResponse>[0]['response'],
      expectedChallenge: reto,
      expectedOrigin: ORIGENES,
      expectedRPID: RP_ID,
    });
    if (!r.verified) return null;
    const { id, publicKey, counter, transports } = r.registrationInfo.credential;
    return {
      llave: { id, publica: publicKey, contador: counter, transportes: (transports ?? []).map(String).slice(0, 8) },
      datos,
    };
  } catch (err) {
    console.error('Passkey nueva rechazada:', (err as Error).message);
    return null;
  }
}

export async function opcionesEntrar(db: DatabaseSync) {
  // Sin lista de llaves: el dispositivo enseña las que tiene de esta web, y nadie tiene que decir quién es
  const opciones = await generateAuthenticationOptions({ rpID: RP_ID, userVerification: 'required' });
  guardarReto(db, opciones.challenge, 'entrar');
  return opciones;
}

/** De qué cuenta es la passkey que ha firmado; null si no vale */
export async function comprobarEntrada(db: DatabaseSync, respuesta: unknown): Promise<number | null> {
  const reto = retoDe(respuesta);
  if (!reto || !gastarReto(db, reto, 'entrar')) return null;
  const id = (respuesta as { id?: unknown }).id;
  const llave = typeof id === 'string' ? llavePorId(db, id) : null;
  if (!llave) return null;
  try {
    const r = await verifyAuthenticationResponse({
      response: respuesta as Parameters<typeof verifyAuthenticationResponse>[0]['response'],
      expectedChallenge: reto,
      expectedOrigin: ORIGENES,
      expectedRPID: RP_ID,
      credential: {
        id: llave.id,
        publicKey: new Uint8Array(llave.publica),
        counter: llave.contador,
        transports: llave.transportes as never,
      },
    });
    if (!r.verified) return null;
    usarLlave(db, llave.id, r.authenticationInfo.newCounter);
    return llave.cuenta;
  } catch (err) {
    console.error('Entrada con passkey rechazada:', (err as Error).message);
    return null;
  }
}
