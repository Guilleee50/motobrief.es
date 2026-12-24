import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_PATH } from '../src/lib/api.ts';
import { OPEN_METEO_ORIGIN, openMeteoPath } from '../src/lib/sources/open-meteo.ts';
import { openMeteoRutasPath, puntosDe, RUTAS_API, rutasApi, ZONAS_RUTAS } from '../src/lib/rutas.ts';
import { GASOLINERAS_API } from '../src/lib/gasolineras.ts';
import { ZONAS_AREA, ZONES, zoneApiPath } from '../src/lib/zones.ts';
import { conLoGenerado } from '../tools/generar-nginx.ts';

const nginx = readFileSync(new URL('../deploy/nginx.conf', import.meta.url), 'utf8');
/** Lo común de las dos locations de la previsión */
const prevision = readFileSync(new URL('../deploy/prevision.conf', import.meta.url), 'utf8');

test('nginx: cada zona hace la misma consulta a Open-Meteo que el código, y solo esas', () => {
  const host = new URL(OPEN_METEO_ORIGIN).host;
  for (const t of [`set $openmeteo ${host};`, 'proxy_pass https://$openmeteo$openmeteo_path;', 'proxy_pass_request_headers off;']) assert.ok(prevision.includes(t), t);
  assert.ok(prevision.includes('if ($openmeteo_path = "") { return 404; }'), 'una zona desconocida tiene que dar 404');
  assert.ok(prevision.includes('proxy_cache_key $uri;'), 'una caché por zona');
  assert.equal(nginx.match(/include \/etc\/nginx\/prevision\.conf;/g)?.length, 2);
  assert.ok(readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8').includes('COPY deploy/prevision.conf /etc/nginx/prevision.conf'));

  const map = nginx.match(/map \$uri \$openmeteo_path \{([^}]*)\}/);
  assert.ok(map, 'falta el map $openmeteo_path');
  const entries = [...map[1].matchAll(/^\s*(\S+)\s+"([^"]*)";$/gm)].map((m) => [m[1], m[2]]);
  const expected = [['default', ''], ...ZONES.map((z) => [zoneApiPath(z), openMeteoPath(z)]), ...ZONAS_RUTAS.map((z) => [rutasApi(z.id), openMeteoRutasPath(z.id)])];
  assert.deepEqual(entries, expected, 'el map de deploy/nginx.conf no coincide con ZONES y openMeteoPath(): node tools/generar-nginx.ts');
  assert.equal(zoneApiPath(ZONES[0]), API_PATH, 'Barcelona sigue en /api/lluvia');
  for (const z of ZONES) assert.match(zoneApiPath(z), /^\/api\/lluvia(\/[a-z-]+)?$/, `${z.id}: la location no la cubriría`);
  assert.equal(conLoGenerado(nginx), nginx, 'falta node tools/generar-nginx.ts');
});

test('nginx: con las cachés de cada zona no se llega a las 10.000 consultas al día de Open-Meteo', () => {
  const bloques = [...nginx.matchAll(/\n    location ~ (\S+) \{\n        include \/etc\/nginx\/prevision\.conf;([\s\S]*?)\n    \}\n/g)];
  assert.equal(bloques.length, 2);
  // nginx usa la primera expresión que casa
  const minutos = (ruta: string) => Number(bloques.find((b) => new RegExp(b[1]).test(ruta))![2].match(/proxy_cache_valid 200 (\d+)m;/)![1]);
  const alDia = (ruta: string) => 1440 / minutos(ruta);
  for (const z of ZONAS_AREA) assert.equal(minutos(zoneApiPath(z)), 15, z.id);
  assert.equal(minutos(RUTAS_API), 15);
  assert.equal(minutos('/api/lluvia/sevilla'), 60);
  assert.equal(minutos('/api/rutas/norte'), 60);
  const rutas = ZONAS_RUTAS.reduce((n, z) => n + puntosDe(z.id).length * alDia(rutasApi(z.id)), 0);
  const total = ZONES.reduce((n, z) => n + alDia(zoneApiPath(z)), rutas);
  assert.equal(total, 6912, 'si cambia, corregir el comentario de deploy/nginx.conf y el README');
  assert.ok(total < 8000, 'y dejar sitio para los reintentos y la vista previa');
});

