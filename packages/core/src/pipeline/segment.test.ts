import { describe, expect, it } from "vitest";
import { normalizeQuery } from "./segment.js";

describe("normalizeQuery", () => {
  it("joins a JSON array of keywords", () => {
    expect(normalizeQuery('["Opposition","Vorgehen","kritisierte"]')).toBe(
      "Opposition Vorgehen kritisierte",
    );
  });
  it("strips stray quotes and brackets from broken array text", () => {
    expect(normalizeQuery('["Koalition", "Zeitplan"')).toBe("Koalition Zeitplan");
    expect(normalizeQuery("\u201EArbeitslosenquote\u201C 2023")).toBe("Arbeitslosenquote 2023");
  });
  it("leaves a normal query alone and handles null", () => {
    expect(normalizeQuery("Arbeitslosenquote Deutschland 2023")).toBe(
      "Arbeitslosenquote Deutschland 2023",
    );
    expect(normalizeQuery(null)).toBe("");
  });
});
