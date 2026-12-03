import type { Store } from "@ez-factcheck/core";

/** The part of a Cloudflare KV namespace we use (no dependency on the Workers type package). */
export type KvNamespace = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

/**
 * Share links and the suggestion queue on Cloudflare KV, behind the same `Store` interface as the
 * memory and SQLite stores. KV expires entries itself (minimum 60 seconds). It is eventually
 * consistent: a link can take up to a minute to appear in another region, and two writers can
 * overwrite each other (fine for share links, which are written once; the suggestion queue is
 * best-effort on Workers).
 */
export function createKvStore(kv: KvNamespace): Store {
  return {
    async put(key, value, ttlMs) {
      await kv.put(key, value, { expirationTtl: Math.max(60, Math.ceil(ttlMs / 1000)) });
    },
    async get(key) {
      return (await kv.get(key)) ?? undefined;
    },
    async delete(key) {
      const existed = (await kv.get(key)) !== null;
      if (existed) await kv.delete(key);
      return existed;
    },
  };
}
