#!/bin/sh
# Genera los PNG de public/ (iconos de la app) a partir de los SVG de assets/. La imagen al
# compartir, public/og.png, sale de la portada: tools/generar-og.sh.
# Usa Chromium en un contenedor temporal; ejecutar desde la raíz del repo:
#     sh tools/generar-imagenes.sh
set -eu
docker run --rm -v "$PWD":/app -w /app node:24-alpine sh -euc '
  apk add -q chromium font-noto >/dev/null
  shot() { # svg ancho alto salida [transparente]
    bg=""; [ "${5:-}" = transparente ] && bg="--default-background-color=00000000"
    html=/tmp/page.html
    printf "<!doctype html><style>html,body{margin:0}img{display:block;width:%spx;height:%spx}</style><img src=\"file:///app/%s\">" "$2" "$3" "$1" > $html
    chromium-browser --headless --no-sandbox --disable-gpu --hide-scrollbars $bg \
      --allow-file-access-from-files --window-size="$2,$3" --screenshot="/app/$4" "file://$html" >/dev/null 2>&1
    echo "$4"
  }
  shot assets/icon-rounded.svg 192 192 public/icon-192.png transparente
  shot assets/icon-rounded.svg 512 512 public/icon-512.png transparente
  shot assets/icon.svg 512 512 public/icon-maskable-512.png
  shot assets/icon.svg 180 180 public/apple-touch-icon.png
  chown 1000:1000 public/*.png
'
