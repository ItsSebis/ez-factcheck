import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import i18n from "../i18n/index";
import type { Suggestion } from "../lib/admin";
import { DEFAULT_SETTINGS } from "@ez-factcheck/ui";
import { Entry } from "./AdminPage";

const XSS = `<img src=x onerror="alert(1)"><script>alert(2)</script>`;

const hostile: Suggestion = {
  host: "evil.example",
  exampleUrl: "javascript:alert(1)",
  exampleTitle: XSS,
  hits: 3,
  firstSeen: "2026-12-01T00:00:00Z",
  lastSeen: "2026-12-02T00:00:00Z",
  status: "pending",
  assessment: {
    neutrality: XSS,
    trackRecord: XSS,
    transparency: XSS,
    nature: XSS,
    evidence: [{ about: "transparency", quote: XSS, url: "javascript:alert(3)" }],
    proposedTier: "1",
    proposedRegion: "de",
    summary: XSS,
    droppedQuotes: 0,
    pagesRead: 1,
  },
};

describe("admin entry renders untrusted site text as text", () => {
  const out = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ul>
        <Entry s={hostile} token="t" settings={DEFAULT_SETTINGS} onChange={() => undefined} />
      </ul>
    </I18nextProvider>,
  );
  const { document } = parseHTML(`<!doctype html><html><body>${out}</body></html>`);

  it("creates no live elements or handlers", () => {
    expect(document.querySelectorAll("script, img, iframe, object, embed, style").length).toBe(0);
    for (const el of Array.from(document.querySelectorAll("*") as Iterable<Element>))
      for (const attr of Array.from(el.attributes))
        expect(attr.name.toLowerCase().startsWith("on")).toBe(false);
  });
  it("makes no javascript: link, and still shows the text", () => {
    for (const a of Array.from(document.querySelectorAll("a") as Iterable<Element>))
      expect((a.getAttribute("href") ?? "").toLowerCase().startsWith("javascript:")).toBe(false);
    expect(out).toContain("&lt;script&gt;");
  });
});
