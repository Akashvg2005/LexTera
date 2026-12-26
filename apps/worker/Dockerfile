# Multi-stage isolated, non-root Tectonic compile worker image (PRD §9).
FROM node:22-bookworm-slim AS builder

WORKDIR /app
COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/worker/package.json apps/worker/

RUN npm install --workspace=@lextera/shared --workspace=@lextera/worker --include-workspace-root

COPY packages/shared packages/shared
COPY apps/worker apps/worker

RUN npm run build --workspace=@lextera/shared && npm run build --workspace=@lextera/worker

FROM node:22-bookworm-slim AS runtime

ARG TECTONIC_VERSION=0.15.0

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      libfontconfig1 \
      libfreetype6 \
      libgraphite2-3 \
      libharfbuzz0b \
      libicu72 \
      libssl3 \
      zlib1g \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/tectonic-${TECTONIC_VERSION}-x86_64-unknown-linux-gnu.tar.gz" \
     | tar -xz -C /usr/local/bin tectonic \
  && chmod 0755 /usr/local/bin/tectonic \
  && useradd --system --create-home --uid 10001 --shell /usr/sbin/nologin lextera

# Pre-create read-only bundle/cache dirs and writable ephemeral work root.
RUN mkdir -p /opt/lextera/tectonic-bundle /opt/lextera/tectonic-cache /tmp/lextera-compile \
  && chown -R lextera:lextera /tmp/lextera-compile

WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/apps/worker/package.json ./apps/worker/package.json

ENV NODE_ENV=production \
    TECTONIC_BIN=/usr/local/bin/tectonic \
    TECTONIC_BUNDLE_DIR=/opt/lextera/tectonic-bundle \
    TECTONIC_CACHE_DIR=/opt/lextera/tectonic-cache \
    COMPILE_WORK_ROOT=/tmp/lextera-compile

# Run strictly as non-root user. Deploy with network egress disabled during compile.
USER 10001:10001

CMD ["node", "apps/worker/dist/index.js"]
