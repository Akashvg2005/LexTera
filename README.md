# LexTera

AI-native LaTeX workspace for the web.

## Workspace Layout

- `packages/shared` — Zod schemas, prototype limits, safe path normalization, Tectonic/TeX log parser, and adapter interfaces.
- `apps/api` — Fastify API service with structured logging, `requestId`, Drizzle PostgreSQL schema & initial SQL migration, and swappable adapters (Auth, Storage/R2, Queue/Redis, AI).
- `apps/worker` — Isolated 3-stage Tectonic compile worker (Prepare → Non-root offline Compile → Finalize & Cleanup) with a non-root `Dockerfile`.
- `apps/web` — Next.js App Router web shell (Vercel-ready) displaying live API readiness.
- `docs/phase0-limits-and-decisions.md` — Baseline prototype limits and open PRD decisions.

## Local Quickstart (Phase 0)

> Requires Node.js 22+ and Docker (optional for running PostgreSQL, Redis, and MinIO locally).

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
3. *(Optional)* Start local stand-in infrastructure (PostgreSQL, Redis, MinIO):
   ```bash
   docker compose up -d
   ```
   Or run the API with zero external services using in-memory stand-ins:
   `STORAGE_MODE=memory QUEUE_MODE=memory AUTH_MODE=dev`
4. Build, typecheck, and test:
   ```bash
   npm run build
   npm run typecheck
   npm test
   ```
5. Start services (separate terminals):
   ```bash
   npm run dev:api
   npm run dev:worker
   npm run dev:web
   ```

## Security Design Notes (Phase 0)

- **Zero provider keys in frontend:** AI adapters run strictly inside `apps/api`.
- **Offline Tectonic compilation:** `apps/worker` executes `tectonic` with `--only-cached` (offline pinned bundle), `--untrusted`, non-root user, strict timeout, and unconditional temp workspace cleanup.
- **Path traversal protection:** `normalizeProjectPath()` rejects `..`, absolute paths, drive letters, null bytes, and control characters before any file/ZIP operation.
- **Private short-lived storage URLs:** R2/MinIO bucket is private; presigned URLs expire after `signedUrlTtlSeconds` (default 300s).

## Note on Package Manager

This repository uses **npm workspaces** (compatible with Node 22/24 out of the box) since `pnpm` is not preinstalled in the local environment. All internal dependencies use `"*"` so switching to `pnpm` later requires minimal changes.
