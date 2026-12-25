# API de probadores y cuentas (node:sqlite, node:http y node:crypto; una sola dependencia,
# @simplewebauthn/server, para comprobar las passkeys, con su versión en el package-lock.json de la raíz).
# Se construye desde la raíz del repo (contexto ./src en el compose de homelab).
# La misma imagen sirve para seis contenedores: motobrief-api (server.ts, por defecto),
# motobrief-avisos (avisos.ts), motobrief-correos (correos.ts), motobrief-acierto
# (acierto.ts) motobrief-gasolineras (gasolineras.ts) y motobrief-trafico (trafico.ts); los tres últimos, también con /salud en el 8081.
# Todos usan las reglas de la web (src/lib).
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
# Solo lo de la API: ni Astro ni el resto de la web
RUN npm ci --workspace=api --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app/api
COPY --from=deps /app/node_modules /app/node_modules
COPY api/package.json api/db.ts api/server.ts api/http.ts api/cuentas.ts api/cuenta-http.ts api/passkeys.ts api/cli.ts api/push.ts api/avisos.ts api/acierto.ts api/estaciones-aemet.ts api/gasolineras.ts api/carretera.ts api/trafico.ts api/carreteras-rutas.json api/carreteras-trayectos.json api/correos.ts api/topes.ts api/quedadas.ts api/quedada-avisos.ts ./
COPY src/lib /app/src/lib
# /data es el volumen de la base de datos: al crearse hereda este dueño (node, 1000)
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production NODE_OPTIONS=--disable-warning=ExperimentalWarning
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:8081/salud').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.ts"]
