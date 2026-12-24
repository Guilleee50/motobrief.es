/**
 * Escribe en deploy/nginx.conf la consulta a Open-Meteo de cada zona (el map $openmeteo_path) y qué zonas
 * llevan la caché corta. Lanzarlo al cambiar las zonas, openMeteoPath() o las rutas:
 *     node tools/generar-nginx.ts
 * tests/deploy.test.ts falla si no se ha hecho.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { openMeteoRutasPath, RUTAS_API, rutasApi, ZONAS_RUTAS } from '../src/lib/rutas.ts';
import { openMeteoPath } from '../src/lib/sources/open-meteo.ts';
import { DEFAULT_ZONE, ZONAS_AREA, ZONES, zoneApiPath } from '../src/lib/zones.ts';

const INICIO = '# --- Generado por tools/generar-nginx.ts: no editar a mano hasta «fin de lo generado» ---\n';
const FIN = '# --- fin de lo generado ---\n';

export function generado(): string {
  const filas: [string, string][] = [...ZONES.map((z): [string, string] => [zoneApiPath(z), openMeteoPath(z)]), ...ZONAS_RUTAS.map((z): [string, string] => [rutasApi(z.id), openMeteoRutasPath(z.id)])];
  const ancho = Math.max(...filas.map(([r]) => r.length));
  return `# Previsión de cada zona: su dirección -> la consulta fija a Open-Meteo (openMeteoPath() para cada zona de
# src/lib/zones.ts). Una zona que no esté aquí da 404. ${RUTAS_API} y ${RUTAS_API}/<zona>: los puntos de
# Ruta del finde (src/lib/rutas.ts). Lo que pida el visitante nunca llega a Open-Meteo.
map_hash_bucket_size 128;
map $uri $openmeteo_path {
    ${'default'.padEnd(ancho)} "";
${filas.map(([ruta, consulta]) => `    ${ruta.padEnd(ancho)} "${consulta}";`).join('\n')}
}
`;
}

/** Barcelona, sus alrededores y las rutas de Cataluña: la location con 15 minutos de caché */
export const corta = () => `location ~ ^/api/(lluvia(/(${ZONAS_AREA.filter((z) => z !== DEFAULT_ZONE).map((z) => z.id).join('|')}))?|rutas)$ {`;

export function conLoGenerado(nginx: string): string {
  const [a, b] = [nginx.indexOf(INICIO), nginx.indexOf(FIN)];
  if (a < 0 || b < a) throw new Error('Faltan las marcas de lo generado en deploy/nginx.conf');
  return (nginx.slice(0, a + INICIO.length) + generado() + nginx.slice(b)).replace(/location ~ (\$prevision_15m|\^\/api\/\(lluvia\(.*rutas\)\$) \{/, () => corta());
}

if (import.meta.main) {
  const archivo = new URL('../deploy/nginx.conf', import.meta.url);
  writeFileSync(archivo, conLoGenerado(readFileSync(archivo, 'utf8')));
  console.log(`${ZONES.length} zonas en deploy/nginx.conf`);
}
