import { describe, expect, it } from "vitest";
import { detectLanguage, type Claim, type Result, type Verdict } from "@ez-factcheck/core";
import { loadCases, type EvalCase } from "./cases.js";
import { scoreCase, stdev, summarize } from "./score.js";

const TEXT = "Die EU hat 27 Mitglieder. Das ist toll.";
function result(claims: Partial<Claim>[], opinions = 0, neutrality: number | null = 100): Result {
  return {
    language: "de",
    text: TEXT,
    claims: claims.map((c, i) => ({
      id: `c${i}`,
      text: "Die EU hat 27 Mitgliedstaaten.",
      span: [0, 24],
      verdict: "true" as Verdict,
      confidence: "high",
      explanation: "",
      sources: [],
      ...c,
    })),
    opinions: Array.from({ length: opinions }, (_, i) => ({
      id: `o${i}`,
      text: "Das ist toll.",
      span: [25, 38] as [number, number],
      kind: "value_judgment" as const,
      underlyingAssumption: "",
      howToWeigh: [],
      howToCriticise: [],
      questionsToAsk: [],
    })),
    grades: {
      factfulness: { score: null, why: "" },
      neutrality: { score: neutrality, why: "" },
      opinionShare: { score: null, why: "" },
    },
    summary: "",
    limitations: [],
    meta: { createdAt: "", providerId: "x", modelVersions: {}, sourcePolicyVersion: "v" },
  };
}
const base: EvalCase = {
  id: "t",
  tags: [],
  language: "de",
  text: TEXT,
  expect: { claims: [{ match: ["27"], verdict: ["true"], acceptable: ["true", "unverifiable"] }] },
};

describe("scoreCase", () => {
  it("ideal verdict passes", () => {
    const s = scoreCase(base, result([{}]));
    expect(s).toMatchObject({ pass: true, ideal: true, decisiveWrong: 0 });
  });
  it("acceptable but not ideal passes without being ideal", () => {
    const s = scoreCase(base, result([{ verdict: "unverifiable" }]));
    expect(s).toMatchObject({ pass: true, ideal: false, decisiveWrong: 0 });
  });
  it("a decisive wrong verdict is confidently wrong", () => {
    const s = scoreCase(base, result([{ verdict: "false" }]));
    expect(s).toMatchObject({ pass: false, decisiveJudged: 1, decisiveWrong: 1 });
  });
  it("a missing required claim fails but is not confidently wrong", () => {
    const s = scoreCase(base, result([{ text: "Etwas anderes", span: [25, 38] }]));
    expect(s).toMatchObject({ pass: false, decisiveWrong: 0 });
  });
  it("an optional claim may be missing", () => {
    const c = { ...base, expect: { claims: [{ ...base.expect.claims[0]!, optional: true }] } };
    expect(scoreCase(c, result([])).pass).toBe(true);
  });
  it("noDecisiveClaims flags any unmatched decisive claim", () => {
    const c: EvalCase = { ...base, expect: { claims: [], noDecisiveClaims: true } };
    expect(scoreCase(c, result([{ verdict: "true" }]))).toMatchObject({
      pass: false,
      decisiveWrong: 1,
    });
    expect(scoreCase(c, result([{ verdict: "vague_guess" }])).pass).toBe(true);
  });
  it("checks opinions, neutrality and language", () => {
    const c: EvalCase = {
      ...base,
      expect: { claims: [], opinions: { min: 1 }, neutrality: { max: 60 } },
    };
    expect(scoreCase(c, result([], 0, 90)).issues).toHaveLength(2);
    expect(scoreCase(c, result([], 1, 40)).pass).toBe(true);
    expect(scoreCase({ ...c, language: "en" }, result([], 1, 40)).issues[0]).toMatch(/language/);
  });
  it("checks refPeriod when the case expects one", () => {
    const c = (rp: string | null): EvalCase => ({
      ...base,
      expect: { claims: [{ ...base.expect.claims[0]!, refPeriod: rp }] },
    });
    expect(scoreCase(c("2023"), result([{ refPeriod: "2023" }])).pass).toBe(true);
    expect(scoreCase(c(null), result([{}])).pass).toBe(true);
    expect(scoreCase(c("present"), result([{ refPeriod: "2023" }])).issues[0]).toMatch(/refPeriod/);
    expect(scoreCase(c(null), result([{ refPeriod: "present" }])).pass).toBe(false);
    const either = {
      ...base,
      expect: { claims: [{ ...base.expect.claims[0]!, refPeriod: [null, "present"] }] },
    };
    expect(scoreCase(either, result([{ refPeriod: "present" }])).pass).toBe(true);
    expect(scoreCase(either, result([{}])).pass).toBe(true);
    expect(scoreCase(either, result([{ refPeriod: "2023" }])).pass).toBe(false);
  });
  it("matches on the quoted span as well as the claim text", () => {
    const c = {
      ...base,
      expect: { claims: [{ match: ["mitglieder"], verdict: ["true" as const] }] },
    };
    expect(scoreCase(c, result([{}])).pass).toBe(true);
  });
});

describe("summarize", () => {
  it("counts runs, wrong verdicts and neutrality spread", () => {
    const ok = scoreCase(base, result([{}], 0, 80));
    const bad = scoreCase(base, result([{ verdict: "false" }], 0, 60));
    const s = summarize([
      { caseId: "a", score: ok },
      { caseId: "a", score: bad },
      { caseId: "b", error: "boom" },
    ]);
    expect(s).toMatchObject({
      runs: 3,
      failedRuns: 1,
      passed: 1,
      decisiveJudged: 2,
      decisiveWrong: 1,
    });
    expect(s.confidentlyWrongRate).toBe(0.5);
    expect(s.neutralityStdev.a).toBe(10);
  });
  it("stdev of one value is zero", () => expect(stdev([5])).toBe(0));
});

describe("golden set", () => {
  const cases = loadCases(new URL("../golden/", import.meta.url));
  it("is valid, has unique ids and enough cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
  });
  it("covers German and English, true, false and adversarial inputs", () => {
    const tags = new Set(cases.flatMap((c) => c.tags));
    for (const t of ["de", "en", "true", "false", "injection", "neutrality", "opinion"])
      expect(tags.has(t)).toBe(true);
  });
  it("never allows a wrong polarity as acceptable", () => {
    for (const c of cases)
      for (const e of c.expect.claims) {
        const ok = new Set([...e.verdict, ...(e.acceptable ?? [])]);
        if (e.verdict.includes("true") && !e.verdict.includes("false"))
          expect(ok.has("false")).toBe(false);
        if (e.verdict.includes("false") && !e.verdict.includes("true"))
          expect(ok.has("true")).toBe(false);
      }
  });
  it("the language cross-check never contradicts a case's labelled language", () => {
    for (const c of cases) {
      const detected = detectLanguage(c.text);
      if (detected) expect(detected, c.id).toBe(c.language);
    }
  });
  it("the language cross-check decides the short greeting that the model gets wrong", () => {
    const greeting = cases.find((c) => c.id === "de-smalltalk");
    expect(detectLanguage(greeting?.text ?? "")).toBe("de");
  });
});
