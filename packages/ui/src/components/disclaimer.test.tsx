import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { afterEach, describe, expect, it } from "vitest";
import { fixtures } from "@ez-factcheck/core";
import i18n from "../i18n/index";
import de from "../locales/de.json";
import en from "../locales/en.json";
import { toMarkdown } from "../lib/export";
import { Disclaimer } from "./Disclaimer";
import { ResultView } from "./ResultView";

const result = fixtures[0]!.result;
const html = (node: React.ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
const doc = (out: string) => parseHTML(`<!doctype html><html><body>${out}</body></html>`).document;

/** The three things a reader must be told, per language: own third-party providers, no liability, no oracle. */
const MUST_SAY = {
  en: [
    /AI model and a web search service that you chose and pay for/,
    /no responsibility or liability/,
    /not a truth oracle/,
  ],
  de: [
    /KI-Modell und einem Websuche-Dienst/,
    /keine Verantwortung und keine Haftung/,
    /kein Wahrheitsorakel/,
  ],
} as const;

afterEach(() => i18n.changeLanguage("en"));

describe("disclaimer", () => {
  for (const lang of ["en", "de"] as const) {
    it(`the closing note of a result says "not an oracle" once, in one spelling (${lang})`, async () => {
      await i18n.changeLanguage(lang);
      const d = doc(html(<ResultView result={result} />));
      const limits = d.querySelector('section[aria-labelledby="lim-h"]')!;
      const note = limits.textContent ?? "";
      const hits = note.match(/oracle|orakel/gi) ?? [];
      expect(hits).toHaveLength(1);
      expect(note).not.toMatch(/Wahrheits-Orakel/);
    });
  }
  for (const lang of ["en", "de"] as const) {
    it(`the result page says all three things before the first verdict (${lang})`, async () => {
      await i18n.changeLanguage(lang);
      const d = doc(html(<ResultView result={result} />));
      const box = d.querySelector('section[aria-labelledby="disc-h"]');
      expect(box).not.toBeNull();
      for (const re of MUST_SAY[lang]) expect(box?.textContent).toMatch(re);
      // It comes before the claims, so it is read before any verdict badge.
      const claims = d.getElementById("facts-h") ?? d.querySelector('[id^="entry-"]');
      expect(claims).not.toBeNull();
      const order = box!.compareDocumentPosition(claims!);
      expect(order & 4 /* DOCUMENT_POSITION_FOLLOWING */).toBeTruthy();
    });
    it(`the list and compact variants carry the same message (${lang})`, async () => {
      await i18n.changeLanguage(lang);
      const list = doc(html(<Disclaimer variant="list" />));
      expect(list.querySelectorAll("li").length).toBe(3);
      const compact = doc(html(<Disclaimer variant="compact" href="https://x.example/#/about" />));
      expect(compact.querySelector('[role="note"]')?.textContent).toContain(
        lang === "en" ? "without warranty" : "ohne Gewähr",
      );
      expect(compact.querySelector("a")?.getAttribute("target")).toBe("_blank");
    });
  }

  it("is in the markdown export", () => {
    const md = toMarkdown(result, (k) => (en as Record<string, string>)[k] ?? k);
    expect(md).toContain(en["disclaimer.short"]);
  });
  it("is not empty or untranslated in either language", () => {
    for (const k of Object.keys(en).filter((k) => k.startsWith("disclaimer."))) {
      const e = (en as Record<string, string>)[k]!;
      const g = (de as Record<string, string>)[k];
      expect(e.length, k).toBeGreaterThan(10);
      expect(g, k).toBeTruthy();
      expect(g, k).not.toBe(e);
    }
  });
});
