# EZ-Factcheck: one image with the API and the built web app.
#   docker build -t ez-factcheck .
#   docker run -p 8788:8788 -v ezfc-data:/data ez-factcheck
# No key is needed to start: visitors bring their own (Settings page).

# ---- build: install, build the web app, bundle the server into one file
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @ez-factcheck/web build \
 && pnpm --filter @ez-factcheck/api bundle

# ---- run: Node, one file, static files, the source list. No package manager, no dev dependencies.
FROM node:24-alpine AS run
ENV NODE_ENV=production \
    PORT=8788 \
    WEB_DIST_DIR=/app/web \
    SOURCES_FILE=/app/config/sources.yaml \
    SHARE_DB_PATH=/data/share.db \
    SUGGEST_DB_PATH=/data/suggest.db
WORKDIR /app
COPY --from=build /repo/apps/api/dist/server.mjs ./server.mjs
COPY --from=build /repo/apps/web/dist ./web
COPY --from=build /repo/config/sources.yaml ./config/sources.yaml
# The data folder is the only place the app writes: share links and the suggestion queue.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8788)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
