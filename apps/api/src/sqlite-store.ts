import { DatabaseSync } from "node:sqlite";
import type { Store } from "@ez-factcheck/core";

/**
 * Share links in a SQLite file (Docker: on a mounted volume). Node's built-in driver, so no native
 * dependency. Expired rows are removed when read and on every write; the table is capped.
 */
export function createSqliteStore(path: string, maxEntries = 2000, now = Date.now): Store {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, expires INTEGER NOT NULL, seq INTEGER NOT NULL)",
  );
  const sweep = db.prepare("DELETE FROM kv WHERE expires <= ?");
  const upsert = db.prepare(
    "INSERT OR REPLACE INTO kv (k, v, expires, seq) VALUES (?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM kv))",
  );
  const trim = db.prepare(
    "DELETE FROM kv WHERE k IN (SELECT k FROM kv ORDER BY seq DESC LIMIT -1 OFFSET ?)",
  );
  const select = db.prepare("SELECT v, expires FROM kv WHERE k = ?");
  const remove = db.prepare("DELETE FROM kv WHERE k = ?");
  return {
    put(key, value, ttlMs) {
      sweep.run(now());
      upsert.run(key, value, now() + ttlMs);
      trim.run(maxEntries);
    },
    get(key) {
      const row = select.get(key) as { v: string; expires: number } | undefined;
      if (!row) return undefined;
      if (row.expires <= now()) {
        remove.run(key);
        return undefined;
      }
      return row.v;
    },
    delete(key) {
      return Number(remove.run(key).changes) > 0;
    },
  };
}
