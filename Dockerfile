# Google's Cloud Build trigger uses the legacy builder without BuildKit:
# do not use RUN --mount, secrets or other BuildKit-only syntax here.
FROM node:22-bookworm-slim AS backend-deps
WORKDIR /usr/src/app
COPY backend/hwb/package*.json ./
# postgres declares cds-dk as an optional build-time peer; npm retains it via the lockfile.
# Runtime deployment uses the CAP API and does not need that SDK or its HANA tooling.
RUN npm ci --omit=dev --no-audit --no-fund \
    && rm -rf node_modules/@sap/cds-dk \
    && test ! -d node_modules/@sap/cds-dk \
    && test ! -d node_modules/@cap-js/sqlite \
    && node -e "require('@sap/cds')" \
    && npm cache clean --force

FROM backend-deps AS model-builder
ENV NODE_ENV=production
COPY backend/hwb/db ./db
COPY backend/hwb/srv ./srv
COPY backend/hwb/app ./app
COPY backend/hwb/util/compileRuntimeModel.js ./util/compileRuntimeModel.js
RUN node util/compileRuntimeModel.js /runtime/csn.json

FROM node:22-bookworm-slim AS ui5-builder
WORKDIR /ui5
COPY backend/hwb/app/frontendhwb/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/hwb/app/frontendhwb ./
RUN npm run build

FROM node:22-bookworm-slim AS expo-web-builder
WORKDIR /usr/src/expo-app
# Google's existing Docker trigger does not pass build arguments.
ARG EXPO_PUBLIC_BACKEND_URL=https://app.harzer-wander-buddy.de
ENV EXPO_PUBLIC_BACKEND_URL=${EXPO_PUBLIC_BACKEND_URL}
RUN test -n "${EXPO_PUBLIC_BACKEND_URL}"
COPY app/package*.json ./
COPY app/patches ./patches
RUN npm ci --no-audit --no-fund

FROM expo-web-builder AS expo-web-exporter
# Public client configuration is injected per environment at export time.
ARG EXPO_PUBLIC_SUPABASE_URL
ARG EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS
ENV EXPO_PUBLIC_SUPABASE_URL=${EXPO_PUBLIC_SUPABASE_URL}
ENV EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
ENV EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS=${EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS}
COPY app ./
RUN npx --no-install expo export --platform web --max-workers 2
COPY backend/hwb/util/precompressRnWeb.js /tmp/precompressRnWeb.js
RUN node /tmp/precompressRnWeb.js dist && rm /tmp/precompressRnWeb.js

FROM debian:bookworm-slim AS static-assets
COPY backend/hwb/app /source-app
COPY --from=ui5-builder /ui5/dist /ui5-dist
RUN mkdir -p /assets/frontendhwb \
    && cp -a /source-app/index.html /source-app/dependencies /source-app/pbc /assets/ \
    && cp -a /source-app/frontendhwb/webapp /assets/frontendhwb/ \
    && cp -a /ui5-dist /assets/frontendhwb/dist \
    && rm -rf /assets/frontendhwb/webapp/test /assets/frontendhwb/webapp/localService \
        /assets/frontendhwb/dist/test /assets/frontendhwb/dist/localService

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS runtime
# Keep `node util/deployProduction.js` and `docker exec ... node` usable.
ENV PATH=/nodejs/bin:/usr/bin:/bin
ENTRYPOINT []
ENV NODE_ENV=production
WORKDIR /usr/src/app
COPY --chown=65532:65532 --from=backend-deps /usr/src/app/node_modules ./node_modules
# .cdsrc.json keeps ssl.rejectUnauthorized in camelCase; CDS_* env vars would lowercase it.
# Host, user and password come from the deployment environment (backend/hwb/README.md, "Database").
COPY --chown=65532:65532 backend/hwb/package.json backend/hwb/.cdsrc.json ./
# CAP looks for init.js next to the model sources; the runtime model is srv/csn.json.
COPY --chown=65532:65532 backend/hwb/db/init.js ./srv/init.js
COPY --chown=65532:65532 backend/hwb/srv/*.js ./srv/
COPY --chown=65532:65532 backend/hwb/catalogue/special-stamps.json backend/hwb/catalogue/special-stamp-key-aliases.json ./catalogue/
COPY --chown=65532:65532 backend/hwb/catalogue/avatars ./catalogue/avatars
COPY --chown=65532:65532 --from=model-builder /runtime/csn.json ./srv/csn.json
COPY --chown=65532:65532 --from=static-assets /assets ./app
COPY --chown=65532:65532 backend/hwb/util/deployDatabase.js backend/hwb/util/normalizeWalkingTimes.js backend/hwb/util/secureCapDataApi.sql backend/hwb/util/deployProduction.js backend/hwb/util/startProduction.js backend/hwb/util/runAccountDeletionJob.js ./util/
COPY --chown=65532:65532 --from=expo-web-exporter /usr/src/expo-app/dist ./app/rnweb
EXPOSE 4004
CMD ["node", "util/startProduction.js"]
