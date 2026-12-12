// Service worker de diademoto: la portada y la última previsión, también sin conexión.
//
// - Portada (/) y previsión (/api/lluvia y /api/lluvia/<zona>, cada una aparte): primero la red.
//   Si no hay conexión, falla o tarda más de NETWORK_TIMEOUT_MS, lo último guardado. Con red,
//   se guarda lo nuevo. La portada enseña la última zona elegida (ver src/lib/zones.ts), así
//   que la app instalada funciona sin conexión con la zona de cada uno.
// - /_astro/: los archivos de la portada guardada (CSS, JS, fuentes; llevan hash).
// - EXTRAS (logo, manifest, icono): de la caché si están; se renuevan al guardar la portada.
// - Todo lo demás pasa sin tocar. En especial, nada de probadores (/beta, /i/, /api/beta):
//   nginx lo sirve con no-store y una invitación revocada no debe seguir viéndose.
//
// Avisos (probadores, api/avisos.ts): el evento push trae {title, body, url, tag} cifrado para
// este navegador; se enseña la notificación y, al tocarla, se abre `url` (solo de esta web).
//
// La previsión guardada lleva la cabecera SAVED_HEADER con el momento en que llegó del
// servidor: la página la usa para avisar de que es de antes (ver src/lib/api.ts).
// Al cambiar este archivo, el navegador instala la versión nueva en la siguiente visita.

const CACHE = 'motobrief-1';
const SHELL = '/';
const API = '/api/lluvia';
/** La previsión de Barcelona (API) y la de cada zona (API/<zona>) */
const API_RE = /^\/api\/lluvia(\/[a-z-]+)?$/;
const SAVED_HEADER = 'X-Motobrief-Guardada';
const NETWORK_TIMEOUT_MS = 5000;
/** Archivos de public/ que usa la portada: sin ellos, el logo de la cabecera sale roto (en Navidad, el del gorro) */
const EXTRAS = ['/favicon.svg', '/favicon-navidad.svg', '/manifest.webmanifest', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch(SHELL, { cache: 'no-cache' })
      .then((res) => (res.ok ? saveShell(res) : undefined))
      // Sin red al instalar: se guardará en la próxima visita con conexión
      .catch(() => {}),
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

  if (request.mode === 'navigate' && url.pathname === SHELL) {
    event.respondWith(networkFirst(event, SHELL, saveShell));
  } else if (API_RE.test(url.pathname)) {
    event.respondWith(networkFirst(event, url.pathname, saveForecast));
  } else if (url.pathname.startsWith('/_astro/') || EXTRAS.includes(url.pathname)) {
    event.respondWith(caches.match(request, { ignoreSearch: true }).then((hit) => hit ?? fetch(request)));
  }
});

/**
 * La red primero; lo guardado si la red falla, responde con error o tarda demasiado.
 * Si tarda y hay copia, se sirve la copia, pero la respuesta de la red se guarda al llegar.
 */
async function networkFirst(event, key, save) {
  const network = fetch(event.request).then((res) => {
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
 * La portada y los archivos que usa: los /_astro/ del HTML y, siguiendo los CSS y JS, los que
 * piden ellos (fuentes, trozos de JS importados con "./x.js"). Si falta alguno no se guarda
 * nada (mejor la copia anterior entera que una a medias). Los archivos de versiones
 * anteriores se borran, así la caché no crece con cada despliegue.
 */
async function saveShell(res) {
  const cache = await caches.open(CACHE);
  const assets = new Set();
  const files = new Map();
  const pending = astroUrls(await res.clone().text(), SHELL);
  while (pending.length) {
    const path = pending.pop();
    if (assets.has(path)) continue;
    assets.add(path);
    const r = (await cache.match(path)) ?? (await fetch(path));
    if (!r.ok) return;
    files.set(path, r);
    if (/\.(css|js)$/.test(path)) pending.push(...astroUrls(await r.clone().text(), path));
  }
  for (const [path, r] of files) await cache.put(path, r);
  // Los extras, si llegan (si no, sirve la copia anterior)
  for (const path of EXTRAS) {
    const r = await fetch(path).catch(() => null);
    if (r?.ok) await cache.put(path, r);
  }
  await cache.put(SHELL, res);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/_astro/') && !assets.has(path)) await cache.delete(req);
  }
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
      icon: '/icon-192.png',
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
