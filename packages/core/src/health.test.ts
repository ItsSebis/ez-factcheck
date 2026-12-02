import { describe, expect, it } from "vitest";
import { APP_NAME, healthSchema } from "./index.js";

describe("health schema", () => {
  it("accepts a valid payload", () => {
    expect(healthSchema.parse({ ok: true, name: APP_NAME })).toEqual({ ok: true, name: APP_NAME });
  });
  it("rejects ok:false", () => {
    expect(healthSchema.safeParse({ ok: false, name: APP_NAME }).success).toBe(false);
  });
});
