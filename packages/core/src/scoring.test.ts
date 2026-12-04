import { describe, expect, it } from "vitest";
import { fixtures } from "./fixtures/index.js";
import {
  DEFAULT_SCORING,
  countWords,
  factfulnessGrade,
  neutralityGrade,
  opinionShareGrade,
  validateScoringConfig,
} from "./scoring.js";

describe("factfulnessGrade", () => {
  it("all true is 100, all false is 0", () => {
    expect(factfulnessGrade(["true", "true", "true"], "en").score).toBe(100);
    expect(factfulnessGrade(["false", "false", "false"], "en").score).toBe(0);
  });
  it("misleading sits between true and false", () => {
    const t = factfulnessGrade(["true", "true", "true"], "en").score ?? -1;
    const m = factfulnessGrade(["true", "true", "misleading"], "en").score ?? -1;
    const f = factfulnessGrade(["true", "true", "false"], "en").score ?? -1;
    expect(t).toBeGreaterThan(m);
    expect(m).toBeGreaterThan(f);
  });
  it("a false claim costs more than an unverifiable or vague one", () => {
    const withFalse = factfulnessGrade(["true", "true", "false"], "en").score ?? -1;
    const withUnv = factfulnessGrade(["true", "true", "unverifiable"], "en").score ?? -1;
    const withVague = factfulnessGrade(["true", "true", "vague_guess"], "en").score ?? -1;
    expect(withUnv).toBeGreaterThan(withFalse);
    expect(withVague).toBeGreaterThan(withFalse);
    expect(withUnv).toBeLessThan(100);
  });
  it("is null (with a reason) below the minimum number of claims", () => {
    for (const v of [[], ["true"], ["true", "false"]] as const) {
      const g = factfulnessGrade(v, "en");
      expect(g.score).toBeNull();
      expect(g.basedOn).toBe(v.length);
      expect(g.why).toMatch(/too little/);
    }
    expect(factfulnessGrade(["true"], "de").why).toMatch(/zu wenig/);
  });
  it("is null when too few claims were decided with sources, however many there are (nothing was really checked)", () => {
    const allUnchecked = Array.from({ length: 15 }, () => "unverifiable" as const);
    const g = factfulnessGrade(allUnchecked, "en");
    expect(g.score).toBeNull();
    expect(g.why).toBe("Only 0 of 15 claims could be decided with sources: too little to grade.");
    expect(
      factfulnessGrade(["true", "unverifiable", "unverifiable", "vague_guess"], "de").why,
    ).toMatch(/Nur 1 von 4 Aussagen konnten mit Quellen entschieden werden/);
    // two decided claims are enough
    expect(factfulnessGrade(["true", "false", "unverifiable"], "en").score).not.toBeNull();
  });
  it("says how many claims were never checked and leaves them out of the maths", () => {
    const g = factfulnessGrade(["true", "true"], "en", DEFAULT_SCORING, 13);
    expect(g.score).toBeNull();
    expect(g.why).toContain("13 not checked.");
    const ok = factfulnessGrade(["true", "true", "false"], "en", DEFAULT_SCORING, 4);
    expect(ok.score).toBe(67);
    expect(ok.basedOn).toBe(3);
  });
  it("shows the maths and rounds the way the fixtures do", () => {
    const g = factfulnessGrade(["true", "false", "misleading", "unverifiable"], "en");
    expect(g.score).toBe(48); // (1+0+0.5+0.4)/4 = 0.475
    expect(g.why).toContain("(1 + 0 + 0.5 + 0.4) ÷ 4 = 48%");
    expect(factfulnessGrade(["true", "false", "misleading"], "de").why).toContain(
      "(1 + 0 + 0,5) ÷ 3 = 50 %",
    );
  });
  it("honours a custom config", () => {
    const cfg = { ...DEFAULT_SCORING, minClaimsToGrade: 1, minDecidedToGrade: 1 };
    expect(factfulnessGrade(["true"], "en", cfg).score).toBe(100);
  });
  it("reproduces the grades stored in the fixtures", () => {
    for (const { result } of fixtures) {
      const g = factfulnessGrade(
        result.claims.map((c) => c.verdict),
        result.language,
      );
      // Compare numbers only: the M1 fixture helper prints German decimals with a dot.
      expect(g.score, result.text.slice(0, 30)).toBe(result.grades.factfulness.score);
      expect(g.basedOn).toBe(result.grades.factfulness.basedOn);
    }
  });
});

