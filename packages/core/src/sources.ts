import { parse } from "yaml";
import { z } from "zod";

export const REGIONS = ["de", "eu", "int", "us", "uk"] as const;
export const regionSchema = z.enum(REGIONS);
export type Region = z.infer<typeof regionSchema>;

const domainSchema = z
  .string()
  .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "domain must be lowercase, no scheme, no path");

export const sourceEntrySchema = z.object({
  domain: domainSchema,
  /** Only match URLs whose path starts with this (e.g. "/faktenfinder"). */
  pathPrefix: z
    .string()
    .regex(/^\/\S*$/, "pathPrefix must start with /")
    .optional(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  region: regionSchema,
  rationale: z.string().min(10),
  /** http(s) only: the link is shown to maintainers and must never be a `javascript:` URL. */
  evidence: z.url({ protocol: /^https?$/ }),
});
export type SourceEntry = z.infer<typeof sourceEntrySchema>;

export const blockEntrySchema = z.object({
  domain: domainSchema,
  rationale: z.string().min(10),
  /** http(s) only: the link is shown to maintainers and must never be a `javascript:` URL. */
  evidence: z.url({ protocol: /^https?$/ }),
});
export type BlockEntry = z.infer<typeof blockEntrySchema>;

export const sourcePolicySchema = z
  .object({
    version: z.string().min(1),
    sources: z.array(sourceEntrySchema).min(1),
    blocklist: z.array(blockEntrySchema),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    for (const s of p.sources) {
      const key = `${s.domain}${s.pathPrefix ?? ""}`;
      if (seen.has(key)) ctx.addIssue({ code: "custom", message: `duplicate source ${key}` });
      seen.add(key);
    }
    const blocked = new Set<string>();
    for (const b of p.blocklist) {
      if (blocked.has(b.domain))
        ctx.addIssue({ code: "custom", message: `duplicate blocklist entry ${b.domain}` });
      blocked.add(b.domain);
    }
    // A blocked domain must not overlap an allowed one, in either direction.
    for (const b of p.blocklist)
      for (const s of p.sources)
        if (domainMatches(s.domain, b.domain) || domainMatches(b.domain, s.domain))
          ctx.addIssue({
            code: "custom",
            message: `${s.domain} is on the source list but overlaps blocklisted ${b.domain}`,
          });
  });
export type SourcePolicy = z.infer<typeof sourcePolicySchema>;

/** True if `host` equals `domain` or is a subdomain of it. */
export function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Parse and validate the YAML text of `config/sources.yaml`. Throws with a readable message. */
export function parseSourcePolicy(yamlText: string): SourcePolicy {
  let raw: unknown;
  try {
    raw = parse(yamlText);
  } catch (e) {
    throw new Error(`sources.yaml is not valid YAML: ${e instanceof Error ? e.message : e}`, {
      cause: e,
    });
  }
  const result = sourcePolicySchema.safeParse(raw);
  if (!result.success) throw new Error(`Invalid source policy: ${z.prettifyError(result.error)}`);
  return result.data;
}

export type SourceLookup =
  | { status: "allowed"; entry: SourceEntry }
  | { status: "blocked"; entry: BlockEntry }
  | { status: "unknown" };

/**
 * Classify a URL against the policy. Only http(s) URLs can be allowed.
 * Blocklist wins; among matching entries the most specific one wins
 * (longest pathPrefix, then longest domain).
 */
export function lookupSource(policy: SourcePolicy, url: string): SourceLookup {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { status: "unknown" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { status: "unknown" };
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");

  const blocked = policy.blocklist.find((b) => domainMatches(host, b.domain));
  if (blocked) return { status: "blocked", entry: blocked };

  const path = parsed.pathname || "/";
  let best: SourceEntry | undefined;
  for (const s of policy.sources) {
    if (!domainMatches(host, s.domain)) continue;
    if (s.pathPrefix && !pathHasPrefix(path, s.pathPrefix)) continue;
    if (!best || specificity(s) > specificity(best)) best = s;
  }
  return best ? { status: "allowed", entry: best } : { status: "unknown" };
}

function pathHasPrefix(path: string, prefix: string): boolean {
  const p = prefix.replace(/\/$/, "");
  return path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}-`);
}

function specificity(s: SourceEntry): number {
  return (s.pathPrefix?.length ?? 0) * 1000 + s.domain.length;
}

/** Domains to hand to a search backend's include-domains filter, DE/EU first. */
export function allowedDomains(
  policy: SourcePolicy,
  opts: { regionOrder?: readonly Region[]; maxTier?: 1 | 2 | 3 } = {},
): string[] {
  const order = opts.regionOrder ?? REGIONS;
  const maxTier = opts.maxTier ?? 3;
  const rank = (r: Region) => order.indexOf(r);
  const entries = policy.sources
    .filter((s) => s.tier <= maxTier)
    .sort((a, b) => rank(a.region) - rank(b.region) || a.tier - b.tier);
  return [...new Set(entries.map((s) => s.domain))];
}
