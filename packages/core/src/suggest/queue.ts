import type { Store } from "../store.js";
import { lookupSource, type SourcePolicy } from "../sources.js";
import type { UnlistedHit } from "../search.js";

/**
 * Source suggestions (PLAN.md M5b). A domain that search turned up but the policy neither lists nor
 * blocks may be proposed for review. It is never cited. The queue stores only what a reviewer
 * needs: domain, one example page (url and title, both public), counts and dates, the assessment
 * and the decision. No claim text, no input text, no user identifier, no key.
 */
export type Verdict3 = "1" | "2" | "3" | "unclear";

export type Assessment = {
  neutrality: string;
  trackRecord: string;
  transparency: string;
  nature: "primary" | "secondary" | "mixed" | "unclear";
  /** Short quotes from the fetched pages, each verified word for word in code. */
  evidence: { about: string; quote: string; url: string }[];
  proposedTier: Verdict3;
  proposedRegion: "de" | "eu" | "int" | "us" | "uk" | "unclear";
  summary: string;
  /** Quotes the model gave that were not on the fetched pages (dropped). */
  droppedQuotes: number;
  pagesRead: number;
};

export type SuggestionStatus = "pending" | "rejected" | "blocked" | "accepted";

export type Suggestion = {
  host: string;
  exampleUrl: string;
  exampleTitle: string;
  /** Checks (distinct requests) in which the domain showed up. */
  hits: number;
  firstSeen: string;
  lastSeen: string;
  status: SuggestionStatus;
  assessment?: Assessment;
  assessedAt?: string;
  decidedAt?: string;
};

const KEY = "suggest:queue";
const FOREVER_MS = 10 * 365 * 86_400_000;
const HOST = /^[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;

/** Control characters become spaces, whitespace is collapsed, the length is capped. */
const clean = (s: string, max: number) =>
  Array.from(s, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** Validate what a search hit gives us. Anything odd is dropped, not stored. */
export function sanitizeHit(hit: UnlistedHit): UnlistedHit | undefined {
  const host = hit.host.toLowerCase();
  if (host.length > 100 || !HOST.test(host)) return undefined;
  let url: URL;
  try {
    url = new URL(hit.url);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.username || url.password) return undefined;
  // Query strings and fragments can carry tracking or session data: keep the page, not those.
  url.search = "";
  url.hash = "";
  const href = url.href.slice(0, 500);
  return { host, url: href, title: clean(hit.title, 200) || host };
}

export class SuggestionQueue {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: Store,
    private readonly opts: { maxEntries?: number; now?: () => Date } = {},
  ) {}

  /** Serialise read-modify-write cycles: the store holds the whole queue under one key. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async load(): Promise<Suggestion[]> {
    const raw = await this.store.get(KEY);
    if (!raw) return [];
    try {
      const v: unknown = JSON.parse(raw);
      return Array.isArray(v) ? (v as Suggestion[]) : [];
    } catch {
      return [];
    }
  }

  private async save(list: Suggestion[]): Promise<void> {
    await this.store.put(KEY, JSON.stringify(list), FOREVER_MS);
  }

  private now(): string {
    return (this.opts.now ?? (() => new Date()))().toISOString();
  }

  async list(): Promise<Suggestion[]> {
    return (await this.load()).sort(
      (a, b) => b.hits - a.hits || b.lastSeen.localeCompare(a.lastSeen),
    );
  }

  async get(host: string): Promise<Suggestion | undefined> {
    return (await this.load()).find((s) => s.host === host);
  }

  /**
   * One check counts once per domain. Domains the policy now lists or blocks are skipped, and so
   * are domains already decided (a rejected domain is not suggested again).
   */
  record(policy: SourcePolicy, hits: readonly UnlistedHit[]): Promise<number> {
    return this.exclusive(async () => {
      const list = await this.load();
      const max = this.opts.maxEntries ?? 200;
      let touched = 0;
      for (const raw of hits) {
        const hit = sanitizeHit(raw);
        if (!hit || lookupSource(policy, hit.url).status !== "unknown") continue;
        const known = list.find((s) => s.host === hit.host);
        if (known) {
          if (known.status !== "pending") continue;
          known.hits += 1;
          known.lastSeen = this.now();
          touched += 1;
          continue;
        }
        if (list.length >= max) {
          // Full: make room by dropping the weakest pending entry, never a decision.
          const weakest = list
            .filter((s) => s.status === "pending")
            .sort((a, b) => a.hits - b.hits || a.lastSeen.localeCompare(b.lastSeen))[0];
          if (!weakest) continue;
          list.splice(list.indexOf(weakest), 1);
        }
        const t = this.now();
        list.push({
          host: hit.host,
          exampleUrl: hit.url,
          exampleTitle: hit.title,
          hits: 1,
          firstSeen: t,
          lastSeen: t,
          status: "pending",
        });
        touched += 1;
      }
      if (touched > 0) await this.save(list);
      return touched;
    });
  }

  setAssessment(host: string, assessment: Assessment): Promise<boolean> {
    return this.exclusive(async () => {
      const list = await this.load();
      const s = list.find((x) => x.host === host);
      if (!s) return false;
      s.assessment = assessment;
      s.assessedAt = this.now();
      await this.save(list);
      return true;
    });
  }

  decide(host: string, status: Exclude<SuggestionStatus, "pending">): Promise<boolean> {
    return this.exclusive(async () => {
      const list = await this.load();
      const s = list.find((x) => x.host === host);
      if (!s) return false;
      s.status = status;
      s.decidedAt = this.now();
      await this.save(list);
      return true;
    });
  }
}
