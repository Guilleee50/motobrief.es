# motobrief.es

¿Llueve para ir en moto? Previsión de lluvia y rachas de viento hora a hora en 157 ciudades de España (0.43.0: capitales de provincia, Ceuta, Melilla y municipios de más de 50.000 habitantes), pensada para quien va en moto: si llueve, si puede llover, si el suelo sigue mojado, si sopla fuerte y si puede haber hielo.

Web estática con [Astro](https://astro.build) y Tailwind CSS. La previsión viene de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).

## Cómo está organizado

```
src/lib/forecast.ts            Formato propio de la previsión (lo único que conocen reglas y pantalla)
src/lib/api.ts                 Pide la previsión a /api/lluvia[/<zona>] (lo único que la web sabe del servidor)
src/lib/sources/open-meteo.ts  Consulta a Open-Meteo y adaptador: respuesta -> formato propio
src/lib/rules.ts               Reglas del veredicto y umbrales (THRESHOLDS)
src/lib/view.ts                Qué horas se enseñan (hoy desde ahora, mañana de 6 a 23 h)
src/lib/verdict.ts             La respuesta en una frase ("Seco hasta las 18 h"), qué hacer y el aviso de viento
src/lib/render.ts              Lluvia en el navegador: titular, consejo, Hoy y Mañana y «Ver hora a hora»
src/lib/lluvia.ts              Lluvia: línea del día, franja de viento, lista y columnas del hora a hora (sin DOM)
src/styles/global.css          Colores (claro y oscuro), piezas de la interfaz y fuente (la portada y las interiores, aparte: src/styles/paisaje.css, portada.css, interior.css...)
src/lib/zones.ts               Zonas disponibles (coordenadas, dirección, hora, modelo, umbrales de rachas propios)
src/lib/zonas-espana.ts        Las 140 ciudades del resto de España: lo genera tools/generar-zonas.py
src/lib/buscador.ts            Buscar ciudad y la más cercana a tu ubicación (lo pinta src/scripts/buscador.ts)
src/lib/zone-choice.ts         Qué zona enseña /lluvia y cuándo se guarda la de cada uno
src/components/Prevision.astro Lluvia: /lluvia (lluvia.astro) y /<zona> ([zona].astro), con la plantilla interior
src/layouts/Interior.astro     Plantilla de las páginas interiores (0.23.0): cabecera con paisaje, hoja y pie con pollito
src/lib/herramientas.ts        Registro de herramientas: grupos, orden, estado (lista, pronto), rutas
src/lib/portada.ts             Respuesta de hoy de cada herramienta, filas de la portada, modo noche y fecha (portada y vecinas)
src/lib/escena.ts              Portada: momento del día, dibujo, titular, «cuándo» y carteles
src/lib/sol.ts                 Salida y puesta del sol en una zona
src/lib/hoja.ts                Hoja del móvil: abrir o cerrar según el gesto (la mueve scripts/hoja.ts)
src/lib/ronda.ts               La Ronda de Dalt en tu trayecto (dm-ronda): salidas, tramos, estado y titular
src/lib/trayecto.ts            «Tu trayecto» (dm-trayecto): leer, migrar de mb-ida-vuelta y guardar en los dos formatos
src/pages/index.astro          Portada con paisaje (scripts/portada.ts, styles/portada.css); public/portada.js antes de pintar
src/components/portada/        Sus piezas: Paisaje, Cartel, Fila, Pollito y Zonas
src/components/interfaz/       Piezas de la interfaz: Icono (dibujos en iconos.ts) y Pie (portada)
src/lib/time.ts                Hora local de la zona y formato de fechas
deploy/nginx.conf              nginx de producción: web estática + /api/lluvia con caché + rutas de probadores
api/                           API de invitaciones (contenedor motobrief-api; ver «Probadores»)
Dockerfile                     Imagen: build (con tests) + nginx sin privilegios
tests/                         Tests de reglas y adaptador (node --test), con datos de ejemplo en tests/fixtures/
CHANGELOG.md                   Qué cambia en cada versión (ver «Versiones»); de aquí sale /logs
src/lib/changelog.ts           Lee CHANGELOG.md para la página /logs (src/pages/logs.astro)
src/pages/como-funciona.astro  «Cómo funciona y privacidad»: fuentes, reglas, acierto medido y datos guardados. Actualizarla si cambian THRESHOLDS, las zonas, lo que se guarda o las cifras de tools/
assets/logo.png                El logo (pollito con casco, 1024 px); de él salen los iconos de public/
tools/generar-imagenes.sh      Genera los PNG de public/ a partir de assets/logo.png (ImageMagick en Docker)
tools/comparar-modelos.py      Compara modelos de Open-Meteo con la lluvia observada por Meteocat (no entra en la web)
tools/comparar-viento.py       Lo mismo con las rachas de viento (de ahí salen el modelo y los umbrales de 50 y 65 km/h)
tools/umbrales-probabilidad.py Prueba umbrales de probabilidad (de ahí salen 90 % y 40 %)
tools/comparar-zonas.py        Las reglas de Barcelona contra una estación de Meteocat en cada zona
```

- **Otra fuente de datos**: un adaptador nuevo en `src/lib/sources/` que devuelva un `Forecast`.
- **Cambiar cuándo cuenta como lluvia o hay aviso de viento**: `THRESHOLDS` en `src/lib/rules.ts`.
- **Otra zona**: si es de Barcelona y alrededores, en `AREA` de `src/lib/zones.ts` (y `tools/generar-caminos.py`); si no, con `tools/generar-zonas.py`. Después, siempre, `node tools/generar-nginx.ts` (escribe el `map $openmeteo_path`; `tests/deploy.test.ts` falla si se olvida). Si hay estación de Meteocat cerca, medirla con `tools/comparar-zonas.py`
- Las fuentes (licencia OFL) se sirven desde el propio dominio, porque la CSP no permite externas: Archivo viene de `@fontsource-variable/archivo` y Barlow, solo para la portada, está en `src/assets/portada/letra/` con su licencia, que también se publica (`public/licencias/barlow.txt`).
- Nada de atributos `style` en el HTML (la CSP los bloquea): clases, o `elemento.style.x` desde JavaScript.
- Los imports entre archivos de `src/lib/` llevan la extensión `.ts`: los tests los ejecuta Node directamente, sin Vite.

## App instalable (PWA) e imagen al compartir

- `public/manifest.webmanifest` + iconos: se puede añadir a la pantalla de inicio y se abre como una app.
- `public/sw.js` (service worker, se registra en `Layout.astro`): sin conexión enseña la portada y la última previsión guardada, con aviso de cuándo es (cabecera `X-Motobrief-Guardada`, `src/lib/api.ts` y `src/lib/offline.ts`). No guarda nada de probadores. También recibe los avisos (evento `push`) y, al tocarlos, abre la página que diga el aviso.
- `public/og.png`: imagen al compartir el enlace (WhatsApp, Telegram...). Es la portada con textos que valen cualquier día: si cambia el paisaje, `sh tools/generar-og.sh <contenedor de la web>`.
- Si cambias `assets/logo.png`, regenera los PNG con `sh tools/generar-imagenes.sh` y sube el `?v=` de los iconos (`Layout.astro`, `navidad.ts`, `sw.js` y el manifest): Cloudflare los guarda 4 horas. Los favicon SVG se dibujan aparte. `tests/pwa.test.ts` comprueba que existen y miden lo que dice el manifest.
- `/sitemap.xml` sale de `src/pages/sitemap.xml.ts`: al añadir una página, añadirla a `PAGES`.

## Portada (0.22.0)

Diseño «opción H» (paisaje, hoja y pollito). Estática: `public/portada.js` (script clásico en `<head>`, por la CSP) pone en `<html>` el momento del día (`data-escena`) antes de pintar, y `src/scripts/portada.ts` trae los datos; mientras, huecos grises.

- **Momento del día** (`src/lib/escena.ts`, `sol.ts`): `dia`, `atardecer`, `noche` o `lluvia` (solo si hoy el nivel es `rain`). Los colores de cada uno, en `paisaje.css` (compartido con las páginas interiores); la barra del sistema toma `--cielo-arriba`.
- **Zona**: la elegida; si no hay, la salida del trayecto. «Tu trayecto» está en el mismo selector.
- **Filas** (`filasPortada` en `src/lib/portada.ts`): solo lo que funciona. Rachas y frío, solo cuando los hay; Ida y vuelta (sin trayecto, «Pon tu trayecto») Qué me pongo, Gasolineras, Ruta del finde y Quedadas (con tu próxima, si hay), siempre.
- **Estados**: cargando, sin conexión o datos de más de 1 h (aviso con su hora), y fuente caída («Sin datos»).
- **Tamaños**: todo el paisaje se mide en `--k`, un píxel de la maqueta en esa pantalla. Tres disposiciones por la forma de la pantalla: hoja (vertical y estrecha), lista debajo (vertical desde 700 px) y lista al lado (apaisada desde 560 px). La condición de la hoja está en `portada.css` y en `HAY_HOJA` de `src/scripts/hoja.ts`: `tests/hoja.test.ts` comprueba que coinciden.
- **Móvil** (0.54.0, vertical y menos de 700 px; final de `portada.css`): la cuenta va arriba y Probadores en la lista, no en el pie; sin aviso de ciudad; el cartel de mañana dice «máx.». Por debajo de 340 px no caben ni la cuenta (sigue en el pie) ni «máx.».
- **Pollito**: con gorro del 1 de diciembre al 6 de enero.
- **Para probar**: `?hora=HH:MM` y `?fecha=AAAA-MM-DD` (el disfraz y la decoración de Navidad).
- `dm-favoritas` (favoritas de la 0.21.0) ya no se lee ni se escribe; no se borra de quien la tenga.

## Páginas interiores (0.23.0)

Diseño en `~/diseno-diademoto` (maquetas `lluvia-*` y `como-funciona-*`). Plantilla `src/layouts/Interior.astro` con `src/styles/interior.css`: el mismo paisaje que la portada en una cabecera baja (horizonte abajo, `--u` y `--tibidabo` por ancho), hoja que sube 24/26 px y pie azul con el pollito. Tres anchos: móvil (< 700 px), iPad (700-1099) y PC (1100+). Tu trayecto también (0.24.0, `styles/trayecto.css`, con `noindex`) e Ida y vuelta (0.25.0, `styles/ida-vuelta.css`; las tarjetas son las de Lluvia, con las filas de `lib/ida-vuelta.ts`). Probadores también (0.26.0: `/beta`, `/solo-invitados` y la invitación, con `styles/probadores.css`). El resumen de la mañana también (0.27.0, `/beta/resumen`). La Hoja de ruta también (0.28.0, `styles/hoja-de-ruta.css`). Novedades también (0.29.0, `styles/novedades.css`): desde entonces todas las páginas usan esta plantilla y ya no existen `Header.astro` ni `Footer.astro`.

- **Lluvia** (`Prevision.astro`, `lib/render.ts`, `lib/lluvia.ts`, `styles/lluvia.css`): titular = `verdict()`, colores y dibujo = `escena()` (como la portada). Hoy y Mañana con línea del día, franja de viento y lista; «Ver hora a hora» son `<button aria-pressed>` con el detalle en `aria-live`, y lo abierto y la hora elegida se mantienen al repintar.
- **Cómo funciona** (`pages/como-funciona.astro`, `styles/como-funciona.css`): los puntos de «Cuánto acierta» salen de `src/data/acierto-dias.json`, que escribe `python3 tools/umbrales-probabilidad.py --dias src/data/acierto-dias.json`. Índice fijo en PC; dos botones de salto en móvil e iPad.

## Herramientas (0.21.0)

Diseño en el lienzo «III1 pulida» (aspecto) y «III1 revisada» (estados); plan en `plan-0.21.0.md` del repo homelab.

- **Tu trayecto** (`/trayecto`, `dm-trayecto` en `localStorage`): la única fuente de salida, llegada, horas, minutos y días. La primera vez se rellena con `mb-ida-vuelta` y `mb-avisos-dias`; las claves viejas se siguen escribiendo (`guardarTrayecto`) y nunca se borran. «Quitar mi trayecto» guarda `ninguno`. Si el dispositivo tiene avisos, guardar los actualiza en la API. Va en `MOVE_KEYS` de la mudanza. Repasado en la 0.52.0: los días son los de la ida y cuentan en la portada, Ida y vuelta, Qué me pongo y los avisos (`salidas()` en `commute.ts`; con la vuelta de madrugada, la del viernes sale el sábado); los días sin trayecto se enseña la ciudad. «Lo que tardas» se propone con `src/data/minutos-trayectos.json` (`tools/generar-minutos.ts`, repetirlo al cambiar una ciudad). Los avisos del dispositivo lo siguen (`scripts/avisos-trayecto.ts`) al guardarlo, al llegar cambiado con la cuenta y al abrir Ida y vuelta.
- **Páginas de herramienta**: desde la 0.25.0 todas usan la plantilla interior (ver «Páginas interiores»); la de la 0.21.0 (`Herramienta.astro`, con grupo, «Atención» y vecinas) se ha quitado. `/ida-y-vuelta` es para todos desde la 0.30.0 (`/beta/ida-y-vuelta` redirige); solo su bloque de avisos es para probadores.
- **Qué me pongo hoy** (0.31.0, `/que-me-pongo`, `lib/ropa.ts`): la ropa según la temperatura más baja de cada viaje. Cortes en `NIVELES` (5, 10, 15, 20 y 25°; criterio nuestro, aprobado el 2026-12-22, no medido); «friolero / caluroso» los mueve 3° (`dm-ropa`, solo en el navegador). Sin trayecto, la zona de 7 a 14 y de 14 a 20 h.
- **Ruta del finde** (0.32.0, `/ruta-del-finde`, `lib/rutas.ts`): 19 rutas de curvas en 5 zonas de España (`ZONAS_RUTAS`; 7 en Cataluña y, desde la 0.49.0, 12 más), hoy y 4 días más. Al entrar, la zona de la ruta más cercana a tu ciudad (`porCercania`). En cada hora cuenta lo peor del punto más alto y del más bajo de la ruta, de 9 h a la puesta de sol; hace falta un rato de 3 h. Una consulta por zona (`/api/rutas`, la de Cataluña, y `/api/rutas/<zona>`, en el `map` de nginx). El Teide va con la hora de Canarias (`Ruta.timezone`, `horaEn`), también en sus quedadas. Rachas de fuera de Cataluña: `WINDY` y `WINDY_SIN_AROME` de `zones.ts`. Desde 3 días vista, «orientativo» (`tools/comparar-dias.py`). Trazados y perfiles: `src/data/rutas.json`, que genera `tools/generar-rutas.py`; al cambiar una ruta, copiar sus puntos a `RUTAS` y lanzar `tools/generar-nginx.ts` y `tools/generar-caminos.py` (los tests avisan). Los fondos de las 12 nuevas y los generales de Norte, Centro y Sur, con `tools/generar-fondos.py` (OpenStreetMap, Terrain Tiles y ESA WorldCover); Islas no tiene general. Mapas: un dibujo de día y otro de noche por zona (`src/assets/rutas/<zona>-claro.webp` y `-oscuro.webp`, 1080 px) y la ruta en SVG encima, siempre con su borde (sin él no llega a 3:1). Están dibujados sobre el relieve (Terrain Tiles) y las carreteras (OpenStreetMap) reales, con el encuadre de `lib/mapa.ts`: si cambia un trazado hay que volver a dibujarlos (guías y prompt en `~/diseno-diademoto/mapa-3d`). La nieve, los árboles y las casas son decorativos. El service worker solo guarda los que se han visto.
- **Tráfico** (0.51.0, `/trafico`, final de `lib/trafico.ts`): los avisos en tu trayecto. `api/carreteras-trayectos.json` tiene las carreteras de los 972 pares de ciudades a 100 km o menos (`tools/generar-trayectos.py` con el OSRM propio y las gasolineras del Ministerio, para saber la provincia; repetirlo al cambiar una ciudad). `motobrief-trafico` los cruza todos con los avisos (0,1 s) y los da por provincias en `/api/trafico/NN` (3 KB); el navegador escoge el suyo. El sentido (`rumbo`) solo se sabe en la DGT, que da los dos extremos: primero donde acaba. Lo de hace más de un mes (un día, si es un accidente) no se da por cortado (`esAntiguo`): hay avisos abandonados. Por mar o en una sola ciudad, lo de 5 km alrededor. La portada pide la provincia solo si hay trayecto.
- **La Ronda de Dalt** (0.55.0, `lib/ronda.ts`): se marca en Tu trayecto (`dm-ronda`, en `MOVE_KEYS`: entrada y salida, con sus dos ciudades; si cambian, deja de valer; `ninguna` al quitarla) cuando el trayecto toca Barcelona o el mapa lo lleva por una ronda (`paresRonda`). `motobrief-trafico` descarga cada 5 min el estado de los tramos del Ajuntament (`dadestrams.dat`, CC BY 4.0) y lo da, con los avisos de la B-20 de Trànsit por km, dentro de `/api/trafico/NN`, para todos, en Barcelona y en las provincias con algún trayecto que pase (`provinciasRonda`). Tramos en `TRAMOS`; 515 y 516 no se usan (medido en noviembre de 2026: siempre el mismo valor). Un estado de más de 30 min no se enseña. Un atasco no es un corte: casi a diario hay alguno.
- **La carretera ahora** (0.50.0, `lib/trafico.ts`, `scripts/carretera.ts`, `api/trafico.ts`): cortes, nieve y obras en las rutas. El contenedor `motobrief-trafico` descarga cada 5 min lo de la DGT (DATEX II, 2,5 MB; sin Cataluña ni País Vasco) y lo del Servei Català de Trànsit (GML) y da en `/api/trafico/rutas` los avisos de las 19 rutas, iguales para todos. Está en la ruta si es la misma carretera y toca el trozo por el que pasa (`api/carreteras-rutas.json`, de `tools/generar-carreteras.py` con el OSRM propio: repetirlo al cambiar una ruta). Niveles: `corte` (hoy, «mala»; también si piden cadenas), `ojo` (nieve, hielo o corte dudoso: hoy, como mucho «regular»), `pega` y `obras`. Corte dudoso: obras con «calzada cortada» en los dos sentidos; el 2026-12-25 había unas 25, alguna en autovía desde mayo, así que muchas son a ratos. Fuera: lo que solo afecta a camiones, coches o a quien mida o pese de más, y las averías. Datos de hace más de 45 min (`VIEJO_MS`), como si no los hubiera.
- **Gasolineras** (0.33.0, `/gasolineras`, `lib/gasolineras.ts`): precios oficiales del Ministerio. El contenedor `motobrief-gasolineras` (`api/gasolineras.ts`) descarga toda España cada 30 min (12 MB, una petición) y la resume en memoria por provincias (0.46.0); si una llega con muchas menos gasolineras, sigue con sus precios de antes. nginx da cada una en `/api/gasolineras/NN` (código del INE, caché de 5 min; con las de otra provincia que estén a 5 km de una de sus ciudades) y, sin número, Cataluña, para las páginas de antes. La búsqueda se hace en el navegador. A 1 km del trayecto, 2 de una ruta del finde o 5 del centro de una ciudad, en línea recta. «Precio normal»: la mediana de ese sitio. Los caminos entre ciudades a 30 km o menos (y entre todas las de `ZONAS_AREA`), en `public/caminos/NN.json`, por la provincia de la primera; más lejos o por mar, cerca de la salida y de la llegada (`dondeCamino`). Los de las rutas, en `src/data/caminos-rutas.json`. Los dos los genera `tools/generar-caminos.py`: repetirlo al añadir una ciudad o cambiar una ruta (los tests avisan; solo pide los que faltan). **Cerca de mí** (0.47.0, `lib/cerca.ts`): para los precios, la posición no sale del navegador; `src/data/gasolineras-celdas.json` (`node tools/generar-celdas.ts`: qué provincias tienen gasolineras en cada celda de 0,1°) dice qué provincias pedir. Radio de 10 km, o 20 o 30 si hay menos de 3. La ubicación se pide solo al tocar, con GPS y sin copia. Kilómetros y minutos por carretera (0.48.0, `lib/carretera.ts`): las 12 más baratas y las 28 más cercanas en línea recta van con la posición, en el cuerpo de un POST, a `/api/carretera` → `motobrief-gasolineras` (`api/carretera.ts`) → `motobrief-carretera` (OSRM, en el compose de homelab, con el mapa que prepara `preparar-mapa.sh`). Nunca en un registro. Solo salen las que están a 30 min o menos (`MAX_MIN`), si las hay. Si falla, línea recta. «L: 24H» (solo los lunes) se da por horario sin confirmar.
- **Quedadas** (0.40.0, `/quedadas` y `/q/<código>`, `lib/quedadas.ts`, `lib/quedadas-web.ts`, `api/quedadas.ts`): una de las rutas de Ruta del finde, día (de hoy a 60) y horas de salida y vuelta, guardada en la API (tabla `quedadas`) con un código de 10 letras sin las que se confunden. La clave para cambiarla o cancelarla (32 bytes, solo su SHA-256 en la base) se queda en `dm-quedadas` (en `MOVE_KEYS`: viaja con la cuenta). Sin nombres ni texto libre, a propósito. Previsión: la de Ruta del finde a esas horas (hasta 4 días antes; desde 3, «orientativo») y, para tu camino, la de tu zona desde lo que tardas antes de la salida (hasta pasado mañana). Topes: 20 al día por conexión (en memoria, `topes.ts`), 500 al día y 5.000 guardadas en total; nginx limita crear a 6 por minuto y solo deja pasar códigos con su forma. Se borran al día siguiente (cada hora, `limpiarQuedadas`). `/q/` es una página estática (como `/i/`): la vista previa de WhatsApp es la genérica; el texto que se comparte ya lleva ruta, día y horas.
- **Avísame de una quedada** (0.42.0, probadores; `api/quedada-avisos.ts`, tabla `quedada_avisos`, rutas `/api/beta/quedadas/<código>[/quitar]`): por dispositivo (endpoint) y quedada. Lo envía `motobrief-avisos` en cada vuelta: confirmación al activarlo; si cambia la ruta, el día o las horas, se cancela o se recupera (comparando con `datos` y `cancelada` de la fila; a quien la cambia no le llega: la API pone al día su fila en la misma transacción, `yaLoSabe`); la víspera a las 20:00 (`HORA_VISPERA`) con la previsión de la ruta (sin previsión, espera hasta las 21 y avisa sin ella; si se activó después de las 20, no); y si empeora (`nota` buena → regular → mala), solo con la previsión no orientativa (2 días antes), solo a peor que lo último dicho y nunca de 22 a 7. Nada después de la hora de salida. Topes: 20 por dispositivo y 5.000 en total. Se borra con la quedada (FK `ON DELETE CASCADE`), con la sesión del probador o al desactivarlo («Quitar de tus quedadas» también lo quita).
- **Herramienta nueva**: añadirla a `HERRAMIENTAS` (y quitar su idea de «Pronto» en `ROADMAP.md`), su icono en `iconos.ts`, su respuesta en `estadoHerramienta` y su página con `Interior.astro`.
- Reglas de acabado: esquinas de 12 y 20 px, sin bordes de color en tarjetas, como mucho una etiqueta por fila, mayúsculas espaciadas solo en títulos de grupo, nada discontinuo, espacio duro entre número y unidad, naranja solo para «Atención».

## Zonas

157 (0.43.0): Barcelona y 16 municipios de alrededor (`ZONAS_AREA`, `src/lib/zones.ts`) y 140 ciudades del resto de España (`src/lib/zonas-espana.ts`, generado: población del Padrón del INE y coordenadas del casco en CartoCiudad, IGN, CC BY 4.0). Cada una tiene su página (`/barcelona`, `/sevilla`...); `/lluvia` es la de «tu ciudad» y enlaza a todas.

- Se ve y se cambia arriba a la derecha en todas las páginas interiores y en la portada (`scripts/ciudad-cabecera.ts`, `scripts/portada.ts`) y vale en toda la web (0.53.0, `lib/manda.ts`): manda lo último que se elige, tu ciudad o tu trayecto (`dm-manda`: `ciudad` o `trayecto`; sin ella, el trayecto si lo hay). `contextoGuardado()` da `trayecto` (null si manda la ciudad) y `guardado` (el que haya). Una herramienta nueva que recuerde su propio sitio se añade a `poner()` de `manda.ts`. Ida y vuelta y los avisos usan siempre el guardado.
- Se elige con el buscador (`Buscador.astro`): nombre, otros nombres («Donostia») o provincia, sin tildes ni mayúsculas, o «Usar mi ubicación». La ubicación se compara en el navegador y no se guarda ni se manda. nginx tiene que permitirla (`Permissions-Policy: geolocation=(self)`).
- Tu trayecto, Ida y vuelta, avisos y resumen, en todas (0.44.0). Entre salida y llegada, `MAX_KM` (100, en línea recta; `commute.ts`, también lo valida la API): solo se mira el tiempo en las dos puntas y así ningún trayecto mezcla la hora de Canarias y la de la Península. Se eligen con `CampoCiudad.astro` y `DialogoCiudad.astro` (`scripts/campo-ciudad.ts`).
- Acierto (0.45.0): un año por días en `src/data/acierto-ciudades.json` (`tools/comparar-espana.py`, AEMET y Meteocat; Barcelona, por horas, en `acierto-dias.json`). `lib/acierto.ts` da la frase de cada ciudad (`fraseAcierto`), también donde sale mal, y `medidaDe` decide si en avisos y resumen se dice que ahí no se ha medido.
- Solo `ZONAS_AREA`: los caminos de Gasolineras a más de 30 km, la caché de 15 min y el paisaje de Collserola. Con `ZONAS_CATALUNA` (27): «Sales de» en Quedadas.
- Hora (`horarioDe`): la de la ciudad en la portada, Lluvia y Qué me pongo (Canarias, `Atlantic/Canary`); la de la salida en Ida y vuelta y los avisos; la de su ciudad en el resumen; la de la ciudad (o la salida) en Gasolineras. Las rutas del finde, quedadas y Mantenimiento van con la de la Península.
- Paisaje: Collserola en `ZONAS_AREA`; en el resto, el de ciudad (`tools/generar-paisaje.py`). `public/portada.js` pone el paisaje, el sol y la hora antes de pintar: los lee de `data-zona` (página de una ciudad) o de `dm-zona-sol` (la guardada; se rehace sola a partir de `motobrief-zona`).
- La zona elegida en el selector se guarda en el navegador (`localStorage`, `motobrief-zona`) y la enseñan `/lluvia` y la portada (que, si no has elegido ninguna, usa la salida de tu trayecto).
- Entrar por la página de una zona la guarda solo si no había ninguna (quien llega a `/sabadell` desde un buscador e instala la app, la tiene en Sabadell; un enlace de otra zona que te pasen no cambia la tuya). Lógica en `src/lib/zone-choice.ts`.
- Mismas reglas de lluvia en todas: medido con una estación de Meteocat por zona (`tools/comparar-zonas.py`), los umbrales de 90 % y 40 % aciertan en el interior igual que en Barcelona (CSI 0,58-0,66 frente a 0,62-0,63).
- Rachas (`Zone.gusts`): Barcelona y alrededores, desde 50 y 65 km/h (`THRESHOLDS`), salvo Terrassa, Mollet, Martorell y Rubí, desde 45 y 60: ahí AROME HD da rachas más flojas de las medidas y con 50/65 solo detectaba el 61-66 % de las horas con rachas de 40 o más. El resto de España (0.45.0), desde 45 y 60 o, en las 41 ciudades sin AROME HD, desde 40 y 55: avisan el 73 % de los días con rachas de 40 o más (con 5 km/h más, el 58 %), con 1 de cada 3 avisos de balde (`tools/comparar-espana.py`).
- «Ida y vuelta» y los avisos (desde la 0.13.0): zona de salida y de llegada (ver Probadores).

## La previsión: `/api/lluvia`

La web pide la previsión de cada zona a `/api/lluvia/<zona>` (Barcelona, a `/api/lluvia`), que devuelve la respuesta de Open-Meteo para la consulta de `openMeteoPath(zona)` (`src/lib/sources/open-meteo.ts`):

- **Desarrollo** (`npm run dev` y `npm run preview`): el proxy de Vite (`astro.config.mjs`) la reenvía a Open-Meteo.
- **Producción** (`deploy/nginx.conf`): nginx la reenvía con caché de 15 minutos en `ZONAS_AREA` y `/api/rutas` y de 60 en las demás (también `/api/rutas/<zona>`), venga quien venga: como mucho 6.912 consultas al día de las 10.000 gratis (cada punto cuenta como una; lo calcula `tests/deploy.test.ts`). Detalles:
  - La consulta de cada zona es fija (`map $openmeteo_path`): los parámetros del visitante se ignoran y una zona desconocida da 404, así que no sirve como proxy abierto.
  - A Open-Meteo no le llega nada del visitante (ni IP, ni cookies, ni navegador).
  - Si Open-Meteo falla, se sirve la última respuesta buena.
  - Lo común de las dos locations está en `deploy/prevision.conf`.
  - Si cambian `openMeteoPath()` o las zonas: `node tools/generar-nginx.ts`. `tests/deploy.test.ts` falla si no coinciden.

### Modelos

La consulta pide dos modelos a la vez (`models=best_match,meteofrance_arome_france_hd`), salvo en las 41 ciudades donde no llega AROME HD (`Zone.arome`), que piden solo `best_match`:

- **mm de lluvia**: AROME HD de Météo-France (1,5 km). No da probabilidad y llega a unas 42-48 h vista; en las horas que no cubre se usan los mm de `best_match`.
- **Probabilidad**: `best_match` (el modelo por defecto de Open-Meteo).
- **Rachas de viento** (`wind_gusts_10m`): AROME HD, y `best_match` en las horas que no cubre. Aviso de «Rachas» desde 50 km/h y «Rachas fuertes» desde 65: AROME HD exagera las rachas, y con esos umbrales avisa unos 47 y 14 días al año. Frente a `best_match` (umbral 45, el anterior) avisa los mismos días, detecta más (77 % frente a 66 % de las horas con rachas reales ≥ 40) y da la mitad de falsas alarmas (12 % frente a 26 %) (`tools/comparar-viento.py`, resultados en su cabecera).
- **Temperatura** (`temperature_2m`, desde la 0.15.0): AROME HD, y `best_match` donde no llega. Es la del momento de cada marca, así que la de una hora es la más baja de sus dos marcas. Aviso de «Frío: puede haber hielo» con 3 °C o menos (`THRESHOLDS.coldC`): en los valles la previsión da las mañanas frías 1,2-2 °C más templadas de lo medido, y con 3 °C se cogen casi todas las mañanas con el aire a 1 °C o menos (`tools/comparar-hielo.py`, dos inviernos, resultados en su cabecera). No cambia el color ni la respuesta de lluvia: va aparte, como las rachas.
- **Nubes** (`weather_code`, desde la 0.22.0): `best_match`, porque AROME HD no las da. Nublado desde el código 2 («parcialmente nublado»), la clasificación de Open-Meteo, sin umbral propio. Solo cambia el dibujo de la portada (`src/lib/escena.ts`). Los códigos de tormenta (95-99) no se usan: no se ha medido si aciertan.
- **Gráficos hora a hora** (desde la 0.16.0, `src/lib/charts.ts`): dentro de «Ver hora a hora», encima de la tabla, probabilidad (barras, líneas en `maybeProb` y `rainProb`) y temperatura (línea, escala del día con 3 °C dentro si hace casi frío). Dos gráficos con las mismas horas, nunca uno con dos ejes. Colores `--color-rain` y `--color-temp`, validados juntos (también con daltonismo) en claro y oscuro. `aria-hidden`: la tabla dice lo mismo.
- **Acierto diario** (desde la 0.17.0, `api/acierto.ts`, contenedor `motobrief-acierto` con la imagen de la API): cada 5 min guarda la previsión que sirve la web (por la red interna, con las reglas de `rules.ts`) para la hora siguiente (`plazo='hoy'`) y, desde las 21:00, para todo el día siguiente (`'vispera'`), en la tabla `previsiones` (la primera que se vio es la que cuenta). Cada 30 min, las lecturas de Meteocat de las últimas 48 h (datos abiertos: lluvia 35, racha 50, temperatura mínima 42) de las estaciones de `STATIONS` (11 zonas), en `medidas` por hora local. Compara los últimos 30 días con las mismas cuentas que `tools/` (CSI con la hora de al lado, días de 6 a 23 h, rachas de 40 km/h, mañanas a 1 °C) y lo da en `/metrics` (puerto 8081, solo en la red interna; lo raspa Prometheus). Borra lo de hace más de 400 días.
- **Acierto en el resto de España** (desde la 0.45.0): lo mismo, cada hora, con AEMET OpenData en las ciudades de `api/estaciones-aemet.ts` (generado: `tools/generar-estaciones-aemet.py`; la estación más cercana a 10 km o menos). AEMET da solo las últimas 12 h, todas las estaciones en una respuesta, y pide una clave (`AEMET_KEY_FILE`; sin ella, solo Meteocat). `fint` es el **final** de la hora, en UTC; aquí se guarda la hora en que empieza, en la hora de cada ciudad. Se guardan 90 días por horas y, de todas las ciudades, un resumen por mes que no se borra (`acierto_meses`, se cierra el día 3). Métricas aparte, `motobrief_acierto_aemet_*`. Todas las previsiones salen de la caché de nginx: como mucho, una consulta por hora y ciudad, ya contada en el tope de Open-Meteo.
- **Los resúmenes diarios de AEMET** (`tools/comparar-espana.py`): la lluvia del día va de 7 a 7 UTC; las rachas, en m/s.

Se eligió así comparando un año de previsiones con los pluviómetros de Meteocat en Barcelona (`tools/comparar-modelos.py`, resultados en su cabecera): detecta más horas de lluvia y da menos falsas alarmas que `best_match` solo. Para repetir la comparación (p. ej. antes de cambiar umbrales o modelos):

```bash
python3 tools/comparar-modelos.py --desde 2025-12-01 --hasta 2026-11-30
```

Open-Meteo es gratis para webs sin publicidad ni suscripciones (máx. 10.000 llamadas/día) y exige enlazar Open-Meteo y la licencia CC BY 4.0 junto a los datos; la página menciona también a Météo-France, de quien es el modelo AROME. Si algún día hay anuncios, hace falta su plan de pago u otra fuente.

## Probadores (invitaciones)

La previsión es pública; `/beta` es la zona de probadores, solo con invitación. La lleva una API pequeña en su propio contenedor (`api/`: `node:sqlite`, `node:http` y `node:crypto`, sin dependencias salvo la de las [cuentas](#cuentas-opcionales)), en una red Docker interna sin salida a Internet. Solo le llegan las rutas que le pasa nginx:

| Ruta | Qué hace |
|---|---|
| `/i/<código>` | Enlace de invitación: nginx sirve la página estática `invitacion` con el botón «Aceptar invitación». Abrir el enlace no gasta nada (las vistas previas de WhatsApp, Telegram... lo abren) |
| `POST /api/beta/aceptar` | `{"codigo": ...}` (enlace, código de invitación o código para la app) → sesión (cookie `__Host-mb_beta`, `HttpOnly`, `Secure`, `SameSite=Lax`, 1 año) y `{numero, nombre}`; 404 si no vale |
| `POST /api/beta/app` | Con sesión: código `XXXX-XXXX` (15 min, un solo uso) para usar la invitación en otro navegador. Una sola app por invitación: pedir otro anula el anterior y, usado uno, da 409 (`invitaciones.app`; `cli.ts app-liberar <nº>` lo libera si cambia de móvil). En iPhone la app instalada no comparte cookies con Safari: se escribe en `/beta` (que sin sesión es `/solo-invitados`, con el campo para el código) |
| `/api/beta/yo` | `{numero, nombre, app}` del probador, o 401 |
| `/beta` (y todo lo que empiece así) | nginx pregunta a la API (`auth_request`) y, si no hay sesión, sirve `/solo-invitados` en la misma URL. Si la API no responde, `/no-disponible` (503); el resto de la web sigue igual |

- Los POST solo se aceptan con JSON y, si el navegador manda `Sec-Fetch-Site`, desde la propia web. nginx los limita a 10 por minuto por visitante (IP de `CF-Connecting-IP`).
- «Probadores», arriba a la derecha en todas las páginas, lleva a `/beta` (a quien no es probador le sale `/solo-invitados`, con el campo para el código).
- Cada invitación lleva el nombre de pila del probador y vale para 3 navegadores (`MAX_DEVICES` en `api/db.ts`). Volver a abrir el enlace en el mismo navegador no gasta otro.
- En la base de datos (`/data/motobrief.db`, volumen `motobrief_datos`) solo hay nombre, fechas y el SHA-256 de códigos y sesiones: con una copia de la base de datos no se puede entrar, y el enlace solo se ve al crearlo.
- «Ida y vuelta» (`/ida-y-vuelta`, pública desde la 0.30.0 y guardada por el service worker): modos «Ida y vuelta» (trayectos; de las horas que toca cada uno se queda con lo peor) y «Franja» (desde/hasta, tramos con `segments()`). Lógica en `src/lib/commute.ts` (tests en `tests/commute.test.ts`), pintado en `commute-render.ts`. Usa la previsión de cada zona y las reglas de `rules.ts` (con los umbrales de rachas de la zona). Desde la 0.13.0, zona de salida y de llegada (`from`/`to`): la ida mira sus horas en las dos (`tripZones`), la vuelta igual, y se queda con lo peor (`tripStatusIn`); si lo peor está solo en una, `where` dice cuál («Llueve en Sabadell»). La franja tiene su propia zona. Lo guardado antes, sin zonas, se lee como Barcelona; sin nada guardado, empieza con la zona de la portada (`motobrief-zona`). Horas en `localStorage` (`mb-ida-vuelta`, `mb-franja`, `mb-ida-vuelta-modo`, `mb-avisos-dias`); en la API solo las de los dispositivos con avisos.
- **Avisos** (desde la 0.11.0), en «Ida y vuelta»: cada dispositivo que los activa guarda en la API su suscripción de push, sus horas, lo que tarda y los días (tabla `avisos`, ligada a la sesión: se borra al desactivar, al revocar la invitación o si el servicio de push responde 404/410). Los envía otro contenedor, `motobrief-avisos` (`api/avisos.ts`, misma imagen que la API): cada 20 s mira qué trayectos salen dentro de la antelación de cada uno (`ANTELACIONES` en `src/lib/avisos.ts`, de 15 min a 2 h, 45 por defecto; columna `antelacion`, 0.39.0), pide la previsión de las zonas del trayecto (columnas `origen` y `destino`, `barcelona` en los avisos de antes de la 0.13.0) al nginx por la red interna, una vez por zona y vuelta, los evalúa con `tripStatusIn()` como la página y, si no está seco o si se ha pedido siempre (columna `siempre`), envía el aviso (`tripMessage()`). Cada trayecto se mira una vez al día (`ida_dia`, `vuelta_dia`). Web Push sin dependencias en `api/push.ts`: cifrado RFC 8291 (test con el vector del RFC) y VAPID con claves generadas la primera vez (tabla `ajustes`). Solo se envía a los servicios de push conocidos (`allowedEndpoint`): el endpoint lo manda el navegador. Es el único contenedor con salida a Internet.
- **Resumen del día** (hasta la 0.38.0, «de la mañana»; desde la 0.14.0, `/beta/resumen`, enlazada desde `/beta`): a la hora elegida (de 5:00 a 22:00 cada 15 min, `SUMMARY_TIMES` en `src/lib/resumen.ts`), los días marcados, una notificación con la respuesta de la portada para una zona (`verdict()` sobre `selectView()`): título «Sabadell: seco hasta las 18 h», cuerpo con el detalle, las rachas y, si ese dispositivo tiene avisos (mismo endpoint en `avisos`), sus trayectos de hoy que aún no han salido (`tripsLine()`). Tabla `resumenes` aparte de `avisos` (se puede tener uno sin el otro); `enviado` evita repetir y, si el proceso estuvo parado, se envía hasta `SUMMARY_LATE_MINUTES` (60) tarde. Lo envía `motobrief-avisos` en la misma vuelta que los avisos. Al tocarlo, abre la página de la zona. Ni «Desactivar» de avisos ni el del resumen anulan la suscripción del navegador: la comparten.

  | Ruta | Qué hace |
  |---|---|
  | `GET /api/beta/avisos` | `{clave, aviso}`: clave pública VAPID y lo que tiene activado esta sesión |
  | `POST /api/beta/avisos` | `{suscripcion, ida, vuelta, minutos, dias}`: activa o actualiza (los días, `"1111100"` de lunes a domingo) |
  | `POST /api/beta/avisos/quitar` | Los desactiva |
  | `POST /api/beta/avisos/prueba` | Aviso de prueba (lo envía `motobrief-avisos` en su siguiente vuelta) |

- Una función nueva para probadores: una página dentro de `src/pages/beta/` (queda protegida sola) o una sección de `src/pages/beta.astro`.
- Crear, ver y revocar invitaciones (en el servidor, desde el repo homelab: `~/homelab/motobrief/invitar.sh crear Marta`, `lista`, `revocar 3`, `app-liberar 3`). Es `node cli.ts ...` dentro del contenedor (`api/cli.ts`).
- Tests: `tests/api.test.ts` (API), `tests/avisos.test.ts` (cifrado, cuándo y qué se avisa, rutas) y `tests/deploy.test.ts` (que nginx proteja `/beta` y solo pase a la API sus rutas).

## Cuentas (opcionales)

Desde la 0.34.0, en `/cuenta` (`noindex`, enlazada en el pie): los mismos ajustes en todos los dispositivos. Para todos desde la 0.37.0. Sin cuenta la web no hace ni una petición de más.

- **Entrar**: passkey (WebAuthn, `api/passkeys.ts` con `@simplewebauthn/server`, la única dependencia de la API, que es un workspace de npm), código `XXXX-XXXX` pedido en otro dispositivo (10 min, un solo uso) o código de recuperación (16 caracteres; al usarlo se cambia por otro). Sin contraseña.
- **Correo** (0.36.0, opcional): solo para entrar si se pierde lo demás. Se confirma con un código que llega a esa dirección, y desde entonces se puede pedir otro en `/cuenta` y escribirlo en la misma casilla que los demás (30 min, un solo uso). Código y no enlace: en iPhone, un enlace abriría Safari y no la app instalada. La respuesta es la misma sea o no de una cuenta. La API solo apunta el envío (`cuenta_envios`); `motobrief-correos` (`api/correos.ts`) crea el código y lo manda por Scaleway desde `cuenta@diademoto.com`. Topes: 5 al día por cuenta, 50 al día y 280 al mes en total (300 son gratis); a direcciones sin confirmar, 35 al día y 180 al mes, 3 al día por dirección y 10 por conexión.
- Las passkeys son de un dominio: `CUENTA_ORIGEN` (por defecto `https://diademoto.com`; en la vista previa, `http://localhost:18080`). No funcionan en `motobrief.es`, que manda a `diademoto.com/cuenta`.
- **Contra las altas en masa** (0.37.0): 10 cuentas nuevas al día por conexión (en IPv6, por /64), 100 al día y 5.000 en total. Lo que va por conexión o por dirección de correo se cuenta en memoria (`api/topes.ts`), nunca en la base de datos; al llegar a un tope, `docker logs motobrief-api` dice «Tope de cuentas nuevas».
- **Rutas**: en la cabecera de `api/cuenta-http.ts`. nginx solo pasa esas (dos locations: las de crear y entrar, con 10 por minuto).
- **Sesión**: cookie `__Host-dm_cuenta` (`HttpOnly`) y una marca sin secreto, `__Host-dm_hay_cuenta`, que dice a la página si tiene que sincronizar. Es una cookie porque Safari borra `localStorage` tras 7 días sin entrar: al volver, se recupera todo.
- **Sincronizar** (`src/lib/cuenta.ts` y `src/scripts/cuenta-sync.ts`, en todas las páginas): `localStorage` sigue mandando y funciona sin conexión. Se sincronizan los ajustes de `MOVE_KEYS` (`src/lib/sitio.ts`): **una herramienta nueva que guarde algo tiene que añadir ahí su clave**. Si algo cambia en dos sitios, vale lo último; cada dispositivo dice hace cuánto cambió y la hora la pone el servidor. Al entrar, manda lo de la cuenta. Nunca se borra un ajuste de la cuenta porque falte en un dispositivo.
- **Base de datos**: tablas `cuenta*` (`api/cuentas.ts`). Sesiones, códigos y retos, solo su SHA-256. Las cuentas sin usar en 12 meses se borran solas; las que se crearon y se quedaron vacías, a los 30 días.
- Tests: `tests/cuentas.test.ts` (base de datos y rutas) y `tests/cuenta-sync.test.ts`. Las passkeys de verdad se prueban con Chromium y un autenticador virtual.

## Mantenimiento

Desde la 0.35.0, en `/beta/mantenimiento` (probadores): qué le toca a la moto. Lógica en `src/lib/mantenimiento.ts` (tests en `tests/mantenimiento.test.ts`); todo en `localStorage` (`dm-moto`, `{motos: [...]}`, hasta 24.000 caracteres: 4 motos, con 12 lecturas de kilómetros y 80 cosas hechas cada una) y, con cuenta, sincronizado (por eso `/api/cuenta/datos` admite 96 KB, en `api/cuenta-http.ts` y en nginx). Si no cabe, se va lo más viejo del historial, nunca lo último de cada tarea. Quitar la última moto deja `ninguna` en la clave, para que también se quite en los otros dispositivos.

- Tareas de serie en `CATALOGO`; las de `desdeInicio` salen al empezar y las demás se añaden, como las propias (`p1`, `p2`...). No quitar ni renombrar un `id`: está en lo que la gente tiene guardado. Una tarea quitada con historial se queda con `fuera`, para que el historial tenga su nombre.
- ITV, seguro e impuesto van por fecha (`vence`). Al pasar la ITV propone dos años más (en motos, la primera a los 4 años y después cada 2, RD 920/2017).
- Lo demás, cada tantos kilómetros o cada tanto tiempo, lo que llegue antes. Los plazos de partida son orientativos y se cambian en la página.
- «Datos de tu moto» (`ficha`): presiones, aceite, holgura de la cadena, neumáticos y otras referencias. Los pone cada uno: no hay una fuente abierta por modelos y no se inventan. Se enseñan junto a su tarea (`datosDe()`).
- Guías «Cómo se hace» en `src/lib/guias-moto.ts`: generales, sin medidas que dependan del modelo.
- **Avisos** (0.39.0): una vez al día, a la hora elegida, lo que llega a un hito (30 días, 7 y el día que toca; lo que se repite cada menos de 5 meses, sin el de 30, y cada menos de 2, solo el día). Lógica en `src/lib/avisos-moto.ts` (tests en `tests/avisos-moto.test.ts`), página en `src/scripts/avisos-moto.ts`, envío en `api/avisos.ts`. Tabla `mantenimientos`, ligada a la sesión de probador y a la de la cuenta, de donde salen las motos; `avisado` guarda hasta qué hito se ha avisado de cada plazo y `mirado`, el último día. Si el envío falla, se reintenta al día siguiente. Rutas `/api/beta/mantenimiento` (GET y POST), `/quitar` y `/prueba`.
- Con dos lecturas separadas 14 días se calcula el ritmo y se estiman los kilómetros de hoy (120 días como mucho), siempre con «unos».

## Versiones

`0.X.Y` mientras esté en pruebas (la 1.0 será cuando deje de estarlo). La versión sale de `package.json` y se ve en el pie de la página, que enlaza a **`/logs`** (Novedades): esa página se genera al compilar a partir de `CHANGELOG.md` (`src/lib/changelog.ts`), así que lo que se escribe ahí es lo que lee la gente.

- **0.X.0**: algo nuevo que se nota (una función, un cambio de diseño, otra fuente de datos).
- **0.X.Y**: arreglos y ajustes.

Al preparar una versión, en la misma rama:

1. `npm version 0.X.Y --no-git-tag-version` (cambia `package.json` y `package-lock.json`).
2. Entrada nueva arriba del todo en `CHANGELOG.md` (`## 0.X.Y — AAAA-MM-DD` y una lista `- ...`; dentro solo vale `código`), en castellano y para quien usa la web (qué cambia, no cómo). `tests/version.test.ts` falla si falta y `tests/changelog.test.ts` si el formato o el orden están mal.
3. Tras fusionar la PR, etiqueta en el commit de fusión: `git tag -a v0.X.Y -m "motobrief 0.X.Y" && git push origin v0.X.Y`.

## Despliegue

La web se construye con el `Dockerfile` de este repo (los tests se ejecutan en el build: si fallan, no hay imagen) y la API con `api/Dockerfile` (mismo contexto: la raíz del repo). El `compose.yml` y las instrucciones de despliegue del servidor están en el repo de infraestructura (homelab), no aquí.

La CSP de nginx solo permite scripts, estilos y conexiones al propio dominio. Por eso Astro no incrusta CSS (`inlineStylesheets: 'never'`) ni scripts (`assetsInlineLimit: 0`; el `Dockerfile` falla si encuentra uno incrustado). Si algún día hace falta un recurso externo, hay que añadirlo a la CSP.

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
