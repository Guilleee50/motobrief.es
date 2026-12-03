# API de invitaciones (Node sin dependencias: node:sqlite y node:http).
# Se construye desde la raíz del repo (contexto ./src en el compose de homelab).
FROM node:24-alpine
WORKDIR /app
COPY api/db.ts api/server.ts api/cli.ts ./
# /data es el volumen de la base de datos: al crearse hereda este dueño (node, 1000)
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production NODE_OPTIONS=--disable-warning=ExperimentalWarning
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:8081/salud').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.ts"]
