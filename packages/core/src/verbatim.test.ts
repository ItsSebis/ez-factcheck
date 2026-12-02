import { describe, expect, it } from "vitest";
import { normalizeForMatch, preparePage, verifyPassage } from "./verbatim.js";

const page = `Die Zahl der Beschäftigten  stieg im Jahr 2024 auf 46,1 Millionen.
Das ist ein „Rekordwert“ – so das Statistische Bundesamt. Mehr dazu­ im Bericht.`;

describe("normalizeForMatch", () => {
  it("folds whitespace, case, quotes, dashes and invisible characters", () => {
    expect(normalizeForMatch("  A\n\tB  ")).toBe("a b");
    expect(normalizeForMatch("„x“ ‘y’ «z»")).toBe('"x" \'y\' "z"');
    expect(normalizeForMatch("a–b—c")).toBe("a-b-c");
    expect(normalizeForMatch("so­ft​ly")).toBe("softly");
  });
});

describe("verifyPassage", () => {
  it("accepts an exact passage regardless of whitespace, quotes and case", () => {
    expect(verifyPassage("stieg im Jahr 2024 auf 46,1 Millionen", page).ok).toBe(true);
    expect(verifyPassage('ein "Rekordwert" - so das Statistische Bundesamt', page).ok).toBe(true);
    expect(verifyPassage("DIE ZAHL DER BESCHÄFTIGTEN STIEG", page).ok).toBe(true);
  });
  it("ignores surrounding quotation marks", () => {
    expect(verifyPassage("„Die Zahl der Beschäftigten stieg im Jahr 2024“", page).ok).toBe(true);
  });
  it("rejects a passage that is not on the page", () => {
    const r = verifyPassage("Die Zahl der Beschäftigten sank im Jahr 2024 auf 40 Millionen", page);
    expect(r).toEqual({ ok: false, reason: "not_found" });
  });
  it("rejects a changed number (fabricated citation)", () => {
    expect(verifyPassage("stieg im Jahr 2024 auf 47,1 Millionen", page).ok).toBe(false);
  });
  it("rejects empty and too-short passages", () => {
    expect(verifyPassage("   ", page)).toEqual({ ok: false, reason: "empty" });
    expect(verifyPassage("der", page)).toEqual({ ok: false, reason: "too_short" });
  });
  it("allows elisions only when every fragment appears in order", () => {
    expect(
      verifyPassage("Die Zahl der Beschäftigten stieg … im Jahr 2024 auf 46,1 Millionen", page),
    ).toEqual({
      ok: true,
      fragments: 2,
    });
    expect(
      verifyPassage("im Jahr 2024 auf 46,1 Millionen [...] Die Zahl der Beschäftigten stieg", page)
        .ok,
    ).toBe(false);
    expect(
      verifyPassage("Die Zahl der Beschäftigten stieg ... und fiel wieder stark ab", page).ok,
    ).toBe(false);
  });
  it("does not let a short fragment sneak in next to a long one", () => {
    expect(verifyPassage("Die Zahl der Beschäftigten stieg ... im", page)).toEqual({
      ok: false,
      reason: "too_short",
    });
  });
  it("works with a prepared page and gives the same answer", () => {
    const prepared = preparePage(page);
    expect(verifyPassage("stieg im Jahr 2024 auf 46,1 Millionen", prepared)).toEqual(
      verifyPassage("stieg im Jahr 2024 auf 46,1 Millionen", page),
    );
  });
  it("is not fooled by passages that only match across the empty page", () => {
    expect(verifyPassage("some passage that is long enough", "").ok).toBe(false);
  });
});
