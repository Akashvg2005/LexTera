FROM node:22-bookworm-slim AS builder

WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/

RUN npm install --workspace=@lextera/shared --workspace=@lextera/api --include-workspace-root

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build --workspace=@lextera/shared && npm run build --workspace=@lextera/api

FROM node:22-bookworm-slim AS runtime

RUN useradd --system --create-home --uid 10001 --shell /usr/sbin/nologin lextera

WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/src/db/migrations ./apps/api/src/db/migrations

ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=8080

USER 10001:10001
EXPOSE 8080

CMD ["node", "apps/api/dist/index.js"]
