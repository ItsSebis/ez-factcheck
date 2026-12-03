import { describe, expect, it } from "vitest";
import { fixtures } from "@ez-factcheck/core";
import en from "../locales/en.json";
import { exportFileName, toJson, toMarkdown, type T } from "./export";
import { wrapLines } from "./card";

const dict = en as Record<string, string>;
const t: T = (key, opts) =>
  (dict[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts?.[k] ?? ""));
const result = fixtures[0]!.result;

describe("markdown export", () => {
  it("contains the summary, every claim and its sources", () => {
    const md = toMarkdown(result, t);
    expect(md).toContain(result.summary.replace(/\s+/g, " "));
    for (const c of result.claims) expect(md).toContain(c.text.split(" ")[0]);
    for (const c of result.claims)
      for (const s of c.sources) expect(md).toContain(new URL(s.url).host);
    expect(md).toContain("## Grades");
  });
  it("escapes markup from the checked text and never emits javascript: links", () => {
    const bad = structuredClone(result);
    bad.claims[0]!.text = "A <script>alert(1)</script> [x](javascript:alert(1)) *bold*";
    const md = toMarkdown(bad, t);
    expect(md).not.toContain("<script>");
    expect(md).not.toMatch(/(?<!\\)\]\(javascript:/i);
    expect(md).toContain("\\*bold\\*");
  });
  it("keeps parentheses in URLs from ending the link", () => {
    const r = structuredClone(result);
    const c = r.claims.find((x) => x.sources.length > 0)!;
    c.sources[0]!.url = "https://en.wikipedia.org/wiki/Foo_(bar)";
    expect(toMarkdown(r, t)).toContain("Foo_%28bar%29)");
  });
  it("uses a file name without text from the input", () => {
    expect(exportFileName(result, "md")).toMatch(/^ez-factcheck-[\d-]+\.md$/);
  });
  it("json round-trips", () => {
    expect(JSON.parse(toJson(result))).toEqual(JSON.parse(JSON.stringify(result)));
  });
});

describe("wrapLines", () => {
  const m = (s: string) => s.length * 10;
  it("wraps and truncates with an ellipsis", () => {
    const lines = wrapLines(m, "one two three four five six seven eight", 100, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/…$/);
    for (const l of lines) expect(m(l)).toBeLessThanOrEqual(100);
  });
  it("does not add an ellipsis when everything fits", () => {
    expect(wrapLines(m, "short text", 400, 2)).toEqual(["short text"]);
  });
  it("copes with one very long word", () => {
    const lines = wrapLines(m, "x".repeat(50), 100, 1);
    expect(lines).toHaveLength(1);
    expect(m(lines[0]!)).toBeLessThanOrEqual(100);
  });
});
