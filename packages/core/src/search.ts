import type { RunBudget } from "./providers/budget.js";
import type { SearchHit, SearchProvider } from "./providers/types.js";
import {
  allowedDomains,
  lookupSource,
  type Region,
  type SourceEntry,
  type SourcePolicy,
} from "./sources.js";

/** A hit from an allow-listed domain, with the policy entry that allowed it. */
export type ListedHit = SearchHit & { entry: SourceEntry; host: string };

/** A hit from a domain that is neither listed nor blocked. Never cited; kept for source suggestions (M5b). */
export type UnlistedHit = { host: string; url: string; title: string };

export type FilteredHits = {
  allowed: ListedHit[];
  unlisted: UnlistedHit[];
  /** Hits dropped because the domain is on the blocklist. */
  blocked: number;
};

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/**
 * The safety net after query-time restriction: keep only hits the policy allows, report
 * the rest. Unlisted hits carry only domain, url and title (no claim or input text).
 */
export function filterHits(policy: SourcePolicy, hits: readonly SearchHit[]): FilteredHits {
  const allowed: ListedHit[] = [];
  const unlisted = new Map<string, UnlistedHit>();
  let blocked = 0;
  const seenUrls = new Set<string>();
  for (const hit of hits) {
    if (seenUrls.has(hit.url)) continue;
    seenUrls.add(hit.url);
    const host = hostOf(hit.url);
    if (!host) continue;
    const found = lookupSource(policy, hit.url);
    if (found.status === "allowed") allowed.push({ ...hit, entry: found.entry, host });
    else if (found.status === "blocked") blocked += 1;
    else if (!unlisted.has(host)) unlisted.set(host, { host, url: hit.url, title: hit.title });
  }
  return { allowed, unlisted: [...unlisted.values()], blocked };
}

export type ClaimSearchResult = {
  hits: ListedHit[];
  unlisted: UnlistedHit[];
  blocked: number;
  /** Searches actually issued for this claim (0 to 2). */
  searches: number;
  /** Upstream engines that did not answer (SearXNG): the hits may be incomplete. */
  degraded: string[];
  queries: string[];
  /** Set when the run's search budget stopped us before a hit was found. */
  skipped?: "budget";
};

/**
 * Search budget logic (PLAN.md 3c): one search per claim; a second, reformulated query only
 * when the first returned no allow-listed hit. Every search counts against the run budget.
 */
export async function searchForClaim(args: {
  provider: SearchProvider;
  policy: SourcePolicy;
  budget: RunBudget;
  query: string;
  reformulate?: () => string | Promise<string>;
  max?: number;
  region?: Region;
  regionOrder?: readonly Region[];
  /**
   * Highest tier to search for and return. Default 2: Tier-3 sources can never decide a verdict,
   * and searching them lets them crowd primary sources out of the top results.
   */
  maxTier?: 1 | 2 | 3;
}): Promise<ClaimSearchResult> {
  const maxTier = args.maxTier ?? 2;
  const domains = allowedDomains(args.policy, {
    maxTier,
    ...(args.regionOrder ? { regionOrder: args.regionOrder } : {}),
  });
  const out: ClaimSearchResult = {
    hits: [],
    unlisted: [],
    blocked: 0,
    searches: 0,
    degraded: [],
    queries: [],
  };
  const seenUnlisted = new Set<string>();

  const attempt = async (query: string): Promise<boolean> => {
    if (!args.budget.tryReserveSearch()) {
      out.skipped = "budget";
      return false;
    }
    out.searches += 1;
    out.queries.push(query);
    const res = await args.provider.search(query, {
      allowedDomains: domains,
      max: args.max ?? 5,
      ...(args.region ? { region: args.region } : {}),
    });
    args.budget.recordSearchCredits(res.credits);
    for (const d of res.degraded ?? []) if (!out.degraded.includes(d)) out.degraded.push(d);
    const filtered = filterHits(args.policy, res.hits);
    out.blocked += filtered.blocked;
    for (const u of filtered.unlisted)
      if (!seenUnlisted.has(u.host)) {
        seenUnlisted.add(u.host);
        out.unlisted.push(u);
      }
    // Path rules can still turn a domain-level match into Tier 3 (e.g. tagesschau.de outside /faktenfinder).
    const usable = filtered.allowed.filter((h) => h.entry.tier <= maxTier);
    out.hits.push(...usable);
    return usable.length > 0;
  };

  if (await attempt(args.query)) return out;
  if (args.reformulate) {
    const second = (await args.reformulate()).trim();
    if (second && second !== args.query) await attempt(second);
  }
  return out;
}

/**
 * Source discovery (PLAN.md M5b): one open-web search whose hits are sorted by the policy. Listed
 * and blocked hits are ignored; the rest is returned as domain, url and title only. Nothing from
 * here can be cited: the result type has no passage, snippet or content.
 */
export async function discoverUnlisted(args: {
  provider: SearchProvider;
  policy: SourcePolicy;
  budget: RunBudget;
  query: string;
  max?: number;
  /** Domains kept, in search rank order. Real searches return mostly SEO sites: keep the queue small. */
  maxDomains?: number;
}): Promise<{ unlisted: UnlistedHit[]; searches: number }> {
  if (!args.budget.tryReserveSearch()) return { unlisted: [], searches: 0 };
  const res = await args.provider.search(args.query, {
    allowedDomains: [],
    max: args.max ?? 10,
    discovery: true,
  });
  args.budget.recordSearchCredits(res.credits);
  return {
    unlisted: filterHits(args.policy, res.hits).unlisted.slice(0, args.maxDomains ?? 5),
    searches: 1,
  };
}
