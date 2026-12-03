import { fixtures } from "@ez-factcheck/core";
import { describe, expect, it } from "vitest";
import { buildSegments, toItems } from "./segments";

describe("buildSegments", () => {
  it.each(fixtures)("$id: segments reassemble the original text", ({ result }) => {
    const items = toItems(result.claims, result.opinions);
    const segs = buildSegments(result.text, items);
    expect(segs.map((s) => s.text).join("")).toBe(result.text);
    expect(segs.filter((s) => s.item).length).toBe(items.length);
  });
});
