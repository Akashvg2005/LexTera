/**
 * Per-user sliding-window rate limiter for AI endpoints (PRD §8).
 * Backed by in-memory timestamps (single-instance dev) or swappable Redis store.
 */
export class AiRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequestsPerMinute: number,
    private readonly windowMs = 60_000,
  ) {}

  consume(userId: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(userId) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequestsPerMinute) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000),
      );
      this.hits.set(userId, recent);
      return { allowed: false, retryAfterSeconds };
    }

    recent.push(now);
    this.hits.set(userId, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
