/**
 * Storage behind a small interface (PLAN.md section 3): Node uses memory or a SQLite file, Workers
 * will use KV or D1 (M6b). Values are opaque strings with a time to live. What callers put in is
 * their business; the share route stores a validated result and nothing else (no keys, no inputs
 * beyond what the result itself contains, no user identifiers).
 */
export interface Store {
  put(key: string, value: string, ttlMs: number): void | Promise<void>;
  /** Undefined when missing or expired. */
  get(key: string): string | undefined | Promise<string | undefined>;
  delete(key: string): boolean | Promise<boolean>;
}

/** In-process store with expiry and a size cap (oldest entries go first). */
export class MemoryStore implements Store {
  private readonly map = new Map<string, { value: string; expires: number }>();
  constructor(private readonly opts: { maxEntries?: number; now?: () => number } = {}) {}
  private now(): number {
    return (this.opts.now ?? Date.now)();
  }
  put(key: string, value: string, ttlMs: number): void {
    this.map.delete(key);
    this.map.set(key, { value, expires: this.now() + ttlMs });
    const max = this.opts.maxEntries ?? 1000;
    while (this.map.size > max) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }
  get(key: string): string | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }
  delete(key: string): boolean {
    return this.map.delete(key);
  }
}
