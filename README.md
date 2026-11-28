# motobrief.es

¿Llueve para ir en moto? Previsión de lluvia hora a hora en Barcelona, pensada para quien va en moto: si llueve, si puede llover y si el suelo sigue mojado.

Web estática con [Astro](https://astro.build) y Tailwind CSS. La previsión viene de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).

## Cómo está organizado

```
src/lib/forecast.ts            Formato propio de la previsión (lo único que conocen reglas y pantalla)
src/lib/api.ts                 Pide la previsión a /api/lluvia (lo único que la web sabe del servidor)
src/lib/sources/open-meteo.ts  Consulta a Open-Meteo y adaptador: respuesta -> formato propio
src/lib/rules.ts               Reglas del veredicto y umbrales (THRESHOLDS)
src/lib/view.ts                Qué horas se enseñan (hoy desde ahora, mañana de 6 a 23 h)
src/lib/render.ts              Pinta la previsión en la página (en el navegador)
src/lib/zones.ts               Zonas disponibles
src/lib/time.ts                Hora local de la zona y formato de fechas
deploy/nginx.conf              nginx de producción: web estática + /api/lluvia con caché
Dockerfile                     Imagen: build (con tests) + nginx sin privilegios
tests/                         Tests de reglas y adaptador (node --test), con datos de ejemplo en tests/fixtures/
```

- **Otra fuente de datos**: un adaptador nuevo en `src/lib/sources/` que devuelva un `Forecast`.
- **Cambiar cuándo cuenta como lluvia**: `THRESHOLDS` en `src/lib/rules.ts`.
- **Otra zona**: una entrada en `src/lib/zones.ts`.
- Los imports entre archivos de `src/lib/` llevan la extensión `.ts`: los tests los ejecuta Node directamente, sin Vite.

## La previsión: `/api/lluvia`

La web pide la previsión a `/api/lluvia`, que devuelve la respuesta de Open-Meteo para la consulta de `openMeteoPath()` (`src/lib/sources/open-meteo.ts`):

- **Desarrollo** (`npm run dev` y `npm run preview`): el proxy de Vite (`astro.config.mjs`) la reenvía a Open-Meteo.
- **Producción** (`deploy/nginx.conf`): nginx la reenvía con caché de 15 minutos, así Open-Meteo recibe la consulta como mucho cuatro veces por hora, venga quien venga. Detalles:
  - La consulta es fija: los parámetros del visitante se ignoran, así que no sirve como proxy abierto.
  - A Open-Meteo no le llega nada del visitante (ni IP, ni cookies, ni navegador).
  - Si Open-Meteo falla, se sirve la última respuesta buena.
  - Si cambia `openMeteoPath()`, hay que cambiar la consulta de `deploy/nginx.conf`: `tests/deploy.test.ts` falla si no coinciden.

Open-Meteo es gratis para webs sin publicidad ni suscripciones (máx. 10.000 llamadas/día) y exige enlazar Open-Meteo y la licencia CC BY 4.0 junto a los datos. Si algún día hay anuncios, hace falta su plan de pago u otra fuente.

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
