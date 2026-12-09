FROM oven/bun:1.4.5 AS bun

FROM node:24-bookworm-slim AS base
WORKDIR /app

# ---- Build -------------------------------------------------------------------
FROM base AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run build \
  # Bundle the migration CLI so the runtime image needs no TypeScript tooling.
  && bun build scripts/practice-db.ts --target=node \
       --external knex --external better-sqlite3 \
       --outfile .next/standalone/practice-db.mjs \
  && cp -r public .next/standalone/ \
  && cp -r .next/static .next/standalone/.next/

# ---- Runtime -----------------------------------------------------------------
FROM base AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

COPY --from=build --chown=node:node /app/.next/standalone ./
# SQLite lives at the app's default path (.data/vertivet.sqlite3); mount a volume here.
RUN mkdir -p .data && chown node:node .data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"]

# Apply pending migrations, then start the server.
CMD ["sh", "-c", "node practice-db.mjs migrate && exec node server.js"]
