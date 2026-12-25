// Service worker de diademoto: la portada, la lluvia, Ida y vuelta, Tráfico, Qué me pongo, Ruta del finde, Gasolineras, Quedadas y la última previsión, también sin conexión.
//
// - Páginas de SHELLS (la portada /, la lluvia, Ida y vuelta, Tráfico, Qué me pongo, Ruta del finde, Gasolineras y Quedadas, cada una aparte) y previsión
//   (/api/lluvia y /api/lluvia/<zona>, cada una aparte): primero la red. Si no hay conexión,
//   falla o tarda más de NETWORK_TIMEOUT_MS, lo último guardado. Con red, se guarda lo nuevo.
//   /lluvia enseña la última zona elegida (ver src/lib/zones.ts), así que funciona sin conexión
//   con la zona de cada uno.
// - /_astro/: los archivos de las páginas guardadas (CSS, JS, fuentes; llevan hash).
//   Los mapas de Ruta del finde pesan: no se bajan al guardar la página, solo queda guardado el que se ha visto.
// - EXTRAS (logo, manifest, icono): de la caché si están; se renuevan al guardar una página.
// - Todo lo demás pasa sin tocar. En especial, nada de probadores (/beta, /i/, /api/beta):
//   nginx lo sirve con no-store y una invitación revocada no debe seguir viéndose.
//
// Avisos (probadores, api/avisos.ts): el evento push trae {title, body, url, tag} cifrado para
// este navegador; se enseña la notificación y, al tocarla, se abre `url` (solo de esta web).
//
// La previsión guardada lleva la cabecera SAVED_HEADER con el momento en que llegó del
// servidor: la página la usa para avisar de que es de antes (ver src/lib/api.ts).
// Al cambiar este archivo, el navegador instala la versión nueva en la siguiente visita.

// motobrief-2 (0.21.0): la portada deja de ser la lluvia, que va a /lluvia. Al activarse, borra la
// caché anterior. La 0.22.0 no la cambia: la portada nueva sustituye a la guardada al llegar entera
const CACHE = 'motobrief-2';
const SHELL = '/';
const SHELLS = [SHELL, '/lluvia', '/ida-y-vuelta', '/trafico', '/que-me-pongo', '/ruta-del-finde', '/gasolineras', '/quedadas'];
const API = '/api/lluvia';
/** La previsión de Barcelona (API) y la de cada zona (API/<zona>), la de Ruta del finde (/api/rutas y /api/rutas/<zona>), los avisos de la carretera (/api/trafico/rutas y /api/trafico/<NN>), los precios de cada provincia (/api/gasolineras/<NN>) y los caminos entre sus ciudades (/caminos/<NN>.json) */
const API_RE = /^\/api\/(lluvia(\/[a-z-]+)?|rutas(\/[a-z]+)?|trafico\/(rutas|\d\d)|gasolineras(\/\d\d)?)$|^\/caminos\/\d\d\.json$/;
/** Mapas de Ruta del finde (src/assets/rutas): <ruta>-claro y <ruta>-oscuro, y los generales */
const MAPA_RE = /^\/_astro\/[a-z-]+-(claro|oscuro)\.[\w-]+\.webp$/;
const SAVED_HEADER = 'X-Motobrief-Guardada';
const NETWORK_TIMEOUT_MS = 5000;
/** Archivos fuera de /_astro/ que usan las páginas guardadas: sin ellos, el logo de la cabecera sale roto (en Navidad, el del gorro) y la portada no sabe la hora del día antes de pintar (portada.js) */
const EXTRAS = ['/favicon.svg', '/favicon-navidad.svg', '/manifest.webmanifest', '/icon-192.png', '/portada.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all(
      SHELLS.map((path) =>
        fetch(path, { cache: 'no-cache' })
          .then((res) => (res.ok ? saveShell(res, path) : undefined))
          // Sin red al instalar: se guardará en la próxima visita con conexión
          .catch(() => {}),
      ),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && SHELLS.includes(url.pathname)) {
    event.respondWith(networkFirst(event, url.pathname, saveShell));
  } else if (API_RE.test(url.pathname)) {
    event.respondWith(networkFirst(event, url.pathname, saveForecast));
  } else if (MAPA_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(event, url.pathname));
  } else if (url.pathname.startsWith('/_astro/') || EXTRAS.includes(url.pathname)) {
    event.respondWith(caches.match(request, { ignoreSearch: true }).then((hit) => hit ?? fetch(request)));
  }
});

/** Lo guardado; si no está, la red, y se guarda para la próxima (la limpieza de saveShell borra los de versiones viejas) */
async function cacheFirst(event, key) {
  const hit = await caches.match(key);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) {
    const copy = res.clone();
    event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}));
  }
  return res;
}

/**
 * La red primero; lo guardado si la red falla, responde con error o tarda demasiado.
 * Si tarda y hay copia, se sirve la copia, pero la respuesta de la red se guarda al llegar.
 */
