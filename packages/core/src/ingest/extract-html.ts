import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

type Doc = ReturnType<typeof parseHTML>["document"];
/** linkedom returns untyped node lists; this is the part of an element we use. */
type El = { tagName: string; textContent: string | null; querySelector(s: string): unknown };
const all = (root: { querySelectorAll(s: string): unknown }, sel: string): El[] =>
  Array.from(root.querySelectorAll(sel) as Iterable<El>);

export type PageProblem =
  /** The site asks for a subscription or login before showing the article. */
  | "paywall"
  /** The site refused automated access (captcha, bot protection, access denied). */
  | "blocked"
  /** The page text is built by JavaScript; there is nothing to read in the HTML. */
  | "needs_javascript"
  /** A page was read but holds too little text to check. */
  | "too_short"
  /** Readability found no article (a front page, a search page, a login form). */
  | "not_article";

export type PageExtract =
  | {
      ok: true;
      title: string;
      /** og:site_name, else the host name. */
      publisher: string;
      author?: string;
      /** ISO date or date-time when the page states one. */
      date?: string;
      /** Main text, paragraphs separated by a blank line. */
      text: string;
      /** The text was cut at `maxChars`. */
      truncated: boolean;
      /** Set when the page looks partly hidden behind a paywall: text is probably only a teaser. */
      partial?: "paywall";
    }
  | { ok: false; problem: PageProblem };

const MIN_TEXT_CHARS = 300;
const MAX_LINK_DENSITY = 0.5;
/** A paywall page that still yields this much text is probably a long teaser, not the article. */
const PAYWALL_TEASER_MAX = 2500;

const BLOCK_MARKERS =
  /just a moment\.\.\.|attention required|access denied|verify you are (a )?human|are you a robot|captcha|cf-chl|enable javascript and cookies|unusual traffic|bot detection|zugriff verweigert|sind sie ein roboter/i;
const PAYWALL_MARKERS =
  /subscribe to (continue|read)|subscribers only|sign in to read|become a (member|subscriber)|weiterlesen mit|jetzt abonnieren|zum weiterlesen|bezahlschranke|plus-artikel|nur für abonnenten|digital-abo|lesen sie weiter mit|metered paywall/i;
const NEEDS_JS =
  /enable javascript|javascript (is )?(required|disabled)|please turn on javascript|<noscript[^>]*>[^<]{20,}/i;

function metaContent(doc: Doc, ...names: string[]): string | undefined {
  for (const n of names) {
    const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
    const v = el?.getAttribute("content")?.trim();
    if (v) return v;
  }
  return undefined;
}

/** Collect JSON-LD objects (arrays and @graph flattened). Bad JSON is skipped. */
function jsonLd(doc: Doc): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const add = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") {
      out.push(v as Record<string, unknown>);
      add((v as Record<string, unknown>)["@graph"]);
    }
  };
  for (const s of all(doc, 'script[type="application/ld+json"]')) {
    try {
      add(JSON.parse(s.textContent ?? ""));
    } catch {
      // ignore malformed structured data
    }
  }
  return out;
}

function normalizeDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  // Keep date-only precision when that is all the page gave.
  return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : d.toISOString();
}

function nameOf(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (Array.isArray(v)) return nameOf(v[0]);
  if (v && typeof v === "object") return nameOf((v as { name?: unknown }).name);
  return undefined;
}

