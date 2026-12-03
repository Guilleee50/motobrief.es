# motobrief.es

¿Llueve para ir en moto? Previsión de lluvia y rachas de viento hora a hora en Barcelona, pensada para quien va en moto: si llueve, si puede llover, si el suelo sigue mojado y si sopla fuerte.

Web estática con [Astro](https://astro.build) y Tailwind CSS. La previsión viene de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).

## Cómo está organizado

```
src/lib/forecast.ts            Formato propio de la previsión (lo único que conocen reglas y pantalla)
src/lib/api.ts                 Pide la previsión a /api/lluvia (lo único que la web sabe del servidor)
src/lib/sources/open-meteo.ts  Consulta a Open-Meteo y adaptador: respuesta -> formato propio
src/lib/rules.ts               Reglas del veredicto y umbrales (THRESHOLDS)
src/lib/view.ts                Qué horas se enseñan (hoy desde ahora, mañana de 6 a 23 h)
src/lib/verdict.ts             La respuesta en una frase ("Seco hasta las 18 h"), qué hacer y el aviso de viento
src/lib/render.ts              Pinta la respuesta y los días en la página (en el navegador)
src/styles/global.css          Colores (claro y oscuro; la pantalla toma el color de la respuesta) y fuente
src/lib/zones.ts               Zonas disponibles
src/lib/time.ts                Hora local de la zona y formato de fechas
deploy/nginx.conf              nginx de producción: web estática + /api/lluvia con caché
Dockerfile                     Imagen: build (con tests) + nginx sin privilegios
tests/                         Tests de reglas y adaptador (node --test), con datos de ejemplo en tests/fixtures/
CHANGELOG.md                   Qué cambia en cada versión (ver «Versiones»); de aquí sale /logs
src/lib/changelog.ts           Lee CHANGELOG.md para la página /logs (src/pages/logs.astro)
assets/                        SVG fuente de los iconos y de la imagen al compartir (los PNG van en public/)
tools/generar-imagenes.sh      Genera los PNG de public/ a partir de assets/ (Chromium en Docker)
tools/comparar-modelos.py      Compara modelos de Open-Meteo con la lluvia observada por Meteocat (no entra en la web)
tools/comparar-viento.py       Lo mismo con las rachas de viento (de ahí salen el modelo y los umbrales de 50 y 65 km/h)
```

- **Otra fuente de datos**: un adaptador nuevo en `src/lib/sources/` que devuelva un `Forecast`.
- **Cambiar cuándo cuenta como lluvia o hay aviso de viento**: `THRESHOLDS` en `src/lib/rules.ts`.
- **Otra zona**: una entrada en `src/lib/zones.ts`.
- La fuente (Archivo, licencia OFL) viene de `@fontsource-variable/archivo` y se sirve desde el propio dominio: la CSP no permite externas.
- Nada de atributos `style` en el HTML (la CSP los bloquea): clases, o `elemento.style.x` desde JavaScript.
- Los imports entre archivos de `src/lib/` llevan la extensión `.ts`: los tests los ejecuta Node directamente, sin Vite.

## App instalable (PWA) e imagen al compartir

- `public/manifest.webmanifest` + iconos: se puede añadir a la pantalla de inicio y se abre como una app. Sin service worker: sin conexión no funciona (de momento).
- `public/og.png`: imagen al compartir el enlace (WhatsApp, Telegram...).
- Si cambias un SVG de `assets/`, regenera los PNG con `sh tools/generar-imagenes.sh`. `tests/pwa.test.ts` comprueba que existen y miden lo que dice el manifest.
- `/sitemap.xml` sale de `src/pages/sitemap.xml.ts`: al añadir una página, añadirla a `PAGES`.

## La previsión: `/api/lluvia`

La web pide la previsión a `/api/lluvia`, que devuelve la respuesta de Open-Meteo para la consulta de `openMeteoPath()` (`src/lib/sources/open-meteo.ts`):

- **Desarrollo** (`npm run dev` y `npm run preview`): el proxy de Vite (`astro.config.mjs`) la reenvía a Open-Meteo.
- **Producción** (`deploy/nginx.conf`): nginx la reenvía con caché de 15 minutos, así Open-Meteo recibe la consulta como mucho cuatro veces por hora, venga quien venga. Detalles:
  - La consulta es fija: los parámetros del visitante se ignoran, así que no sirve como proxy abierto.
  - A Open-Meteo no le llega nada del visitante (ni IP, ni cookies, ni navegador).
  - Si Open-Meteo falla, se sirve la última respuesta buena.
  - Si cambia `openMeteoPath()`, hay que cambiar la consulta de `deploy/nginx.conf`: `tests/deploy.test.ts` falla si no coinciden.

### Modelos

La consulta pide dos modelos a la vez (`models=best_match,meteofrance_arome_france_hd`):

- **mm de lluvia**: AROME HD de Météo-France (1,5 km). No da probabilidad y llega a unas 42-48 h vista; en las horas que no cubre se usan los mm de `best_match`.
- **Probabilidad**: `best_match` (el modelo por defecto de Open-Meteo).
- **Rachas de viento** (`wind_gusts_10m`): AROME HD, y `best_match` en las horas que no cubre. Aviso de «Rachas» desde 50 km/h y «Rachas fuertes» desde 65: AROME HD exagera las rachas, y con esos umbrales avisa unos 47 y 14 días al año. Frente a `best_match` (umbral 45, el anterior) avisa los mismos días, detecta más (77 % frente a 66 % de las horas con rachas reales ≥ 40) y da la mitad de falsas alarmas (12 % frente a 26 %) (`tools/comparar-viento.py`, resultados en su cabecera).

Se eligió así comparando un año de previsiones con los pluviómetros de Meteocat en Barcelona (`tools/comparar-modelos.py`, resultados en su cabecera): detecta más horas de lluvia y da menos falsas alarmas que `best_match` solo. Para repetir la comparación (p. ej. antes de cambiar umbrales o modelos):

```bash
python3 tools/comparar-modelos.py --desde 2025-12-01 --hasta 2026-11-30
```

Open-Meteo es gratis para webs sin publicidad ni suscripciones (máx. 10.000 llamadas/día) y exige enlazar Open-Meteo y la licencia CC BY 4.0 junto a los datos; la página menciona también a Météo-France, de quien es el modelo AROME. Si algún día hay anuncios, hace falta su plan de pago u otra fuente.

## Versiones

`0.X.Y` mientras esté en pruebas (la 1.0 será cuando deje de estarlo). La versión sale de `package.json` y se ve en el pie de la página, que enlaza a **`/logs`** (Novedades): esa página se genera al compilar a partir de `CHANGELOG.md` (`src/lib/changelog.ts`), así que lo que se escribe ahí es lo que lee la gente.

- **0.X.0**: algo nuevo que se nota (una función, un cambio de diseño, otra fuente de datos).
- **0.X.Y**: arreglos y ajustes.

Al preparar una versión, en la misma rama:

1. `npm version 0.X.Y --no-git-tag-version` (cambia `package.json` y `package-lock.json`).
2. Entrada nueva arriba del todo en `CHANGELOG.md` (`## 0.X.Y — AAAA-MM-DD` y una lista `- ...`; dentro solo vale `código`), en castellano y para quien usa la web (qué cambia, no cómo). `tests/version.test.ts` falla si falta y `tests/changelog.test.ts` si el formato o el orden están mal.
3. Tras fusionar la PR, etiqueta en el commit de fusión: `git tag -a v0.X.Y -m "motobrief 0.X.Y" && git push origin v0.X.Y`.

## Despliegue

La imagen se construye con el `Dockerfile` de este repo (los tests se ejecutan en el build: si fallan, no hay imagen). El `compose.yml` y las instrucciones de despliegue del servidor están en el repo de infraestructura (homelab), no aquí.

La CSP de nginx solo permite scripts, estilos y conexiones al propio dominio. Por eso Astro no incrusta CSS (`inlineStylesheets: 'never'`). Si algún día hace falta un recurso externo, hay que añadirlo a la CSP.

## Comandos

Requiere Node 22.18 o superior (los tests ejecutan TypeScript directamente).

| Comando | Qué hace |
|---|---|
| `npm install` | Instala dependencias |
| `npm run dev` | Servidor de desarrollo en `localhost:4321` |
| `npm test` | Tests |
| `npm run build` | Genera la web en `dist/` |
| `npm run preview` | Sirve `dist/` en local |

Vite está fijado a la versión 7 en `devDependencies`: Astro 6 usa Vite 7, y sin fijarlo npm instala Vite 8 para el plugin de Tailwind y el build falla.
