import { Readability } from "@mozilla/readability";

export type PageText = {
  title: string;
  url: string;
  text: string;
  /** The page had more text than the limit. */
  truncated: boolean;
  method: "article" | "fallback";
};

type El = {
  tagName: string;
  textContent: string | null;
  innerHTML: string;
  querySelectorAll(s: string): Iterable<El>;
  cloneNode(deep: boolean): El;
  remove(): void;
};
type Doc = {
  title: string;
  documentElement: El;
  body: El | null;
  location?: { href: string };
  createElement(tag: string): El;
  cloneNode(deep: boolean): unknown;
  querySelector(s: string): El | null;
};

const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,dd,dt";
const NOISE =
  "script,style,noscript,template,nav,aside,footer,form,button,select,dialog,svg,iframe,[aria-hidden='true'],[hidden]";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Paragraph-like blocks of an element, one per line pair, consecutive repeats and fragments dropped. */
function paragraphs(root: El): string[] {
  const out: string[] = [];
  for (const el of Array.from(root.querySelectorAll(BLOCKS))) {
    // A list item or block that holds other blocks would repeat their text.
    if (Array.from(el.querySelectorAll(BLOCKS)).length > 0) continue;
    const t = clean(el.textContent ?? "");
    if (t.length < 2 || t === out[out.length - 1]) continue;
    out.push(t);
  }
  return out;
}

/** Cut at a paragraph boundary at most `max` characters in (a paragraph longer than `max` is cut mid-way). */
export function truncateParagraphs(
  parts: string[],
  max: number,
): { text: string; truncated: boolean } {
  let text = "";
  for (const p of parts) {
    const next = text ? `${text}\n\n${p}` : p;
    if (next.length > max) {
      if (!text) return { text: p.slice(0, max).trimEnd(), truncated: true };
      return { text, truncated: true };
    }
    text = next;
  }
  return { text, truncated: false };
}

/**
 * The text of the page's main content. Readability first (the same library the server uses for links);
 * if it finds no article, the biggest of article, main or the body, without navigation and the like.
 * Works on a copy: the visible page is never touched. Runs inside the page (see extract-entry.ts).
 */
export function extractPage(doc: Doc, maxChars: number): PageText {
  const title = clean(doc.title ?? "");
  const url = doc.location?.href ?? "";
  let parts: string[] = [];
  let method: PageText["method"] = "fallback";
  try {
    const article = new Readability(doc.cloneNode(true) as never).parse();
    if (article && (article.textContent ?? "").length >= 300) {
      const holder = doc.createElement("div");
      holder.innerHTML = article.content ?? "";
      parts = paragraphs(holder);
      method = "article";
    }
  } catch {
    // fall through to the fallback
  }
  if (parts.length === 0) {
    const copy = doc.documentElement.cloneNode(true);
    for (const n of Array.from(copy.querySelectorAll(NOISE))) n.remove();
    const candidates = Array.from(copy.querySelectorAll("article, main, [role='main']"));
    const root =
      candidates.sort((a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0))[0] ??
      copy;
    parts = paragraphs(root);
  }
  const cut = truncateParagraphs(parts, maxChars);
  return { title, url, text: cut.text, truncated: cut.truncated, method };
}