test('nginx: la ubicación, solo para nuestra página', () => {
  assert.ok(nginx.includes('Permissions-Policy "camera=(), microphone=(), geolocation=(self)"'));
});

test('nginx: los precios de las gasolineras, sin pasar nada del visitante', () => {
  const b = nginx.match(/location ~ \^\/api\/\(gasolineras\(\/\[0-9\]\[0-9\]\)\?\)\$ \{([\s\S]*?)\n    \}/);
  assert.ok(b, 'falta la location de /api/gasolineras');
  for (const x of ['limit_except GET { deny all; }', 'set $gasolineras motobrief-gasolineras:8081;', 'proxy_pass http://$gasolineras/$1;', 'proxy_pass_request_headers off;', 'proxy_pass_request_body off;', 'proxy_cache_key $uri;']) {
    assert.ok(b[1].includes(x), x);
  }
  assert.equal(GASOLINERAS_API, '/api/gasolineras');
});

test('nginx: www.diademoto.com y www.motobrief.es redirigen al dominio principal', () => {
  assert.ok(
    /server_name www\.diademoto\.com www\.motobrief\.es;\s+server_tokens off;\s+return 301 https:\/\/diademoto\.com\$request_uri;/.test(nginx),
  );
  assert.ok(prevision.includes('proxy_set_header User-Agent "diademoto.com";'), 'Open-Meteo ve el nombre nuevo');
  assert.ok(nginx.includes('listen 8080 default_server;'), 'el server principal debe ser el default_server');
});

