# Phase 0 — Prototype Limits & Open Decisions

This file tracks baseline prototype limits configured in `packages/shared/src/limits.ts` and open items from the LexTera PRD v1.0 draft.

## Baseline Prototype Limits

| Limit | Default | Notes |
|---|---|---|
| Single text file max | 5 MB | Enforced on autosave & ZIP import |
| Binary asset max | 20 MB | Images, PDFs, fonts uploaded to R2 |
| ZIP import max | 50 MB compressed / 150 MB uncompressed | Zip-bomb ratio guard: 100:1 |
| Max entries per project | 1,000 | Files + folders |
| Compile timeout | 60 s | Typical article target: `< 15 s` (benchmark in Phase 4) |
| Signed R2 URL TTL | 300 s | Minted only after resource authz |
| Autosave debounce | 1,500 ms | Within PRD 1–2 s target |
| AI rate limit | 20 req/min/user | Redis sliding window in Phase 5 |
| AI max output tokens | 4,096 | Per request |
| AI max tool iterations | 6 | Guard against runaway tool loops |
| AI safety ceiling (P0) | 500,000 tokens/mo/user | Until P1 plan tiers replace it |

## Pending Companion Specs & Decisions

1. Reconcile against *LexTera Engineering Specification v1.0* and *Phase 0 Setup* docs when added to repo.
2. Confirm soft-delete recovery window (proposed: 30 days) and retention/deletion policy (before Phase 2/launch).
3. Finalize pinned Tectonic package bundle contents (before Phase 4).
4. Choose initial AI provider(s) and verify zero-training/retention terms (before Phase 5).
5. Finalize Phase 6 proposal contract (single vs. multi-file atomicity, diff format) before Phase 6.
6. Confirm pricing, plan limits, billing provider, and template licenses (P1).
