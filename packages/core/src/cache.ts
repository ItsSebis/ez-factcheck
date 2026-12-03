import type { Claim } from "./schema.js";

/**
 * Claim cache (PLAN.md M4): a checked claim's verdict is reused for a while, which saves search
 * and model calls when the same claim comes up again. Privacy by construction:
 * - the key is a SHA-256 hash of the normalised claim text plus everything that changes the answer;
 * - the value holds only the verdict, confidence, the templated explanation and the public
 *   sources, never the claim text, the user's text, or anything that identifies a user;
 * - only `true` and `false` verdicts are stored. `misleading` carries a free-text note written
 *   about the claim, and `unverifiable` is often a retrieval miss that a retry could fix.
 */
export type CachedClaim = {
  verdict: "true" | "false";
  confidence: Claim["confidence"];
  explanation: string;
  sources: Claim["sources"];
};

export interface ClaimCache {
  get(key: string): CachedClaim | undefined | Promise<CachedClaim | undefined>;
  set(key: string, value: CachedClaim): void | Promise<void>;
}

/** Lower-case, collapse whitespace, strip punctuation and quotes: trivial rewording hits the same entry. */
export function normalizeClaimText(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}\s%.,-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      // A sentence-final full stop or comma is not part of the claim ("5,7" keeps its comma).
      .replace(/[.,\s]+$/, "")
  );
}

export async function claimCacheKey(parts: {
  text: string;
  language: string;
  refPeriod: string | undefined;
  policyVersion: string;
  models: { extract: string; verify: string; judge: string };
}): Promise<string> {
  const material = JSON.stringify([
    normalizeClaimText(parts.text),
    parts.language,
    parts.refPeriod ?? "",
    parts.policyVersion,
    parts.models.verify,
    parts.models.judge,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** In-process TTL + LRU cache. Gone on restart, which is fine for a cost saver. */
export class MemoryClaimCache implements ClaimCache {
  private readonly map = new Map<string, { value: CachedClaim; expires: number }>();

  constructor(private readonly opts: { ttlMs: number; maxEntries: number; now?: () => number }) {}

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  get(key: string): CachedClaim | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh recency, not the expiry.
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: CachedClaim): void {
    this.map.delete(key);
    this.map.set(key, { value, expires: this.now() + this.opts.ttlMs });
    while (this.map.size > this.opts.maxEntries) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  get size(): number {
    return this.map.size;
  }
}
