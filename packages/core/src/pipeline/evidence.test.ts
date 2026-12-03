import { describe, expect, it } from "vitest";
import {
  coversClaimPeriod,
  isLabelledPassage,
  isStaleForPresent,
  sharesTermWithClaim,
} from "./evidence.js";

describe("isLabelledPassage", () => {
  it("rejects bare table rows and number lists", () => {
    expect(isLabelledPassage("| 2023 | 2 608 672 | 6,2 | 1 999 881 | 5,8 | 608 791 | 7,8 |")).toBe(
      false,
    );
    expect(isLabelledPassage("2023: 6,2 5,8 7,8")).toBe(false);
  });
  it("accepts sentences, and rows that carry their labels", () => {
    expect(
      isLabelledPassage("Die Arbeitslosenquote lag im Jahresdurchschnitt 2023 bei 5,7 Prozent."),
    ).toBe(true);
    expect(
      isLabelledPassage(
        "| Jahr | Arbeitslose | Quote aller Erwerbspersonen | 2023 | 2 608 672 | 5,7 |",
      ),
    ).toBe(true);
    expect(isLabelledPassage("Der Wert stieg auf 83,6 Millionen")).toBe(true);
  });
});

describe("sharesTermWithClaim", () => {
  const claim = "Die Arbeitslosenquote in Deutschland lag 2023 bei 5,7 Prozent.";
  it("accepts a passage about the same subject, even with a different word form", () => {
    expect(sharesTermWithClaim("Die Arbeitslosenquoten stiegen leicht.", claim)).toBe(true);
    expect(sharesTermWithClaim("Unemployment in Deutschland rose.", claim)).toBe(true);
  });
  it("rejects a passage about something else", () => {
    expect(
      sharesTermWithClaim(
        "Die Inflation lag im Mai bei 2,4 Prozent im Euroraum.",
        "Die Arbeitslosenquote lag 2023 hoch.",
      ),
    ).toBe(false);
    expect(sharesTermWithClaim("| 2023 | 2 608 672 | 6,2 |", claim)).toBe(false);
  });
  it("short words alone do not count as a match", () => {
    expect(sharesTermWithClaim("Das ist der Fall im Jahr", "Das ist der Fall im Jahr")).toBe(false);
  });
});

describe("coversClaimPeriod", () => {
  const claim = "Die Arbeitslosenquote im Jahresdurchschnitt 2023 lag bei 5,7 Prozent.";
  it("rejects a passage about another year (the eval regression)", () => {
    expect(
      coversClaimPeriod("Insgesamt lag die Arbeitslosenquote im Jahr 2021 bei 5,7 Prozent.", claim),
    ).toBe(false);
  });
  it("accepts a passage that names the claim's year, even next to other years", () => {
    expect(
      coversClaimPeriod("Im Jahr 2023 lag die Quote bei 5,7 Prozent, 2022 bei 5,3.", claim),
    ).toBe(true);
  });
  it("a range claim accepts any year inside the range", () => {
    const range = "Von 2020 bis 2022 lag die Quote jedes Jahr über 5 Prozent.";
    expect(coversClaimPeriod("Im Jahr 2021 betrug die Quote 5,7 Prozent.", range)).toBe(true);
    expect(coversClaimPeriod("Im Jahr 2019 betrug die Quote 5,0 Prozent.", range)).toBe(false);
  });
  it("does not judge when the claim or the passage names no year", () => {
    expect(coversClaimPeriod("Die Quote lag bei 5,7 Prozent im Jahresdurchschnitt.", claim)).toBe(
      true,
    );
    expect(coversClaimPeriod("Im Jahr 2021 bei 5,7 Prozent.", "Die Quote ist hoch.")).toBe(true);
  });
  it("ignores numbers that are not years", () => {
    expect(coversClaimPeriod("Es gab 2.608.672 Arbeitslose im Jahr 2023.", claim)).toBe(true);
  });
});

describe("isStaleForPresent", () => {
  const now = new Date("2026-12-03T00:00:00Z");
  it("rejects the eval regression: a 2023 page about 2024 plans for a claim about now", () => {
    expect(
      isStaleForPresent(
        "Der gesetzliche Mindestlohn soll ab 2024 von derzeit 12 Euro auf 12,41 Euro pro Stunde steigen.",
        undefined,
        now,
      ),
    ).toBe(true);
  });
  it("accepts passages that name last year or this year, or a future year", () => {
    expect(
      isStaleForPresent("Der Mindestlohn beträgt seit 1. Januar 2026 13,90 Euro.", undefined, now),
    ).toBe(false);
    expect(
      isStaleForPresent(
        "Im Jahresdurchschnitt 2025 lag die Quote bei 6,3 Prozent.",
        undefined,
        now,
      ),
    ).toBe(false);
    expect(
      isStaleForPresent(
        "Der Satz steigt 2027 auf 14,60 Euro, derzeit 13,90 Euro seit 2026.",
        undefined,
        now,
      ),
    ).toBe(false);
  });
  it("judges by the page date when the passage names no year", () => {
    expect(isStaleForPresent("Der Mindestlohn ist gestiegen.", "2023-05-01", now)).toBe(true);
    expect(isStaleForPresent("Der Mindestlohn ist gestiegen.", "2026-01-10", now)).toBe(false);
    expect(isStaleForPresent("Der Mindestlohn ist gestiegen.", undefined, now)).toBe(false);
  });
});