test('nginx: el manifest se sirve como application/manifest+json', () => {
  assert.ok(/location = \/manifest\.webmanifest \{\s+default_type application\/manifest\+json;/.test(nginx));
});

test('nginx: /beta solo con sesión de probador, y a la API solo le llegan sus rutas', () => {
  const beta = nginx.match(/location \/beta \{([^}]*)\}/);
  assert.ok(beta, 'falta "location /beta" (prefijo: cubre también /beta/ y /beta/index.html)');
  assert.ok(beta[1].includes('auth_request /_beta_auth;'));
  assert.ok(beta[1].includes('error_page 401 @solo_invitados;'));
  assert.ok(beta[1].includes('error_page 500 502 503 504 =503 @no_disponible;'), 'API caída: página propia');
  // Lo que se sirve en lugar de /beta no se puede quedar en la caché del navegador como /beta
  for (const name of ['solo_invitados', 'no_disponible']) {
    const block = nginx.match(new RegExp(`location @${name} \\{([^}]*)\\}`));
    assert.ok(block?.[1].includes('add_header Cache-Control "no-store" always;'), `@${name} sin no-store`);
  }
  // Ida y vuelta, pública desde la 0.30.0: los enlaces de probadores siguen valiendo
  assert.ok(/location ~ \^\/beta\/ida-y-vuelta\/\?\$ \{\s+return 301 \/ida-y-vuelta\$is_args\$args;/.test(nginx));
  assert.ok(/location = \/_beta_auth \{\s+internal;/.test(nginx), '/_beta_auth tiene que ser internal');
  // Las únicas locations que llegan a la API
  const toApi = nginx
    .split(/\n\s*location /)
    .slice(1)
    .filter((block) => block.includes('proxy_pass http://$api'))
    // La primera línea sin la llave del final (las regex con {n} van entre comillas)
    .map((block) => block.split('\n')[0].replace(/\s*\{$/, '').trim());
  assert.deepEqual(toApi, [
    '= /api/beta/aceptar',
    '= /api/beta/app',
    '= /api/beta/mudanza',
    '= /api/beta/mudanza/aceptar',
    '= /api/beta/yo',
    '= /api/beta/avisos',
    '= /api/beta/avisos/quitar',
    '= /api/beta/avisos/prueba',
    '= /api/beta/resumen',
    '= /api/beta/resumen/quitar',
    '= /api/beta/resumen/prueba',
    '= /api/beta/mantenimiento',
    '= /api/beta/mantenimiento/quitar',
    '= /api/beta/mantenimiento/prueba',
    '~ ^/api/cuenta(/(datos|descargar|salir|dispositivo/cerrar))?$',
    '~ ^/api/cuenta/(crear|crear/opciones|entrar|entrar/opciones|entrar/codigo|entrar/correo|codigo|correo|correo/confirmar|correo/quitar|recuperacion|llave|llave/opciones|llave/quitar|borrar)$',
    '= /api/quedadas',
    '~ "^/api/quedadas/[ABCDEFGHJKMNPQRSTVWXYZ2-9]{10}$"',
    '~ "^/api/beta/quedadas/[ABCDEFGHJKMNPQRSTVWXYZ2-9]{10}(/quitar)?$"',
    '= /_beta_auth',
  ]);
  // El enlace de invitación es una página estática: abrirlo (o su vista previa) no llega a la API
  assert.ok(/location \^~ \/i\/ \{[^}]*try_files \/invitacion\/index\.html =404;/.test(nginx));
  // Igual el de las quedadas: la página pide la quedada después
  assert.ok(/location \^~ \/q\/ \{[^}]*try_files \/quedada\/index\.html =404;/.test(nginx));
});

test('nginx: los códigos de quedada que deja pasar son los de la API', async () => {
  const { ALFABETO, LARGO_CODIGO } = await import('../src/lib/quedadas.ts');
  // La de verla y cambiarla, y la de «Avísame» (0.42.0)
  for (const re of [/location ~ "\^\/api\/quedadas\/\[([^\]]+)\]\{(\d+)\}\$"/, /location ~ "\^\/api\/beta\/quedadas\/\[([^\]]+)\]\{(\d+)\}\(\/quitar\)\?\$"/]) {
    const m = nginx.match(re);
    assert.ok(m, `falta la location ${re}`);
    const letras = m[1].replace('2-9', '23456789');
    assert.equal([...letras].sort().join(''), [...ALFABETO].sort().join(''));
    assert.equal(Number(m[2]), LARGO_CODIGO);
  }
});

test('nginx: las páginas se comprueban en cada visita (no se queda la versión vieja al publicar)', () => {
  assert.ok(/location \/ \{\s+add_header Cache-Control "no-cache";/.test(nginx));
});

test('nginx: el service worker se sirve sin caché', () => {
  assert.ok(/location = \/sw\.js \{\s+add_header Cache-Control "no-cache";/.test(nginx));
});

test('nginx: los logs no guardan el código de los enlaces de invitación', () => {
  assert.ok(/map \$request_uri \$log_peticion \{[^}]*"~\^\/i\/" "\/i\/\[oculto\]";/.test(nginx), 'falta ocultar /i/<código> en la URL');
  assert.ok(/map \$http_referer \$log_referer \{[^}]*\/i\/\[oculto\]";/.test(nginx), 'falta ocultar /i/<código> en el referer');
  // Todos los server usan ese formato (si no, nginx usa "main", con la URL completa)
  const servers = nginx.split(/^server \{/m).length - 1;
  const logs = nginx.match(/^\s+access_log \/var\/log\/nginx\/access\.log sin_invitaciones;$/gm) ?? [];
  assert.equal(logs.length, servers, 'cada server tiene que llevar access_log ... sin_invitaciones');
  assert.ok(!/\$request\b(?!_)/.test(nginx.match(/log_format sin_invitaciones[^;]*;/)?.[0] ?? '$request'), 'el formato no puede usar $request');
});