/** Visible text of Readability's cleaned article, one paragraph per block element. */
function blocksToText(contentHtml: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${contentHtml}</body></html>`);
  const parts: string[] = [];
  const blocks = all(document, "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption");
  for (const el of blocks) {
    // A blockquote that contains paragraphs is handled through those paragraphs.
    if (el.tagName === "BLOCKQUOTE" && el.querySelector("p")) continue;
    if (el.tagName === "LI" && el.querySelector("p")) continue;
    const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t) parts.push(t);
  }
  if (parts.length === 0) return (document.body.textContent ?? "").replace(/\s+/g, " ").trim();
  return parts.join("\n\n");
}

/** Share of the text that sits inside links: a front page or index is mostly links, an article is not. */
export function linkDensity(contentHtml: string): number {
  const { document } = parseHTML(`<!doctype html><html><body>${contentHtml}</body></html>`);
  const total = (document.body.textContent ?? "").replace(/\s+/g, " ").trim().length;
  if (total === 0) return 0;
  const linked = all(document, "a").reduce(
    (n, a) => n + (a.textContent ?? "").replace(/\s+/g, " ").trim().length,
    0,
  );
  return linked / total;
}

/** Cut at a paragraph boundary at or below `max`; falls back to a hard cut. */
export function truncateAtParagraph(
  text: string,
  max: number,
): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.lastIndexOf("\n\n", max);
  return {
    text: (cut > max * 0.5 ? text.slice(0, cut) : text.slice(0, max)).trimEnd(),
    truncated: true,
  };
}

/**
 * Main text, title, publisher and date of a web page, or the reason it cannot be read.
 * Pure JS (linkedom + Readability): runs in Node and on Workers. Hidden elements are dropped by
 * Readability, so text a page hides from readers does not reach the model.
 */
export function extractPage(
  html: string,
  pageUrl: string,
  opts: { maxChars?: number } = {},
): PageExtract {
  try {
    return extractUnsafe(html, pageUrl, opts.maxChars ?? 8000);
  } catch {
    // The parser can throw on broken markup; that is "nothing readable", not a crash.
    return { ok: false, problem: "not_article" };
  }
}

function extractUnsafe(html: string, pageUrl: string, maxChars: number): PageExtract {
  const { document } = parseHTML(html);
  const host = (() => {
    try {
      return new URL(pageUrl).hostname.replace(/^www\./, "");
    } catch {
      return pageUrl;
    }
  })();
  const bodyText = (document.body?.textContent ?? "").replace(/\s+/g, " ").trim();
  const lower = `${document.title} ${bodyText.slice(0, 4000)}`;
  const ld = jsonLd(document);

  const article = new Readability(document, { charThreshold: 200, keepClasses: false }).parse();
  const text = article?.content ? blocksToText(article.content) : "";
  // Index pages and link lists (tagesschau overview 0.98, Bundesregierung news 0.88) against
  // articles (0.00 to 0.17 on the samples): such a page is a list of teasers, not something to check.
  if (article?.content && linkDensity(article.content) > MAX_LINK_DENSITY)
    return { ok: false, problem: "not_article" };

  const looksPaywalled =
    ld.some((o) => o["isAccessibleForFree"] === false || o["isAccessibleForFree"] === "False") ||
    PAYWALL_MARKERS.test(bodyText);

  if (text.length < MIN_TEXT_CHARS) {
    if (BLOCK_MARKERS.test(lower) && bodyText.length < 3000)
      return { ok: false, problem: "blocked" };
    if (looksPaywalled) return { ok: false, problem: "paywall" };
    if (NEEDS_JS.test(html) || bodyText.length < 200)
      return { ok: false, problem: "needs_javascript" };
    return { ok: false, problem: article ? "too_short" : "not_article" };
  }

  const articleLd = ld.find((o) => /Article|Posting/.test(String(o["@type"] ?? "")));
  const title =
    metaContent(document, "og:title") ?? article?.title?.trim() ?? document.title?.trim() ?? host;
  const publisher =
    metaContent(document, "og:site_name") ??
    nameOf(articleLd?.["publisher"]) ??
    article?.siteName?.trim() ??
    host;
  const author =
    nameOf(articleLd?.["author"]) ??
    metaContent(document, "author", "article:author") ??
    article?.byline?.trim();
  const date = normalizeDate(
    metaContent(
      document,
      "article:published_time",
      "datePublished",
      "date",
      "dc.date",
      "DC.date.issued",
    ) ??
      (typeof articleLd?.["datePublished"] === "string" ? articleLd["datePublished"] : undefined) ??
      document.querySelector("time[datetime]")?.getAttribute("datetime") ??
      undefined,
  );

  const cut = truncateAtParagraph(text, maxChars);
  return {
    ok: true,
    title: title.slice(0, 300),
    publisher: publisher.slice(0, 120),
    ...(author ? { author: author.slice(0, 120) } : {}),
    ...(date ? { date } : {}),
    text: cut.text,
    truncated: cut.truncated,
    ...(looksPaywalled && text.length < PAYWALL_TEASER_MAX ? { partial: "paywall" as const } : {}),
  };
}

/** Problems a fetch can already tell from the HTTP status, before any HTML is parsed. */
export function problemFromStatus(status: number): PageProblem | undefined {
  if (status === 401 || status === 402) return "paywall";
  if (status === 403 || status === 429 || status === 451 || status === 503) return "blocked";
  return undefined;
}
