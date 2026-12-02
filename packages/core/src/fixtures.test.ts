import { describe, expect, it } from "vitest";
import { fixtures, gradeLetter, resultSchema, VERDICTS } from "./index.js";

describe("fixtures", () => {
  it.each(fixtures)("$id matches the schema", ({ result }) => {
    expect(resultSchema.safeParse(result).success).toBe(true);
  });
  it("covers every verdict at least once", () => {
    const seen = new Set(fixtures.flatMap((f) => f.result.claims.map((c) => c.verdict)));
    for (const v of VERDICTS) expect(seen.has(v)).toBe(true);
  });
  it("a true/false claim always has a source", () => {
    for (const { result } of fixtures)
      for (const c of result.claims)
        if (c.verdict === "true" || c.verdict === "false")
          expect(c.sources.length).toBeGreaterThan(0);
  });
});

function first<T>(xs: readonly T[]): T {
  const x = xs[0];
  if (x === undefined) throw new Error("empty");
  return x;
}

describe("schema", () => {
  const base = first(fixtures).result;
  it("rejects overlapping spans", () => {
    const bad = {
      ...base,
      opinions: [{ ...first(base.opinions), span: first(base.claims).span }],
    };
    expect(resultSchema.safeParse(bad).success).toBe(false);
  });
  it("rejects spans outside the text", () => {
    const bad = {
      ...base,
      claims: [{ ...first(base.claims), span: [0, base.text.length + 5] }],
    };
    expect(resultSchema.safeParse(bad).success).toBe(false);
  });
  it("maps scores to letters", () => {
    expect(gradeLetter(null)).toBeNull();
    expect(gradeLetter(90)).toBe("A");
    expect(gradeLetter(30)).toBe("E");
  });
});
