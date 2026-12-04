import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveFile } from "./resolve-file.js";

const root = mkdtempSync(join(tmpdir(), "resolve-file-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "config"));
mkdirSync(join(root, "apps/api"), { recursive: true });
writeFileSync(join(root, "config/legal.json"), "{}");

describe("resolveFile", () => {
  it("finds a project-relative file when started from a sub folder", () => {
    expect(resolveFile("./config/legal.json", join(root, "apps/api"))).toBe(
      join(root, "config/legal.json"),
    );
  });
  it("prefers the working directory when the file is there", () => {
    writeFileSync(join(root, "apps/api/own.json"), "{}");
    expect(resolveFile("own.json", join(root, "apps/api"))).toBe(join(root, "apps/api/own.json"));
  });
  it("leaves an absolute path and a file that is nowhere as they are", () => {
    expect(resolveFile("/etc/ezfc-nothing.json", root)).toBe("/etc/ezfc-nothing.json");
    expect(resolveFile("./config/nothing.json", join(root, "apps/api"))).toBe(
      "./config/nothing.json",
    );
  });
});
