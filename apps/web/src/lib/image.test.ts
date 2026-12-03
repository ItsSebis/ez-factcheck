import { describe, expect, it } from "vitest";
import { checkFile, fitSize, MAX_FILE_BYTES } from "./image";

describe("image helpers", () => {
  it("fits into the maximum side without enlarging", () => {
    expect(fitSize(3200, 1600)).toEqual({ width: 1600, height: 800 });
    expect(fitSize(800, 3200)).toEqual({ width: 400, height: 1600 });
    expect(fitSize(500, 300)).toEqual({ width: 500, height: 300 });
    expect(fitSize(1, 5000)).toEqual({ width: 1, height: 1600 });
  });
  it("accepts only image types and sane sizes", () => {
    expect(checkFile({ type: "image/png", size: 10 })).toBeUndefined();
    expect(checkFile({ type: "image/svg+xml", size: 10 })).toBe("type");
    expect(checkFile({ type: "application/pdf", size: 10 })).toBe("type");
    expect(checkFile({ type: "text/html", size: 10 })).toBe("type");
    expect(checkFile({ type: "image/jpeg", size: MAX_FILE_BYTES + 1 })).toBe("too_big");
  });
});
