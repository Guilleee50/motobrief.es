/**
 * Rutas de las cuentas (/api/cuenta...), que server.ts pasa aquí. Los POST, solo desde la propia
 * web y con JSON (readJson). Con sesión de cuenta (cookie), salvo crear y entrar.
 *
 *   GET  /api/cuenta                     {nombre, creada, dispositivos, llaves}; 401 sin sesión
 *   POST /api/cuenta/crear/opciones      {nombre} -> reto para la passkey; 403 si hoy ya van muchas (de esa conexión o en total)
 *   POST /api/cuenta/crear               {respuesta} -> sesión y {recuperacion}
 *   POST /api/cuenta/entrar/opciones     -> reto
 *   POST /api/cuenta/entrar              {respuesta} -> sesión; 404 si esa passkey no es de ninguna cuenta
 *   POST /api/cuenta/entrar/codigo       {codigo}: de otro dispositivo o de recuperación -> sesión y {recuperacion}
 *   POST /api/cuenta/entrar/correo       {correo}: manda un código si es de una cuenta; siempre 200, lo sea o no
 *   POST /api/cuenta/correo              {correo}: manda un código para confirmarlo; 409 si ya van muchos hoy
 *   POST /api/cuenta/correo/confirmar    {codigo}; 404 si no vale
 *   POST /api/cuenta/correo/quitar
 *   POST /api/cuenta/codigo              -> {codigo, caduca} para otro dispositivo
 *   POST /api/cuenta/recuperacion        -> {recuperacion} nueva
 *   POST /api/cuenta/llave/opciones, /api/cuenta/llave   otra passkey en la misma cuenta
 *   POST /api/cuenta/llave/quitar        {id}; 409 si es la última
 *   POST /api/cuenta/datos               {cambios: {clave: {valor, hace}}} -> {ajustes}
 *   GET  /api/cuenta/descargar           todo lo que hay de la cuenta
 *   POST /api/cuenta/dispositivo/cerrar  {id}
 *   POST /api/cuenta/salir, /api/cuenta/borrar
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import * as c from './cuentas.ts';
import * as passkeys from './passkeys.ts';
import { conexion, type Topes } from './topes.ts';
import { readCookie, readJson, send } from './http.ts';
import { CUENTA_COOKIE, CUENTA_MARCA } from '../src/lib/cuenta.ts';

const DURA = 365 * 24 * 3600;
/** La respuesta de una passkey son 1-3 KB; todos los ajustes, con el historial de las motos, unos 40 como mucho */
const MAX = 12 * 1024;
const MAX_DATOS = 96 * 1024;

