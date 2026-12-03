import { describe, expect, it } from "vitest";
import { formatRefPeriod, parseRefPeriod } from "./ref-period.js";

const NOW = new Date("2026-12-02T00:00:00Z");
const f = (raw: string | null) => formatRefPeriod(parseRefPeriod(raw, NOW));

describe("parseRefPeriod", () => {
  it("empty or timeless is none", () => {
    expect(f(null)).toBeUndefined();
    expect(f("")).toBeUndefined();
    expect(f("timeless")).toBeUndefined();
  });
  it("present words in German and English", () => {
    for (const w of ["present", "aktuell", "Aktuell", "derzeit", "currently", "heute", "this year"])
      expect(f(w)).toBe("present");
  });
  it("a single past year", () => {
    expect(f("2023")).toBe("2023");
    expect(f("FY 2023")).toBe("2023");
  });
  it("a range, in any order", () => {
    expect(f("2020 bis 2022")).toBe("2020-2022");
    expect(f("2022-2020")).toBe("2020-2022");
  });
  it("the current year or later means present", () => {
    expect(f("2026")).toBe("present");
    expect(f("2025-2026")).toBe("present");
  });
  it("present words win over years", () => {
    expect(f("aktuell (2024)")).toBe("present");
  });
  it("ignores numbers that are not years", () => {
    expect(f("5,7 Prozent")).toBeUndefined();
    expect(f("12345")).toBeUndefined();
  });
});
