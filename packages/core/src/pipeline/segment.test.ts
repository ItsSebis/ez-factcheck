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

import { BudgetExceededError } from "../providers/budget.js";
import { ProviderError } from "../providers/types.js";
import { segmentText, splitIntoChunks } from "./segment.js";
import { stubLLM } from "./testing.js";

const para = (n: number, len = 200) =>
  `Absatz ${n}: ` +
  "Die Bundesregierung stellte am Dienstag neue Zahlen vor. ".repeat(Math.ceil(len / 55));

describe("splitIntoChunks", () => {
  it("returns one piece for short text and none for empty text", () => {
    expect(splitIntoChunks("kurz", 100)).toEqual([[0, 4]]);
    expect(splitIntoChunks("", 100)).toEqual([]);
  });

  it("cuts at paragraph boundaries, never overlaps, covers all non-space text, respects max", () => {
    const text = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => para(n, 400)).join("\n\n");
    const max = 1000;
    const chunks = splitIntoChunks(text, max);
    expect(chunks.length).toBeGreaterThan(2);
    let prevEnd = 0;
    for (const [s, e] of chunks) {
      expect(e - s).toBeLessThanOrEqual(max);
      expect(s).toBeGreaterThanOrEqual(prevEnd);
      prevEnd = e;
      // starts and ends on paragraph edges
      expect(text.slice(s, e)).toMatch(/^Absatz \d/);
      expect(text.slice(s, e)).toMatch(/\.\s*$/);
    }
    const covered = chunks.map(([s, e]) => text.slice(s, e)).join("");
    expect(covered.replace(/\s+/g, "")).toBe(text.replace(/\s+/g, ""));
  });

  it("splits one huge paragraph at sentence ends, and a huge sentence hard", () => {
    const sentences = Array.from(
      { length: 40 },
      (_, i) => `Satz Nummer ${i} sagt etwas Wichtiges.`,
    ).join(" ");
    const a = splitIntoChunks(sentences, 300);
    expect(a.length).toBeGreaterThan(3);
    for (const [s, e] of a) {
      expect(e - s).toBeLessThanOrEqual(300);
      expect(sentences.slice(s, e).trimEnd().endsWith(".")).toBe(true);
    }
    const blob = "x".repeat(1000);
    expect(splitIntoChunks(blob, 300)).toEqual([
      [0, 300],
      [300, 600],
      [600, 900],
      [900, 1000],
    ]);
  });
});

const stmt = (quote: string, type: "fact_claim" | "opinion" = "fact_claim") => ({
  quote,
  type,
  claim: type === "fact_claim" ? quote : null,
  checkable: type === "fact_claim",
  ref_period: type === "fact_claim" ? "2023" : null,
  search_query: type === "fact_claim" ? "Zahlen Bundesregierung Dienstag" : null,
  opinion_kind: type === "opinion" ? ("value_judgment" as const) : null,
  rationale: "x",
});

