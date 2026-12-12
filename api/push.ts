/**
 * Web Push sin dependencias (node:crypto): cifrado del mensaje (RFC 8291, aes128gcm) y
 * autenticación del servidor ante el servicio de push (VAPID, RFC 8292).
 *
 * El navegador, al suscribirse, da un endpoint (URL del servicio de push de su fabricante) y
 * dos claves: p256dh (pública, del navegador) y auth (secreto compartido). El mensaje va
 * cifrado para ese navegador: el servicio de push (Apple, Google...) no puede leerlo.
 */
import { createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, createCipheriv, sign } from 'node:crypto';

/**
 * Servicios de push a los que se envía. El endpoint lo manda el navegador (dato del usuario):
 * sin esta lista, alguien podría usar el servidor para hacer peticiones a cualquier sitio.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge en Android, Samsung...
  /^web\.push\.apple\.com$/, // Safari (iPhone con la app instalada, Mac)
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge en Windows
];

export function allowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && !url.username && !url.password && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

const b64 = (buf: Uint8Array) => Buffer.from(buf).toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url');

/** Claves del navegador, si tienen la forma correcta (p256dh: punto P-256 sin comprimir; auth: 16 bytes) */
export function validKeys(p256dh: unknown, auth: unknown): boolean {
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return false;
  if (!/^[A-Za-z0-9_-]+$/.test(p256dh) || !/^[A-Za-z0-9_-]+$/.test(auth)) return false;
  const key = unb64(p256dh);
  return key.length === 65 && key[0] === 4 && unb64(auth).length === 16;
}

/** Tamaño de registro (RFC 8188): el mensaje cabe en uno */
const RECORD_SIZE = 4096;

/**
 * Cifra `plaintext` para un navegador (RFC 8291). `ephemeral` y `salt` solo se pasan en los
 * tests (vector del apéndice A del RFC); normalmente son aleatorios en cada mensaje.
 */
export function encrypt(
  plaintext: Buffer,
  p256dh: string,
  auth: string,
  ephemeral?: { privateKey: Buffer },
  salt: Buffer = randomBytes(16),
): Buffer {
  const uaPublic = unb64(p256dh);
  const ecdh = createECDH('prime256v1');
  if (ephemeral) ecdh.setPrivateKey(ephemeral.privateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, unb64(auth), keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  if (plaintext.length + 1 + 16 > RECORD_SIZE - 86) throw new Error('Mensaje demasiado largo');
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  // Un solo registro: el contenido y el delimitador 0x02 (último registro), sin relleno
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

/** Par de claves VAPID nuevo: la privada en JWK (se guarda) y la pública en base64url (la usa el navegador) */
export function generateVapidKeys(): { privateJwk: string; publicKey: string } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = privateKey.export({ format: 'jwk' });
  return { privateJwk: JSON.stringify(jwk), publicKey: vapidPublicKey(JSON.stringify(jwk)) };
}

/** Clave pública VAPID (punto sin comprimir, base64url) a partir de la privada en JWK */
export function vapidPublicKey(privateJwk: string): string {
  const { x, y } = JSON.parse(privateJwk) as { x: string; y: string };
  return b64(Buffer.concat([Buffer.from([4]), unb64(x), unb64(y)]));
}

/** Quién envía (lo pide el estándar para que el servicio de push pueda contactar) */
export const VAPID_SUBJECT = 'https://diademoto.com';

/** Cabecera Authorization VAPID para un endpoint: JWT ES256 válido 12 h para su origen */
export function vapidAuthorization(endpoint: string, privateJwk: string, now = Date.now()): string {
  const header = b64(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(
    Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: VAPID_SUBJECT })),
  );
  const key = createPrivateKey({ key: JSON.parse(privateJwk), format: 'jwk' });
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64(signature)}, k=${vapidPublicKey(privateJwk)}`;
}

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Resultado de un envío: ok, la suscripción ya no existe (borrarla) o error (reintentar otro día) */
export type PushResult = 'ok' | 'gone' | 'error';

/**
 * Envía un mensaje. `ttlSeconds`: cuánto puede esperar el servicio de push si el móvil está
 * apagado o sin red (pasado ese tiempo, el aviso ya no sirve y se descarta).
 */
export async function sendPush(
  sub: Subscription,
  payload: unknown,
  privateJwk: string,
  ttlSeconds: number,
): Promise<{ result: PushResult; status: number }> {
  if (!allowedEndpoint(sub.endpoint)) return { result: 'gone', status: 0 };
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: vapidAuthorization(sub.endpoint, privateJwk),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(Math.max(0, Math.round(ttlSeconds))),
      Urgency: 'high',
    },
    body: new Uint8Array(encrypt(Buffer.from(JSON.stringify(payload)), sub.p256dh, sub.auth)),
  });
  await res.body?.cancel();
  if (res.ok) return { result: 'ok', status: res.status };
  // 404/410: el navegador anuló la suscripción (desinstalada, permisos quitados...)
  if (res.status === 404 || res.status === 410) return { result: 'gone', status: res.status };
  return { result: 'error', status: res.status };
}
