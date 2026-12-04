import { describe, expect, it } from "vitest";
import { explainClaim, limitations, summarize, type ClaimNote } from "./explain.js";

const KEYS: ClaimNote[] = [
  "true_tier1",
  "true_tier2",
  "false_tier1",
  "false_tier2",
  "misleading_tier1",
  "misleading_tier2",
  "vague_guess",
  "unverifiable_no_evidence",
  "unverifiable_only_tier3",
  "unverifiable_conflict_tier1",
  "unverifiable_conflict_tier2",
  "unverifiable_single_tier2",
  "unverifiable_missing_context",
  "unverifiable_no_search_key",
  "unverifiable_judge_rejected",
  "unverifiable_budget",
  "unverifiable_error",
];

describe("explainClaim", () => {
  it.each(["de", "en"] as const)("has a calibrated sentence for every key in %s", (lang) => {
    for (const key of KEYS) {
      const t = explainClaim(key, lang, { sources: ["destatis.de"], missingContext: "per capita" });
      expect(t.length, key).toBeGreaterThan(10);
      expect(t, key).not.toMatch(/\b(lie|lies|lying|lügt|Lüge)\b/i);
    }
  });
  it("names sources once and the missing context", () => {
    expect(explainClaim("false_tier1", "en", { sources: ["a.de", "a.de", "b.de"] })).toBe(
      "Contradicted by a.de, b.de.",
    );
    expect(
      explainClaim("misleading_tier1", "de", { sources: ["a.de"], missingContext: "pro Kopf" }),
    ).toContain("pro Kopf");
  });
  it("flags outdated sources", () => {
    expect(explainClaim("true_tier1", "en", { sources: ["a.de"], outdated: true })).toMatch(
      /two years old/,
    );
  });
});

describe("summary and limitations", () => {
  const c = { claims: 4, true: 1, false: 1, misleading: 1, unchecked: 1, opinions: 2 };
  it("summarizes counts in at most three sentences", () => {
    for (const lang of ["de", "en"] as const) {
      const s = summarize(c, lang);
      expect(s).toContain("4");
      expect(s.split(/\.\s/).length).toBeLessThanOrEqual(3);
    }
    expect(summarize({ ...c, claims: 0, opinions: 0 }, "en")).toBe("No statements were found.");
  });
  const none = {
    noSearch: 0,
    budget: 0,
    errors: 0,
    stopped: 0,
    overCap: 0,
    unlocated: 0,
    failedChunks: 0,
    judgeRejected: 0,
    languageUnsupported: false,
    noStatements: false,
    opinionsFailed: false,
    neutralityFailed: false,
  };
  it("is empty when nothing went wrong", () => {
    expect(limitations(none, "en")).toEqual([]);
  });
  it("names the reason when a provider stopped part-way, in both languages", () => {
    const q = limitations({ ...none, stopped: 3, stoppedBecause: "quota_exhausted" }, "en");
    expect(q).toEqual([
      "3 claim(s) not checked: a provider has no credit or quota left. What is shown was finished before that.",
    ]);
    expect(limitations({ ...none, stopped: 2, stoppedBecause: "invalid_key" }, "de")[0]).toContain(
      "Schlüssel mitten in der Prüfung abgelehnt",
    );
  });
  it("says when search engines behind the search provider did not answer, in both languages", () => {
    expect(limitations({ ...none, searchDegraded: ["google (CAPTCHA)", "bing"] }, "en")).toEqual([
      'Some search engines behind your SearXNG instance did not answer (google (CAPTCHA), bing): the search may have been incomplete. "Unverifiable" then does not mean no source exists.',
    ]);
    expect(limitations({ ...none, searchDegraded: ["google"] }, "de")[0]).toContain(
      "SearXNG-Instanz haben nicht geantwortet (google)",
    );
    expect(limitations({ ...none, searchDegraded: [] }, "en")).toEqual([]);
  });
  it("names the statements that could not be matched, capped, in both languages", () => {
    const quotes = ["Eins.", "Zwei.", "Drei.", "Vier.", "Fünf.", "Sechs."];
    const de = limitations({ ...none, unlocated: 6, unlocatedQuotes: quotes }, "de").join(" ");
    expect(de).toContain("„Eins.“");
    expect(de).toContain("„Fünf.“");
    expect(de).not.toContain("Sechs");
    expect(de).toContain("(und 1 weitere)");
    expect(
      limitations({ ...none, unlocated: 1, unlocatedQuotes: ["x"] }, "en").join(" "),
    ).toContain("For example: „x“");
    expect(limitations({ ...none, unlocated: 2 }, "en").join(" ")).not.toContain("For example");
  });
  it("explains a stop by the server's outgoing-request limit, in both languages", () => {
    const f = { ...none, stopped: 4, stoppedBecause: "request_limit" as const };
    expect(limitations(f, "en")[0]).toContain("outgoing requests per check");
    expect(limitations(f, "de")[0]).toContain("ausgehender Anfragen");
  });
  it("lists each problem", () => {
    const l = limitations(
      {
        noSearch: 2,
        budget: 1,
        errors: 1,
        stopped: 4,
        overCap: 3,
        unlocated: 1,
        failedChunks: 2,
        judgeRejected: 1,
        languageUnsupported: true,
        noStatements: true,
        opinionsFailed: true,
        neutralityFailed: true,
      },
      "en",
    );
    expect(l).toHaveLength(12);
  });
});

describe("summarize: singular and plural", () => {
  const c = { claims: 1, true: 1, false: 0, misleading: 0, unchecked: 0, opinions: 1 };
  it("uses the singular for one", () => {
    expect(summarize(c, "de")).toContain("1 prüfbare Aussage (");
    expect(summarize(c, "de")).toContain("1 Meinung oder Prognose.");
    expect(summarize(c, "en")).toContain("1 factual claim (");
    expect(summarize(c, "en")).toContain("1 opinion or prediction.");
  });
  it("uses the plural otherwise", () => {
    const m = { ...c, claims: 2, opinions: 0 };
    expect(summarize(m, "de")).toContain("2 prüfbare Aussagen (");
    expect(summarize(m, "de")).toContain("0 Meinungen oder Prognosen.");
    expect(summarize(m, "en")).toContain("2 factual claims (");
  });
});