/** La sesión (HttpOnly) y una marca sin valor secreto, para que la página sepa que hay cuenta */
const conSesion = (token: string) => ({
  'Set-Cookie': [
    `${CUENTA_COOKIE}=${token}; Path=/; Max-Age=${DURA}; HttpOnly; Secure; SameSite=Lax`,
    `${CUENTA_MARCA}=1; Path=/; Max-Age=${DURA}; Secure; SameSite=Lax`,
  ],
});
const sinSesion = {
  'Set-Cookie': [
    `${CUENTA_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    `${CUENTA_MARCA}=; Path=/; Max-Age=0; Secure; SameSite=Lax`,
  ],
};

export async function rutaCuenta(db: DatabaseSync, topes: Topes, req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const token = readCookie(req.headers.cookie, CUENTA_COOKIE);
  const ruta = `${req.method} ${path.slice('/api/cuenta'.length)}`;
  const dispositivo = c.aparato(req.headers['user-agent']);
  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    const data = await readJson(req, ruta === 'POST /datos' ? MAX_DATOS : MAX);
    if (!data) return send(res, 400, {});
    body = data;
  }
  const sesion = c.sesionDe(db, token);
  // La pone Cloudflare; a nginx no se llega por otro camino
  const desde = conexion(req.headers['cf-connecting-ip']);
  const sinAltas = () => {
    const motivo = topes.altas.lleno(desde) ? 'una conexión' : c.cuentasLlenas(db) ? 'en total' : null;
    if (motivo) console.warn(`Tope de cuentas nuevas: ${motivo}`);
    return Boolean(motivo);
  };

  switch (ruta) {
    case 'POST /crear/opciones': {
      if (sesion) return send(res, 409, {});
      if (sinAltas()) return send(res, 403, {});
      const nombre = String(body.nombre ?? '').trim().replace(/\s+/g, ' ');
      if (nombre && !c.NOMBRE_RE.test(nombre)) return send(res, 400, {});
      return send(res, 200, await passkeys.opcionesCrear(db, nombre || null));
    }
    case 'POST /crear': {
      if (sesion) return send(res, 409, {});
      if (sinAltas()) return send(res, 403, {});
      const nueva = await passkeys.comprobarNueva<{ usuario: string; nombre: string | null }>(db, body.respuesta, 'crear');
      if (!nueva || c.llavePorId(db, nueva.llave.id)) return send(res, 400, {});
      topes.altas.apuntar(desde);
      const { token: t, recuperacion } = c.crearCuenta(db, { ...nueva.datos, llave: nueva.llave, dispositivo });
      return send(res, 200, { recuperacion }, conSesion(t));
    }
    case 'POST /entrar/opciones':
      return send(res, 200, await passkeys.opcionesEntrar(db));
    case 'POST /entrar': {
      const cuenta = await passkeys.comprobarEntrada(db, body.respuesta);
      if (cuenta === null) return send(res, 404, {});
      // Entrar otra vez en el mismo navegador no deja la sesión de antes colgada
      if (sesion) c.cerrarSesion(db, sesion.cuenta, sesion.id);
      return send(res, 200, {}, conSesion(c.abrirSesion(db, cuenta, dispositivo)));
    }
    case 'POST /entrar/codigo': {
      const r = c.entrarConCodigo(db, String(body.codigo ?? '').slice(0, 40), dispositivo);
      if (!r) return send(res, 404, {});
      if (sesion) c.cerrarSesion(db, sesion.cuenta, sesion.id);
      return send(res, 200, { recuperacion: r.recuperacion }, conSesion(r.token));
    }
  }

  if (ruta === 'POST /entrar/correo') {
    const correo = c.leerCorreo(body.correo);
    if (!correo) return send(res, 400, {});
    if (c.correosAgotados(db, 'recuperar')) return send(res, 409, {});
    c.recuperarPorCorreo(db, correo);
    return send(res, 200, {});
  }

  // Lo demás, con sesión. Si se cerró desde otro dispositivo, fuera también las cookies
  if (!sesion || !token) return send(res, 401, {}, token ? sinSesion : {});

  switch (ruta) {
    case 'GET ':
      return send(res, 200, c.verCuenta(db, sesion));
    case 'POST /datos': {
      const cambios = c.leerCambios(body.cambios ?? {});
      if (!cambios) return send(res, 400, {});
      // Renueva la cookie: quien la usa no tiene que volver a entrar cada año
      return send(res, 200, { ajustes: c.sincronizar(db, sesion.cuenta, cambios) }, conSesion(token));
    }
    case 'GET /descargar':
      return send(res, 200, c.exportarCuenta(db, sesion), {
        'Content-Disposition': 'attachment; filename="mi-cuenta-diademoto.json"',
      });
    case 'POST /codigo':
      return send(res, 200, c.crearCodigo(db, sesion.cuenta));
    case 'POST /correo': {
      const correo = c.leerCorreo(body.correo);
      if (!correo) return send(res, 400, {});
      const lleno = topes.correosConexion.lleno(desde) || topes.correosDireccion.lleno(correo) || c.correosAgotados(db, 'confirmar');
      if (lleno || !c.ponerCorreo(db, sesion.cuenta, correo)) return send(res, 409, {});
      topes.correosConexion.apuntar(desde);
      topes.correosDireccion.apuntar(correo);
      return send(res, 200, {});
    }
    case 'POST /correo/confirmar':
      return send(res, c.confirmarCorreo(db, sesion.cuenta, String(body.codigo ?? '').slice(0, 40)) ? 200 : 404, {});
    case 'POST /correo/quitar':
      c.quitarCorreo(db, sesion.cuenta);
      return send(res, 200, {});
    case 'POST /recuperacion':
      return send(res, 200, { recuperacion: c.nuevaRecuperacion(db, sesion.cuenta) });
    case 'POST /llave/opciones':
      if (c.llavesDe(db, sesion.cuenta).length >= c.MAX_LLAVES) return send(res, 409, {});
      return send(res, 200, await passkeys.opcionesOtraLlave(db, sesion.cuenta));
    case 'POST /llave': {
      const nueva = await passkeys.comprobarNueva<{ cuenta: number }>(db, body.respuesta, 'llave');
      if (!nueva || nueva.datos.cuenta !== sesion.cuenta || c.llavePorId(db, nueva.llave.id)) return send(res, 400, {});
      c.guardarLlave(db, sesion.cuenta, nueva.llave, dispositivo);
      return send(res, 200, {});
    }
    case 'POST /llave/quitar': {
      const r = c.quitarLlave(db, sesion.cuenta, String(body.id ?? ''));
      return send(res, r === 'quitada' ? 200 : r === 'ultima' ? 409 : 404, {});
    }
    case 'POST /dispositivo/cerrar':
      return send(res, c.cerrarSesion(db, sesion.cuenta, Number(body.id) || 0) ? 200 : 404, {});
    case 'POST /salir':
      c.cerrarSesion(db, sesion.cuenta, sesion.id);
      return send(res, 200, {}, sinSesion);
    case 'POST /borrar':
      c.borrarCuenta(db, sesion.cuenta);
      return send(res, 200, {}, sinSesion);
  }
  return send(res, 404);
}
