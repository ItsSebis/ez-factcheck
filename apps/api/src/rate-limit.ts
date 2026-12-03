/**
 * Abuse controls that live in the process: a token-bucket rate limiter and a concurrency limiter.
 * In-memory on purpose (Docker, one process); Workers use Cloudflare's rate limiting instead (M6b).
 * Keys are client identifiers and exist only in memory: nothing is written anywhere.
 */

export type Take = { ok: true } | { ok: false; retryAfterSec: number };

export class TokenBucketLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  constructor(
    private readonly opts: {
      /** Largest burst. */
      capacity: number;
      /** Tokens added per second. */
      refillPerSec: number;
      /** Memory bound: idle (full) buckets are dropped first, then the oldest. */
      maxKeys?: number;
    },
  ) {}

  take(key: string, nowMs: number = Date.now()): Take {
    const { capacity, refillPerSec } = this.opts;
    const b = this.buckets.get(key) ?? { tokens: capacity, at: nowMs };
    b.tokens = Math.min(capacity, b.tokens + ((nowMs - b.at) / 1000) * refillPerSec);
    b.at = nowMs;
    // Re-insert so Map order is least-recently-used first.
    this.buckets.delete(key);
    this.buckets.set(key, b);
    this.evict(nowMs);
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return { ok: true };
    }
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((1 - b.tokens) / refillPerSec)) };
  }

  get size(): number {
    return this.buckets.size;
  }

  private evict(nowMs: number): void {
    const max = this.opts.maxKeys ?? 10_000;
    if (this.buckets.size <= max) return;
    // A bucket that would be full again carries no information: forget it first.
    for (const [k, b] of this.buckets) {
      if (this.buckets.size <= max) return;
      const full =
        b.tokens + ((nowMs - b.at) / 1000) * this.opts.refillPerSec >= this.opts.capacity;
      if (full) this.buckets.delete(k);
    }
    for (const k of this.buckets.keys()) {
      if (this.buckets.size <= max) return;
      this.buckets.delete(k);
    }
  }
}

export type Acquire = { ok: true; release: () => void } | { ok: false; scope: "client" | "global" };

/** Caps how many checks run at once, per client and in total. */
export class ConcurrencyLimiter {
  private total = 0;
  private readonly perKey = new Map<string, number>();

  constructor(private readonly opts: { perKey: number; total: number }) {}

  acquire(key: string): Acquire {
    if (this.total >= this.opts.total) return { ok: false, scope: "global" };
    const n = this.perKey.get(key) ?? 0;
    if (n >= this.opts.perKey) return { ok: false, scope: "client" };
    this.total += 1;
    this.perKey.set(key, n + 1);
    let released = false;
    return {
      ok: true,
      release: () => {
        if (released) return;
        released = true;
        this.total -= 1;
        const left = (this.perKey.get(key) ?? 1) - 1;
        if (left <= 0) this.perKey.delete(key);
        else this.perKey.set(key, left);
      },
    };
  }

  get active(): number {
    return this.total;
  }
}