async function networkFirst(event, key, save) {
  // Las páginas, sin fiarse de la caché HTTP del navegador: si no, tras publicar sale la vieja
  const request = event.request.mode === 'navigate' ? new Request(event.request, { cache: 'no-cache' }) : event.request;
  const network = fetch(request).then((res) => {
    if (res.ok) event.waitUntil(save(res.clone(), key));
    return res;
  });
  event.waitUntil(network.catch(() => {}));
  let res;
  try {
    res = await Promise.race([network, timeout(NETWORK_TIMEOUT_MS)]);
    if (res.ok) return res;
  } catch {
    // Sin red o demasiado lenta
  }
  const cached = await caches.match(key);
  // Sin copia: la respuesta de la red, sea la que sea (o su error)
  return cached ?? res ?? network;
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

/** La previsión de una zona (`key`: su ruta), con el momento en que llegó */
async function saveForecast(res, key) {
  const headers = new Headers(res.headers);
  headers.set(SAVED_HEADER, String(Date.now()));
  const body = await res.blob();
  const cache = await caches.open(CACHE);
  await cache.put(key, new Response(body, { status: res.status, statusText: res.statusText, headers }));
}

/**
 * Una página de SHELLS (`key`: su ruta) y los archivos que usa: los /_astro/ del HTML y,
 * siguiendo los CSS y JS, los que piden ellos (fuentes, trozos de JS importados con "./x.js").
 * Si falta alguno no se guarda nada (mejor la copia anterior entera que una a medias). Los
 * archivos que ya no usa ninguna página guardada se borran (también los extras de versiones
 * anteriores), así la caché no crece con cada despliegue.
 *
 * De una en una: al instalar se guardan todas a la vez, y la limpieza de la que terminaba antes
 * borraba los archivos de otra que aún no había guardado su página (sin conexión, salía rota).
 */
let saving = Promise.resolve();
function saveShell(res, key) {
  const turn = saving.then(() => saveShellNow(res, key));
  saving = turn.catch(() => {});
  return turn;
}

async function saveShellNow(res, key) {
  const cache = await caches.open(CACHE);
  const files = new Map();
  const ok = await walkAssets(await res.clone().text(), key, async (path) => {
    if (MAPA_RE.test(path)) return '';
    const r = (await cache.match(path)) ?? (await fetch(path));
    if (!r.ok) return null;
    files.set(path, r);
    return isCode(path) ? r.clone().text() : '';
  });
  if (!ok) return;
  for (const [path, r] of files) await cache.put(path, r);
  // Los extras, si llegan (si no, sirve la copia anterior)
  for (const path of EXTRAS) {
    const r = await fetch(path).catch(() => null);
    if (r?.ok) await cache.put(path, r);
  }
  await cache.put(key, res);
  // Lo que usan todas las páginas guardadas (las otras, leídas de la caché)
  const used = new Set();
  for (const shell of SHELLS) {
    const page = await cache.match(shell);
    if (!page) continue;
    await walkAssets(await page.text(), shell, async (path) => {
      used.add(path);
      const r = isCode(path) ? await cache.match(path) : null;
      return r ? r.text() : '';
    });
  }
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (!used.has(path) && !SHELLS.includes(path) && !EXTRAS.includes(path) && !API_RE.test(path)) await cache.delete(req);
  }
}

/**
 * Recorre los /_astro/ que usa una página (HTML `text` en `from`): `read(path)` da el texto de
 * cada uno (para seguir CSS y JS) o null si no se puede tener. Devuelve false si falta alguno.
 */
async function walkAssets(text, from, read) {
  const seen = new Set();
  const pending = astroUrls(text, from);
  while (pending.length) {
    const path = pending.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    const body = await read(path);
    if (body === null) return false;
    if (isCode(path)) pending.push(...astroUrls(body, path));
  }
  return true;
}

/** CSS y JS: los únicos que piden otros archivos */
function isCode(path) {
  return /\.(css|js)$/.test(path);
}

/** Rutas /_astro/ que nombra un archivo: absolutas, o relativas ("./x.js") desde otro de /_astro/ */
function astroUrls(text, from) {
  const found = text.match(/(?:\/_astro\/|(?<=["'(])\.\/)[\w.@-]+\.\w+/g) ?? [];
  return found
    .map((u) => new URL(u, self.location.origin + from).pathname)
    .filter((p) => p.startsWith('/_astro/'));
}

// ---- Avisos ----

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Sin datos legibles: se avisa igual (los navegadores exigen enseñar algo en cada push)
  }
  const text = (v, fallback) => (typeof v === 'string' && v ? v : fallback);
  event.waitUntil(
    self.registration.showNotification(text(data.title, 'diademoto'), {
      body: text(data.body, ''),
      icon: '/icon-192.png?v=2',
      lang: 'es',
      tag: text(data.tag, undefined),
      data: { url: localPath(data.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = localPath(event.notification.data?.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).pathname === path);
      if (open) return open.focus();
      return self.clients.openWindow(path);
    })(),
  );
});

/** Solo rutas de esta web ("/algo"); cualquier otra cosa, la portada */
function localPath(url) {
  return typeof url === 'string' && /^\/(?!\/)[\w\-/]*$/.test(url) ? url : SHELL;
}
