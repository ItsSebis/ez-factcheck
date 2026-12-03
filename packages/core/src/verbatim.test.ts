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

  describe("gap limit (spliced quotes)", () => {
    // Two tables in one document: the header of the first, the numbers of the second.
    const TABLE_PAGE =
      "Eckwerte des Arbeitsmarktes - Jahreszahlen - Deutschland 2018 bis 2022 " +
      "Arbeitslose 2.267.000 2.695.000 2.613.000 2.418.000 " +
      "x".repeat(2000) +
      " Eckwerte des Arbeitsmarktes - Jahreszahlen - Westdeutschland 2018 bis 2022 " +
      "Arbeitslosenquoten bezogen auf alle zivilen Erwerbspersonen insgesamt 4,8 4,7 5,6 5,4 5,0";
    const spliced =
      "Eckwerte des Arbeitsmarktes - Jahreszahlen - Deutschland 2018 bis 2022 ... " +
      "Arbeitslosenquoten bezogen auf alle zivilen Erwerbspersonen insgesamt 4,8 4,7 5,6 5,4 5,0";

    it("accepts the splice by default (legacy behaviour) and rejects it with a gap limit", () => {
      expect(verifyPassage(spliced, TABLE_PAGE).ok).toBe(true);
      expect(verifyPassage(spliced, TABLE_PAGE, { maxGapChars: 300 })).toEqual({
        ok: false,
        reason: "spliced",
      });
    });
    it("rejects an elision that crosses a break marker in the source, even a short one", () => {
      const snippet =
        "Die Arbeitslosenquote lag 2021 bei 5,7 Prozent im Jahresdurchschnitt. [...] " +
        "Im Westen lag die Quote bei 5,4 Prozent im Jahresdurchschnitt.";
      const q =
        "Die Arbeitslosenquote lag 2021 bei 5,7 Prozent im Jahresdurchschnitt. ... " +
        "Im Westen lag die Quote bei 5,4 Prozent im Jahresdurchschnitt.";
      expect(verifyPassage(q, snippet, { maxGapChars: 300 }).ok).toBe(false);
    });
    it("allows an elision that skips a sentence inside one chunk", () => {
      const snippet =
        "Die Arbeitslosenquote lag 2021 bei 5,7 Prozent. Das war ein Rückgang gegenüber 2020. " +
        "Im Jahr 2022 sank sie weiter auf 5,3 Prozent im Jahresdurchschnitt.";
      const q =
        "Die Arbeitslosenquote lag 2021 bei 5,7 Prozent. ... " +
        "Im Jahr 2022 sank sie weiter auf 5,3 Prozent im Jahresdurchschnitt.";
      expect(verifyPassage(q, snippet, { maxGapChars: 300 })).toEqual({ ok: true, fragments: 2 });
    });
    it("a single contiguous passage is unaffected, and not-found stays not-found", () => {
      expect(
        verifyPassage("Arbeitslose 2.267.000 2.695.000 2.613.000", TABLE_PAGE, { maxGapChars: 300 })
          .ok,
      ).toBe(true);
      expect(
        verifyPassage(
          "etwas ganz anderes steht hier nicht auf der Seite ... und auch das hier fehlt komplett",
          TABLE_PAGE,
          { maxGapChars: 300 },
        ),
      ).toEqual({ ok: false, reason: "not_found" });
    });
    it("uses a later occurrence of a fragment when the first is too far away", () => {
      const page =
        "alpha beta gamma delta epsilon " +
        "y".repeat(1000) +
        " alpha beta gamma delta epsilon zeta eta theta iota kappa";
      expect(
        verifyPassage("alpha beta gamma delta epsilon ... zeta eta theta iota kappa", page, {
          maxGapChars: 10,
        }).ok,
      ).toBe(true);
    });
  });
});
