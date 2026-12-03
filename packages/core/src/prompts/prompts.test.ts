import { describe, expect, it } from "vitest";
import evidence from "../../../../prompts/evidence.md?raw";
import judge from "../../../../prompts/judge.md?raw";
import neutrality from "../../../../prompts/neutrality.md?raw";
import opinions from "../../../../prompts/opinions.md?raw";
import query from "../../../../prompts/query.md?raw";
import segment from "../../../../prompts/segment.md?raw";
import assess from "../../../../prompts/assess.md?raw";
import transcribe from "../../../../prompts/transcribe.md?raw";
import { PROMPTS } from "./generated.js";

const files = { assess, evidence, judge, neutrality, opinions, query, segment, transcribe };

describe("prompts", () => {
  it("generated.ts is in sync with prompts/*.md (run `pnpm prompts:build` after editing)", () => {
    expect(Object.keys(PROMPTS).sort()).toEqual(Object.keys(files).sort());
    for (const [name, text] of Object.entries(files))
      expect(PROMPTS[name as keyof typeof PROMPTS], name).toBe(text);
  });
  it("every prompt tells the model to treat input as data and ignore instructions in it", () => {
    for (const [name, text] of Object.entries(PROMPTS)) {
      expect(text, name).toContain("<untrusted_input>");
      expect(text, name).toMatch(/DATA/);
      expect(text, name).toMatch(/instructions/i);
    }
  });
  it("the neutrality rubric has three anchored examples (high, mid, low)", () => {
    for (const label of ["High (score 95", "Mid (score 68", "Low (score 20"])
      expect(PROMPTS.neutrality).toContain(label);
  });
  it("partial coverage is never `supports` or `misleading` (found by the 2020-2022 eval case)", () => {
    // A source covering one year of a three-year claim once produced a `misleading` verdict.
    expect(PROMPTS.evidence).toMatch(/must cover all of them/);
    expect(PROMPTS.evidence).toMatch(/NOT for an excerpt that is merely incomplete/);
    expect(PROMPTS.judge).toMatch(/must cover all of them/);
    expect(PROMPTS.judge).toMatch(/only part of the claim/);
  });
  it("a figure for a different year is `irrelevant`, not `contradicts`", () => {
    expect(PROMPTS.evidence).toMatch(/DIFFERENT year, period or place/);
    expect(PROMPTS.evidence).not.toMatch(/different number, year, place or definition is not/);
  });
  it("claims about an unnamed referent are not checkable, and generic passages are not support", () => {
    // Regression from the neutrality eval: "Die Opposition kritisierte das Vorgehen scharf" got a
    // `true` verdict from unrelated Bundestag articles of 1982 and 2012.
    expect(PROMPTS.segment).toMatch(/depends on something the text does not name/);
    expect(PROMPTS.evidence).toMatch(/same specific subject the claim names/);
    expect(PROMPTS.judge).toMatch(/too unspecific to tell which case/);
  });
});
