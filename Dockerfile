# Build de la web (Astro estática) y servido con nginx sin privilegios.
# Los tests se ejecutan en el build: si fallan, no hay imagen nueva.

FROM node:24-alpine AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# La API es un workspace: su única dependencia (passkeys) la usan los tests
COPY api/package.json api/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm test && npm run build
# La CSP (script-src 'self') bloquea scripts incrustados: si Astro incrusta alguno, no hay imagen
RUN if grep -rlE '<script( type="module")?>' dist; then echo 'Script incrustado en el HTML: lo bloquearía la CSP' >&2; exit 1; fi

FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/prevision.conf /etc/nginx/prevision.conf
COPY --from=build /app/dist /usr/share/nginx/html
