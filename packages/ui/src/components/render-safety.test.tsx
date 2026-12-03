import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import type { Claim, Result } from "@ez-factcheck/core";
import { fixtures } from "@ez-factcheck/core";
import i18n from "../i18n/index";
import { Facts } from "./Facts";
import { HighlightedText } from "./HighlightedText";
import { SourceCard } from "./SourceCard";

const XSS = `<img src=x onerror="alert(1)"><script>alert(2)</script>`;
const base = fixtures[0]!.result;

function claimWith(over: Partial<Claim>): Claim {
  const c = base.claims[0]!;
  return { ...c, ...over };
}
const html = (node: React.ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
/** Parse what React produced: there must be no live script/img/iframe element and no event handler or script link anywhere. */
const noLiveMarkup = (out: string) => {
  const { document } = parseHTML(`<!doctype html><html><body>${out}</body></html>`);
  expect(document.querySelectorAll("script, img, iframe, object, embed, style, link").length).toBe(
    0,
  );
  for (const el of Array.from(document.querySelectorAll("*") as Iterable<Element>)) {
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name.toLowerCase().startsWith("on"), `${el.tagName} ${attr.name}`).toBe(false);
      if (attr.name === "href" || attr.name === "src")
        expect(attr.value.trim().toLowerCase().startsWith("javascript:")).toBe(false);
    }
  }
};

describe("rendering untrusted result text", () => {
  it("the checker itself catches live markup", () => {
    expect(() => noLiveMarkup('<p><img src="x" onerror="alert(1)"></p>')).toThrow();
    expect(() => noLiveMarkup('<a href="javascript:alert(1)">x</a>')).toThrow();
    expect(() => noLiveMarkup("<p>&lt;img onerror=x&gt;</p>")).not.toThrow();
  });

  it("escapes markup in claims, explanations, source titles, publishers and passages", () => {
    const claim = claimWith({
      text: XSS,
      explanation: XSS,
      sources: [
        {
          title: XSS,
          publisher: XSS,
          url: "https://example.org/a",
          tier: 1,
          stance: "supports",
          passage: XSS,
        },
      ],
    });
    const out = html(<Facts claims={[claim]} activeId={null} onJump={() => {}} />);
    noLiveMarkup(out);
    expect(out).toContain("&lt;img");
  });

  it("a javascript: source URL is shown as text, never as a link", () => {
    const c = claimWith({
      sources: [
        {
          title: "Quelle",
          publisher: "x",
          url: "javascript:alert(1)",
          tier: 1,
          stance: "supports",
          passage: "p",
        },
      ],
    });
    const out = html(<Facts claims={[c]} activeId={null} onJump={() => {}} />);
    expect(out).not.toMatch(/href="javascript:/i);
    expect(out).toContain("Quelle");
    // real links keep rel=noopener
    const ok = html(
      <Facts
        claims={[
          claimWith({
            sources: [
              {
                title: "T",
                publisher: "p",
                url: "https://example.org/a",
                tier: 1,
                stance: "supports",
                passage: "p",
              },
            ],
          }),
        ]}
        activeId={null}
        onJump={() => {}}
      />,
    );
    expect(ok).toContain('href="https://example.org/a"');
    expect(ok).toContain('rel="noopener noreferrer"');
  });

  it("escapes the highlighted original text", () => {
    const r: Result = { ...base, text: XSS, claims: [], opinions: [] };
    noLiveMarkup(html(<HighlightedText result={r} activeId={null} onSelect={() => {}} />));
  });

  it("escapes the source card of a page or screenshot", () => {
    const out = html(
      <SourceCard
        source={{
          kind: "image",
          platform: XSS,
          author: XSS,
          handle: XSS,
          date: XSS,
          context: XSS,
          title: XSS,
          url: XSS,
          notes: [],
        }}
      />,
    );
    noLiveMarkup(out);
  });
});