describe("segmentText on long text", () => {
  // Each piece's model reply quotes the first sentence of that piece (found in the piece text).
  const first = (input: string) => /Absatz \d+: [^.]+\./.exec(input)?.[0] ?? "";
  const text = [1, 2, 3, 4, 5, 6].map((n) => para(n, 600)).join("\n\n");

  it("calls the model once per piece and maps quotes to offsets in the whole text", async () => {
    const llm = stubLLM({
      segment: (c) => ({ language: "de", statements: [stmt(first(c.input))] }),
    });
    const r = await segmentText({ llm, model: "m", text, maxClaims: 15, chunkChars: 1500 });
    expect(llm.calls.length).toBeGreaterThan(2);
    expect(r.claims.length).toBe(llm.calls.length);
    expect(r.failedChunks).toBe(0);
    for (const c of r.claims) expect(text.slice(...c.span)).toBe(c.quote);
    // ids run c1..cN in text order, spans ascend and never overlap
    expect(r.claims.map((c) => c.id)).toEqual(r.claims.map((_, i) => `c${i + 1}`));
    for (let i = 1; i < r.claims.length; i++)
      expect(r.claims[i]!.span[0]).toBeGreaterThanOrEqual(r.claims[i - 1]!.span[1]);
    expect(r.language).toBe("de");
  });

  it("applies the claim cap across pieces in text order", async () => {
    const llm = stubLLM({
      segment: (c) => ({
        language: "de",
        statements: [
          stmt(first(c.input)),
          stmt(first(c.input).replace("Absatz", "Absatz"), "opinion"),
        ],
      }),
    });
    const r = await segmentText({ llm, model: "m", text, maxClaims: 2, chunkChars: 1500 });
    expect(r.claims).toHaveLength(2);
    expect(r.droppedOverCap).toBeGreaterThan(0);
    expect(r.claims[0]!.quote).toContain("Absatz 1");
  });

  it("skips a piece that fails for a non-fatal reason and counts it", async () => {
    let n = 0;
    const llm = stubLLM({
      segment: (c) => {
        if (++n === 2) throw new ProviderError("invalid_output", "stub", "not parseable");
        return { language: "de", statements: [stmt(first(c.input))] };
      },
    });
    const r = await segmentText({ llm, model: "m", text, maxClaims: 15, chunkChars: 1500 });
    expect(r.failedChunks).toBe(1);
    expect(r.claims.length).toBe(llm.calls.length - 1);
  });

  it("fails when every piece fails, and stops at once on a rejected key or an exhausted budget", async () => {
    const bad = stubLLM({
      segment: () => {
        throw new ProviderError("timeout", "stub", "slow");
      },
    });
    await expect(
      segmentText({ llm: bad, model: "m", text, maxClaims: 15, chunkChars: 1500 }),
    ).rejects.toMatchObject({ kind: "timeout" });
    const key = stubLLM({
      segment: () => {
        throw new ProviderError("invalid_key", "stub", "no");
      },
    });
    await expect(
      segmentText({ llm: key, model: "m", text, maxClaims: 15, chunkChars: 1500 }),
    ).rejects.toMatchObject({ kind: "invalid_key" });
    const budget = stubLLM({
      segment: () => {
        throw new BudgetExceededError("tokens", "out");
      },
    });
    await expect(
      segmentText({ llm: budget, model: "m", text, maxClaims: 15, chunkChars: 1500 }),
    ).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it("short text still takes exactly one call", async () => {
    const llm = stubLLM({ segment: () => ({ language: "de", statements: [] }) });
    await segmentText({ llm, model: "m", text: "Kurzer Text.", maxClaims: 15 });
    expect(llm.calls).toHaveLength(1);
  });
});

describe("reasoning cap", () => {
  const seg = () => ({ language: "de" as const, statements: [] });
  it("short text runs uncapped; long text and every piece of it run capped", async () => {
    const short = stubLLM({ segment: seg });
    await segmentText({
      llm: short,
      model: "m",
      text: "Kurz.",
      maxClaims: 5,
      longTextEffort: "low",
    });
    expect(short.calls.map((c) => c.reasoningEffort)).toEqual([undefined]);

    const mid = stubLLM({ segment: seg });
    await segmentText({
      llm: mid,
      model: "m",
      text: para(1, 1200),
      maxClaims: 5,
      longTextEffort: "low",
    });
    expect(mid.calls.map((c) => c.reasoningEffort)).toEqual(["low"]);

    const long = stubLLM({ segment: seg });
    const text = [1, 2, 3, 4, 5, 6].map((n) => para(n, 600)).join("\n\n");
    await segmentText({
      llm: long,
      model: "m",
      text,
      maxClaims: 5,
      chunkChars: 1500,
      longTextEffort: "low",
    });
    expect(long.calls.length).toBeGreaterThan(1);
    expect(long.calls.every((c) => c.reasoningEffort === "low")).toBe(true);
  });
});
