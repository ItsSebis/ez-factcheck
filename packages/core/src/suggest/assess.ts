import { parseHTML } from "linkedom";
import { PROMPTS } from "../prompts/generated.js";
import { assessSchema } from "../pipeline/schemas.js";
import { tag, untrustedBlock } from "../pipeline/untrusted.js";
import type { LLMProvider } from "../providers/types.js";
import { safeFetch, type SafeFetchOptions } from "../ingest/safe-fetch.js";
import { preparePage, verifyPassage } from "../verbatim.js";
import type { Assessment } from "./queue.js";

const PAGE_CHARS = 3500;
/** Where a site usually says who it is. Best effort: a missing page is just skipped. */
const ABOUT_PATHS = [
  "/",
  "/impressum",
  "/about",
  "/ueber-uns",
  "/about-us",
  "/editorial-standards",
];

type Node = { textContent: string | null; remove(): void };

/** Visible text of an HTML page: no scripts, styles or hidden templates. Never throws. */
export function pageText(html: string, max = PAGE_CHARS): string {
  try {
    // A bare fragment has no <body> for the parser to hang its text on.
    const { document } = parseHTML(
      /<body[\s>]/i.test(html) ? html : `<html><body>${html}</body></html>`,
    );
    for (const el of Array.from(
      document.querySelectorAll("script, style, noscript, template, svg, iframe") as Iterable<Node>,
    ))
      el.remove();
    const text = (document.body?.textContent ?? document.documentElement?.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return text.slice(0, max);
  } catch {
    return "";
  }
}

function hasGrounds(evidence: Assessment["evidence"]): boolean {
  const about = new Set(evidence.map((e) => e.about));
  return about.size >= 2 && (about.has("transparency") || about.has("track_record"));
}

export type AssessInput = {
  llm: LLMProvider;
  model: string;
  host: string;
  exampleUrl: string;
  fetch: SafeFetchOptions["fetch"];
};

/**
 * Fetch a few pages of the site through the SSRF-safe connector, let a model rate it, then check
 * every quote in code. The result is a hint for a human, never an approval: quotes that are not on
 * the fetched pages are dropped, and a tier proposal with no verified quote becomes "unclear".
 */
export async function assessDomain(args: AssessInput): Promise<Assessment> {
  const urls = [args.exampleUrl, ...ABOUT_PATHS.map((p) => `https://${args.host}${p}`)].filter(
    (u, i, a) => a.indexOf(u) === i,
  );

  const pages: { url: string; text: string }[] = [];
  for (const url of urls) {
    try {
      const page = await safeFetch(url, { fetch: args.fetch, timeoutMs: 8000, maxBytes: 600_000 });
      const text = page.contentType.startsWith("text/plain")
        ? page.text.slice(0, PAGE_CHARS)
        : pageText(page.text);
      // Pages that redirected somewhere else are not this site's own words.
      let sameSite = false;
      try {
        const h = new URL(page.finalUrl).hostname.toLowerCase().replace(/^www\./, "");
        sameSite = h === args.host || h.endsWith(`.${args.host}`);
      } catch {
        sameSite = false;
      }
      if (sameSite && text.length >= 80) pages.push({ url: page.finalUrl, text });
    } catch {
      // unreachable, blocked or not a page: skip
    }
  }

  if (pages.length === 0)
    return {
      neutrality: "unclear",
      trackRecord: "unclear",
      transparency: "unclear",
      nature: "unclear",
      evidence: [],
      proposedTier: "unclear",
      proposedRegion: "unclear",
      summary: "No page of this site could be read, so nothing could be assessed.",
      droppedQuotes: 0,
      pagesRead: 0,
    };

  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.assess,
    input: untrustedBlock(
      tag("title", `Domain under review: ${args.host}`),
      ...pages.map((p) => `<document>${tag("title", p.url)}${tag("passage", p.text)}</document>`),
    ),
    schema: assessSchema,
    schemaName: "assess",
    maxTokens: 4000,
    // Long input: without a cap, gpt-5-nano reasons for minutes (see M3 report, long pages).
    reasoningEffort: "low",
  });

  const prepared = new Map(pages.map((p) => [p.url, preparePage(p.text)]));
  const evidence: Assessment["evidence"] = [];
  let dropped = 0;
  for (const e of data.evidence.slice(0, 6)) {
    // The quote must be word for word on the page it names, and that page must be one we read.
    const page = prepared.get(e.url);
    if (page && verifyPassage(e.quote, page).ok)
      evidence.push({ about: e.about, quote: e.quote.slice(0, 400), url: e.url });
    else dropped += 1;
  }
  return {
    neutrality: data.neutrality.slice(0, 400),
    trackRecord: data.track_record.slice(0, 400),
    transparency: data.transparency.slice(0, 400),
    nature: data.nature,
    evidence,
    // A tier needs verified quotes about at least two different points, one of them about who is
    // behind the site or its editorial rules. Menu text under "neutrality" does not carry a tier.
    proposedTier: hasGrounds(evidence) ? data.proposed_tier : "unclear",
    proposedRegion: data.proposed_region,
    summary: data.summary.slice(0, 600),
    droppedQuotes: dropped,
    pagesRead: pages.length,
  };
}
