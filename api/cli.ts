/**
 * Gestión de invitaciones desde el servidor (dentro del contenedor motobrief-api):
 *
 *   node cli.ts crear <nombre>   nueva invitación; enseña el enlace (solo esta vez)
 *   node cli.ts lista            invitaciones, dispositivos usados, avisos, resumen y última visita
 *   node cli.ts revocar <nº>     anula la invitación y cierra sus sesiones
 *   node cli.ts app-liberar <nº> deja pedir otro código para la app (cambio de móvil)
 *
 * En el servidor hay un atajo: ~/homelab/motobrief/invitar.sh (repo homelab).
 */
import { MAX_DEVICES, alertCounts, createInvitation, freeApp, listInvitations, openDb, revoke, summaryCounts } from './db.ts';

const SITE = 'https://diademoto.com';
const db = openDb(process.env.MOTOBRIEF_DB ?? '/data/motobrief.db');
const [cmd, ...args] = process.argv.slice(2);

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

switch (cmd) {
  case 'crear': {
    const nombre = args.join(' ');
    if (!nombre) fail('Uso: crear <nombre de pila>');
    try {
      const { numero, codigo } = createInvitation(db, nombre);
      console.log(`Invitación nº ${numero} para ${nombre.trim()}:\n\n  ${SITE}/i/${codigo}\n`);
      console.log(`Vale para ${MAX_DEVICES} dispositivos. Guárdalo ahora: no se puede volver a ver.`);
    } catch (err) {
      fail((err as Error).message);
    }
    break;
  }
  case 'lista': {
    const rows = listInvitations(db);
    const alerts = alertCounts(db);
    const summaries = summaryCounts(db);
    if (rows.length === 0) console.log('Todavía no hay invitaciones.');
    for (const r of rows) {
      const estado = r.revocada ? `revocada el ${r.revocada.slice(0, 10)}` : `${r.dispositivos}/${MAX_DEVICES} dispositivos`;
      const visita = r.ultima_visita ? `última visita ${r.ultima_visita}` : 'sin usar';
      const app = r.app ? `app ${r.app.slice(0, 10)}` : 'sin app';
      const avisos = alerts.get(r.numero) ? `avisos en ${alerts.get(r.numero)}` : 'sin avisos';
      const resumen = summaries.get(r.numero) ? `resumen en ${summaries.get(r.numero)}` : 'sin resumen';
      console.log(
        `nº ${String(r.numero).padStart(3)}  ${r.nombre.padEnd(16)} creada ${r.creada.slice(0, 10)}  ${estado}` +
          (r.revocada ? '' : `  ${app}  ${avisos}  ${resumen}  ${visita}`),
      );
    }
    break;
  }
  case 'revocar': {
    const numero = Number(args[0]);
    if (!Number.isInteger(numero) || numero < 1) fail('Uso: revocar <nº de invitación>');
    console.log(revoke(db, numero) ? `Invitación nº ${numero} revocada.` : `No hay ninguna invitación nº ${numero} activa.`);
    break;
  }
  case 'app-liberar': {
    const numero = Number(args[0]);
    if (!Number.isInteger(numero) || numero < 1) fail('Uso: app-liberar <nº de invitación>');
    console.log(
      freeApp(db, numero)
        ? `Invitación nº ${numero}: ya puede pedir otro código para la app (si no le quedan dispositivos, revoca y crea otra).`
        : `La invitación nº ${numero} no tenía app vinculada.`,
    );
    break;
  }
  default:
    fail('Uso: crear <nombre> | lista | revocar <nº> | app-liberar <nº>');
}
db.close();
