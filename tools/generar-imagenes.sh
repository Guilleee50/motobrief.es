#!/bin/sh
# Genera los PNG de public/ (iconos de la app) a partir de assets/logo.png (1024 px, a sangre).
# Los favicon SVG son dibujos aparte, más sencillos. La imagen al compartir, public/og.png, sale
# de la portada: tools/generar-og.sh.
# Usa ImageMagick en un contenedor temporal; ejecutar desde la raíz del repo:
#     sh tools/generar-imagenes.sh
# Si cambia el dibujo, subir también el ?v= de los iconos (Layout.astro, navidad.ts, sw.js y
# manifest.webmanifest): Cloudflare y los navegadores los guardan 4 horas.
set -eu
im() {
  docker run --rm --network none -u 1000:1000 -v "$PWD":/app -w /app --entrypoint convert dpokidov/imagemagick:7.1.1-15 "$@"
}
# Esquinas redondeadas y fuera transparente (purpose "any")
redondo() { # tamaño salida
  im assets/logo.png \( -size 1024x1024 xc:black -fill white -draw 'roundrectangle 0,0 1023,1023 230,230' \) \
    -alpha off -compose CopyOpacity -composite -filter Lanczos -resize "$1x$1" -strip "$2"
}
# A sangre: iOS y Android recortan ellos
entero() {
  im assets/logo.png -filter Lanczos -resize "$1x$1" -strip "$2"
}
redondo 192 public/icon-192.png
redondo 512 public/icon-512.png
entero 512 public/icon-maskable-512.png
entero 180 public/apple-touch-icon.png
