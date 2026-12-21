# syntax=docker/dockerfile:1.7
# openNutrition: multi-stage build.
#   target "app"   (default) - the Next.js standalone server, small runtime image
#   target "tools"           - full dependencies for seeding, imports and migrations

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Liquibase (4.x: Apache License, PostgreSQL and MariaDB drivers included) and the Java it runs on
FROM liquibase/liquibase:4.33 AS liquibase

FROM deps AS tools
COPY --from=liquibase /opt/java/openjdk /opt/java/openjdk
COPY --from=liquibase /liquibase /opt/liquibase
ENV JAVA_HOME=/opt/java/openjdk PATH=/opt/liquibase:/opt/java/openjdk/bin:$PATH
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
CMD ["npm", "run", "db:migrate"]

FROM node:22-bookworm-slim AS app
WORKDIR /app
# NEXT_MANUAL_SIG_HANDLE: our own SIGTERM handler (src/instrumentation.ts) closes the database and exits 0
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 NEXT_MANUAL_SIG_HANDLE=true PORT=3000 HOSTNAME=0.0.0.0 AUTO_MIGRATE=true UPLOAD_DIR=/data/uploads
RUN groupadd -r app && useradd -r -g app -d /app app && mkdir -p /data/uploads && chown -R app:app /data
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
# AUTO_MIGRATE applies the SQL Liquibase generated (db/generated) and finishes drizzle-era databases (db/legacy-drizzle)
COPY --from=build --chown=app:app /app/db/generated ./db/generated
COPY --from=build --chown=app:app /app/db/legacy-drizzle ./db/legacy-drizzle
# Claude Code (photo analysis): the Agent SDK runs the native Claude Code CLI, an optional package the
# standalone trace leaves out, so the @anthropic-ai packages (SDK and its platform binary) come from the dependency install
COPY --from=deps --chown=app:app /app/node_modules/@anthropic-ai/ ./node_modules/@anthropic-ai/
USER app
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
