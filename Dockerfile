# syntax=docker/dockerfile:1
# One workspace install, three images: --target api | web | site

FROM node:24-alpine AS base
RUN npm install -g pnpm@9.15.4
WORKDIR /app
# Manifests first, so dependency layers stay cached while only source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/site/package.json apps/site/
RUN pnpm install --frozen-lockfile > /dev/null
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps

# --- API (app.preppr.ninesun.de/api, proxied by the web image) ---
FROM base AS api
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "--import", "tsx", "src/server.ts"]

# --- Web app (app.preppr.ninesun.de) ---
FROM base AS web-build
WORKDIR /app/apps/web
RUN NG_CLI_ANALYTICS=false pnpm exec ng build

FROM nginx:1.27-alpine AS web
COPY docker/nginx-security.conf /etc/nginx/snippets/security.conf
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist/web/browser /usr/share/nginx/html
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://localhost/ > /dev/null || exit 1

# --- Landing page (preppr.ninesun.de) ---
FROM base AS site-build
WORKDIR /app/apps/site
RUN NG_CLI_ANALYTICS=false pnpm exec ng build

FROM nginx:1.27-alpine AS site
COPY docker/nginx-security.conf /etc/nginx/snippets/security.conf
COPY docker/nginx-site.conf /etc/nginx/conf.d/default.conf
COPY --from=site-build /app/apps/site/dist/site/browser /usr/share/nginx/html
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://localhost/ > /dev/null || exit 1
