import { describe, expect, it } from "vitest";
import { safeHref } from "./safe-url";

describe("safeHref", () => {
  it("passes http and https", () => {
    expect(safeHref("https://www.destatis.de/a?b=1#c")).toBe("https://www.destatis.de/a?b=1#c");
    expect(safeHref("http://example.org/")).toBe("http://example.org/");
  });
  it("refuses script, data, file, relative and malformed targets", () => {
    for (const u of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "file:///etc/passwd",
      "//evil.example/x",
      "/relative",
      "",
      "not a url",
    ])
      expect(safeHref(u), u).toBeUndefined();
    expect(safeHref(undefined)).toBeUndefined();
  });
});
