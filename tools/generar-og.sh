#!/bin/sh
# Genera public/og.png (imagen al compartir el enlace) a partir de la portada. Necesita la web en
# marcha; por ejemplo, la vista previa. Desde la raíz del repo:
#     sh tools/generar-og.sh <contenedor de la web>
# Si cambia el paisaje de la portada, volver a lanzarlo.
set -eu
docker run --rm --network "container:$1" -v "$PWD":/app node:24-alpine sh -euc '
  apk add -q chromium >/dev/null
  mkdir /t && cp /app/tools/generar-og.mjs /t && cd /t
  npm i --silent puppeteer-core >/dev/null
  node generar-og.mjs http://127.0.0.1:8080
  chown 1000:1000 /app/public/og.png
'
