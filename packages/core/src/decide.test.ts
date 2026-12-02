import { describe, expect, it } from "vitest";
import { decide, originKey, parseEvidenceDate, type EvidenceItem } from "./decide.js";

const now = new Date("2026-12-02T00:00:00Z");
let n = 0;
/** Each call yields a new origin unless `host` is reused. */
function ev(
  tier: 1 | 2 | 3,
  stance: EvidenceItem["stance"],
  extra: Partial<EvidenceItem> & { host?: string } = {},
): EvidenceItem {
  const { host, ...rest } = extra;
  n += 1;
  return {
    url: `https://${host ?? `site${n}.example`}/page`,
    tier,
    stance,
    date: "2026-06-01",
    ...rest,
  };
}
const run = (evidence: EvidenceItem[], checkable = true) =>
  decide({ checkable, evidence }, { now });

describe("not checkable", () => {
  it("is vague_guess, whatever evidence exists", () => {
    expect(run([ev(1, "supports")], false)).toMatchObject({
      verdict: "vague_guess",
      explanationKey: "vague_guess",
      used: [],
    });
  });
});

describe("no verdict without evidence", () => {
  it("nothing found is unverifiable", () => {
    expect(run([])).toMatchObject({
      verdict: "unverifiable",
      explanationKey: "unverifiable_no_evidence",
    });
  });
  it("Tier-3 alone is unverifiable with a see-also, never true/false", () => {
    for (const stance of ["supports", "contradicts", "mixed"] as const) {
      const d = run([ev(3, stance), ev(3, stance), ev(3, stance)]);
      expect(d.verdict).toBe("unverifiable");
      expect(d.explanationKey).toBe("unverifiable_only_tier3");
      expect(d.seeAlso.length).toBeGreaterThan(0);
      expect(d.used).toEqual([]);
    }
  });
  it("a verdict other than unverifiable/vague_guess always carries 1-3 used sources", () => {
    const cases = [
      [ev(1, "supports")],
      [ev(1, "contradicts")],
      [ev(1, "mixed", { missingContext: "baseline differs" })],
      [ev(2, "supports"), ev(2, "supports")],
      [ev(2, "contradicts"), ev(2, "contradicts")],
    ];
    for (const evidence of cases) {
      const d = run(evidence);
      expect(["true", "false", "misleading"]).toContain(d.verdict);
      expect(d.used.length).toBeGreaterThanOrEqual(1);
      expect(d.used.length).toBeLessThanOrEqual(3);
      expect(d.used.every((u) => u.tier <= 2)).toBe(true);
    }
  });
});

describe("Tier 1", () => {
  it("one supporting Tier-1 source gives true (medium)", () => {
    expect(run([ev(1, "supports")])).toMatchObject({
      verdict: "true",
      confidence: "medium",
      explanationKey: "true_tier1",
    });
  });
  it("one contradicting Tier-1 source gives false", () => {
    expect(run([ev(1, "contradicts")])).toMatchObject({
      verdict: "false",
      explanationKey: "false_tier1",
    });
  });
  it("Tier-1 plus an independent agreeing source gives high confidence", () => {
    expect(run([ev(1, "supports"), ev(2, "supports")]).confidence).toBe("high");
    expect(run([ev(1, "contradicts"), ev(1, "contradicts")]).confidence).toBe("high");
  });
  it("two Tier-1 pages of the same origin do not count as two", () => {
    const d = run([
      ev(1, "supports", { host: "www.destatis.de" }),
      ev(1, "supports", { host: "destatis.de" }),
    ]);
    expect(d.confidence).toBe("medium");
    expect(d.used).toHaveLength(1);
  });
  it("disagreeing Tier-1 sources give unverifiable and expose both sides", () => {
    const d = run([ev(1, "supports"), ev(1, "contradicts")]);
    expect(d).toMatchObject({
      verdict: "unverifiable",
      explanationKey: "unverifiable_conflict_tier1",
    });
    expect(d.conflicting).toHaveLength(2);
    expect(run([ev(1, "supports"), ev(1, "mixed", { missingContext: "x" })]).verdict).toBe(
      "unverifiable",
    );
  });
  it("Tier-1 outranks a disagreeing Tier-2, but only with capped confidence", () => {
    const d = run([
      ev(1, "contradicts"),
      ev(1, "contradicts"),
      ev(2, "supports"),
      ev(2, "supports"),
    ]);
    expect(d.verdict).toBe("false");
    expect(d.flags.contested).toBe(true);
    expect(d.confidence).toBe("medium");
    const single = run([ev(1, "supports"), ev(2, "contradicts"), ev(2, "contradicts")]);
    expect(single.verdict).toBe("true");
    expect(single.confidence).toBe("low");
  });
  it("a Tier-3 source that disagrees does not change a Tier-1 verdict", () => {
    const d = run([ev(1, "supports"), ev(3, "contradicts")]);
    expect(d).toMatchObject({ verdict: "true", confidence: "medium" });
    expect(d.flags.contested).toBe(false);
    expect(d.seeAlso).toHaveLength(1);
  });
});

