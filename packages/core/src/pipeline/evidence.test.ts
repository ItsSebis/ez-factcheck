import { describe, expect, it } from "vitest";
import { isLabelledPassage, sharesTermWithClaim } from "./evidence.js";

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
