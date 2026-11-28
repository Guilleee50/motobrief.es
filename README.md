# motobrief.es

¿Llueve para ir en moto? Previsión de lluvia hora a hora en Barcelona, pensada para quien va en moto: si llueve, si puede llover y si el suelo sigue mojado.

Web estática con [Astro](https://astro.build) y Tailwind CSS. La previsión viene de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).

## Cómo está organizado

```
src/lib/forecast.ts            Formato propio de la previsión (lo único que conocen reglas y pantalla)
src/lib/sources/open-meteo.ts  Adaptador: respuesta de Open-Meteo -> formato propio
src/lib/rules.ts               Reglas del veredicto y umbrales (THRESHOLDS)
src/lib/render.ts              Pinta la previsión en la página (en el navegador)
src/lib/zones.ts               Zonas disponibles
src/lib/time.ts                Hora local de la zona y formato de fechas
src/fixtures/                  Datos de ejemplo con el formato de Open-Meteo
tests/                         Tests de reglas y adaptador (node --test)
```

- **Otra fuente de datos**: un adaptador nuevo en `src/lib/sources/` que devuelva un `Forecast`.
- **Cambiar cuándo cuenta como lluvia**: `THRESHOLDS` en `src/lib/rules.ts`.
- **Otra zona**: una entrada en `src/lib/zones.ts`.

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