describe("Tier 2", () => {
  it("one Tier-2 source alone is not enough", () => {
    expect(run([ev(2, "supports")])).toMatchObject({
      verdict: "unverifiable",
      explanationKey: "unverifiable_single_tier2",
    });
  });
  it("two independent Tier-2 sources give true or false", () => {
    expect(run([ev(2, "supports"), ev(2, "supports")])).toMatchObject({
      verdict: "true",
      explanationKey: "true_tier2",
      confidence: "medium",
    });
    expect(run([ev(2, "contradicts"), ev(2, "contradicts")]).verdict).toBe("false");
  });
  it("three independent Tier-2 sources give high confidence", () => {
    expect(run([ev(2, "supports"), ev(2, "supports"), ev(2, "supports")]).confidence).toBe("high");
  });
  it("two Tier-2 sources with a shared originId count once", () => {
    const d = run([ev(2, "supports", { originId: "dpa" }), ev(2, "supports", { originId: "DPA" })]);
    expect(d.verdict).toBe("unverifiable");
  });
  it("two Tier-2 sources on the same domain count once", () => {
    const d = run([
      ev(2, "supports", { host: "a.snopes.com" }),
      ev(2, "supports", { host: "b.snopes.com" }),
    ]);
    expect(d.verdict).toBe("unverifiable");
  });
  it("Tier-2 sources that disagree give unverifiable", () => {
    const d = run([ev(2, "supports"), ev(2, "supports"), ev(2, "contradicts")]);
    expect(d).toMatchObject({
      verdict: "unverifiable",
      explanationKey: "unverifiable_conflict_tier2",
    });
    expect(d.conflicting).toHaveLength(3);
  });
  it("Tier-3 cannot complete a pair of Tier-2 sources", () => {
    expect(run([ev(2, "supports"), ev(3, "supports"), ev(3, "supports")]).verdict).toBe(
      "unverifiable",
    );
  });
});

describe("misleading", () => {
  const ctx = { missingContext: "The figure is per capita, not absolute." };
  it("one Tier-1 source with mixed stance and named context gives misleading", () => {
    const d = run([ev(1, "mixed", ctx)]);
    expect(d).toMatchObject({ verdict: "misleading", explanationKey: "misleading_tier1" });
    expect(d.missingContext).toBe(ctx.missingContext);
  });
  it("two independent Tier-2 mixed sources give misleading", () => {
    expect(run([ev(2, "mixed", ctx), ev(2, "mixed")])).toMatchObject({
      verdict: "misleading",
      explanationKey: "misleading_tier2",
    });
  });
  it("one Tier-2 mixed source alone is unverifiable", () => {
    expect(run([ev(2, "mixed", ctx)]).verdict).toBe("unverifiable");
  });
  it("without a named missing context it is unverifiable, not misleading", () => {
    expect(run([ev(1, "mixed")])).toMatchObject({
      verdict: "unverifiable",
      explanationKey: "unverifiable_missing_context",
    });
    expect(run([ev(1, "mixed", { missingContext: "   " })]).verdict).toBe("unverifiable");
  });
});

describe("recency", () => {
  it("flags outdated evidence and lowers confidence by one step", () => {
    const d = run([ev(1, "supports", { date: "2019-03-01" })]);
    expect(d.verdict).toBe("true");
    expect(d.flags.outdated).toBe(true);
    expect(d.confidence).toBe("low");
  });
  it("one recent agreeing source is enough to avoid the outdated flag", () => {
    const d = run([ev(1, "supports", { date: "2019" }), ev(2, "supports", { date: "2026-01" })]);
    expect(d.flags.outdated).toBe(false);
    expect(d.confidence).toBe("high");
  });
  it("reports undated evidence without downgrading", () => {
    const undatedItem: EvidenceItem = {
      url: "https://undated.example/p",
      tier: 1,
      stance: "supports",
    };
    const d = run([undatedItem]);
    expect(d.flags).toMatchObject({ undated: true, outdated: false });
    expect(d.confidence).toBe("medium");
  });
  it("skips the recency check for claims about a past period", () => {
    const e = [ev(1, "supports", { date: "2019-03-01" })];
    const d = decide({ checkable: true, evidence: e }, { now, recency: false });
    expect(d.flags.outdated).toBe(false);
    expect(d.confidence).toBe("medium");
  });
  it("respects maxAgeDays", () => {
    const e = [ev(1, "supports", { date: "2026-01-01" })];
    expect(decide({ checkable: true, evidence: e }, { now, maxAgeDays: 30 }).flags.outdated).toBe(
      true,
    );
  });
});

describe("output shape", () => {
  it("returns at most 3 sources, best tier first, one per origin", () => {
    const d = run([
      ev(2, "supports"),
      ev(1, "supports", { host: "a.example" }),
      ev(1, "supports", { host: "a.example" }),
      ev(1, "supports"),
      ev(2, "supports"),
    ]);
    expect(d.used).toHaveLength(3);
    expect(d.used.map((u) => u.tier)).toEqual([1, 1, 2]);
  });
  it("is deterministic and does not mutate its input", () => {
    const evidence = [ev(2, "supports"), ev(1, "supports"), ev(3, "contradicts")];
    const copy = structuredClone(evidence);
    expect(run(evidence)).toEqual(run(evidence));
    expect(evidence).toEqual(copy);
  });
});

describe("helpers", () => {
  it("originKey collapses subdomains and handles two-level suffixes", () => {
    expect(originKey({ url: "https://www.example.org/x" })).toBe("example.org");
    expect(originKey({ url: "https://news.bbc.co.uk/x" })).toBe("bbc.co.uk");
    expect(originKey({ url: "https://a.example", originId: " DPA " })).toBe("dpa");
    expect(originKey({ url: "garbage" })).toBe("garbage");
  });
  it("parseEvidenceDate accepts ISO prefixes and rejects garbage", () => {
    expect(parseEvidenceDate("2024")).toBe(Date.UTC(2024, 0, 1));
    expect(parseEvidenceDate("2024-05")).toBe(Date.UTC(2024, 4, 1));
    expect(parseEvidenceDate("2024-05-17T10:00:00Z")).toBe(Date.UTC(2024, 4, 17));
    expect(parseEvidenceDate("yesterday")).toBeUndefined();
    expect(parseEvidenceDate(undefined)).toBeUndefined();
  });
});