describe("validateScoringConfig", () => {
  it("accepts the default", () => {
    expect(() => validateScoringConfig(DEFAULT_SCORING)).not.toThrow();
  });
  it("rejects weights that break the ordering", () => {
    const w = DEFAULT_SCORING.weights;
    expect(() =>
      validateScoringConfig({ ...DEFAULT_SCORING, weights: { ...w, false: 0.6 } }),
    ).toThrow();
    expect(() =>
      validateScoringConfig({ ...DEFAULT_SCORING, weights: { ...w, misleading: 1 } }),
    ).toThrow();
    expect(() =>
      validateScoringConfig({ ...DEFAULT_SCORING, weights: { ...w, unverifiable: 1.5 } }),
    ).toThrow();
    expect(() => validateScoringConfig({ ...DEFAULT_SCORING, minClaimsToGrade: 0 })).toThrow();
  });
});

describe("opinionShareGrade", () => {
  const text = "Alpha beta gamma delta. Epsilon zeta eta theta iota kappa.";
  it("counts words inside opinion spans against all words", () => {
    const start = text.indexOf("Epsilon");
    const g = opinionShareGrade(
      { text, opinionSpans: [[start, text.length]], claimCount: 1, opinionCount: 1 },
      "en",
    );
    expect(g.score).toBe(60); // 6 of 10 words
    expect(g.basedOn).toBe(2);
    expect(g.why).toContain("1 of 2 statements (50%)");
    expect(g.why).toMatch(/not good or bad/);
  });
  it("is 0 with no opinions and null with no statements", () => {
    expect(
      opinionShareGrade({ text, opinionSpans: [], claimCount: 2, opinionCount: 0 }, "en").score,
    ).toBe(0);
    expect(
      opinionShareGrade({ text, opinionSpans: [], claimCount: 0, opinionCount: 0 }, "en").score,
    ).toBeNull();
    expect(
      opinionShareGrade({ text: "", opinionSpans: [], claimCount: 1, opinionCount: 0 }, "en").score,
    ).toBeNull();
  });
  it("counts words with any whitespace", () => {
    expect(countWords(" a\n b\t c  ")).toBe(3);
    expect(countWords("")).toBe(0);
  });
  it("reproduces the opinion-share grades stored in the fixtures", () => {
    for (const { result } of fixtures) {
      const g = opinionShareGrade(
        {
          text: result.text,
          opinionSpans: result.opinions.map((o) => o.span),
          claimCount: result.claims.length,
          opinionCount: result.opinions.length,
        },
        result.language,
      );
      expect(g.score).toBe(result.grades.opinionShare.score);
      expect(g.basedOn).toBe(result.grades.opinionShare.basedOn);
    }
  });
});

describe("neutralityGrade", () => {
  it("gives full marks when the model names no phrases, whatever score it claims", () => {
    expect(neutralityGrade({ score: 20, phrases: [] }, "en").score).toBe(100);
    expect(neutralityGrade({ score: 20, phrases: ["  ", ""] }, "en").score).toBe(100);
  });
  it("keeps the model's score, clamped, and lists the phrases", () => {
    const g = neutralityGrade({ score: 130.4, phrases: ["so-called experts"] }, "en");
    expect(g.score).toBe(100);
    expect(g.why).toContain('"so-called experts"');
    expect(neutralityGrade({ score: -5, phrases: ["x"] }, "en").score).toBe(0);
    expect(neutralityGrade({ score: 41.6, phrases: ["x"] }, "de").score).toBe(42);
  });
});
