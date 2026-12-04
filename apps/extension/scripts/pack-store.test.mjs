import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPECTED_PERMISSIONS, checkManifest } from "./pack-store.mjs";
import { readZip, zipFiles } from "./zip.mjs";

const good = {
  manifest_version: 3,
  version: "0.1.0",
  permissions: EXPECTED_PERMISSIONS,
  background: { service_worker: "background.js" },
  side_panel: { default_path: "sidepanel.html" },
  icons: { 16: "icon-16.png" },
};
const files = ["manifest.json", "background.js", "sidepanel.html", "icon-16.png"];

describe("zip writer", () => {
  it("round-trips, keeps names, and is readable by the system unzip", () => {
    const entries = [
      { name: "manifest.json", data: Buffer.from('{"a":1}') },
      { name: "assets/x.js", data: Buffer.from("x".repeat(5000)) },
      { name: "icon.png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
    ];
    const zip = zipFiles(entries);
    expect(readZip(zip).map((e) => e.name)).toEqual(entries.map((e) => e.name));
    expect(readZip(zip)[1].data.equals(entries[1].data)).toBe(true);
    expect(zipFiles(entries).equals(zip)).toBe(true); // same input, same bytes
    const dir = mkdtempSync(join(tmpdir(), "zip-test-"));
    try {
      writeFileSync(join(dir, "t.zip"), zip);
      const out = execFileSync("unzip", ["-t", join(dir, "t.zip")], { encoding: "utf8" });
      expect(out).toContain("No errors detected");
      expect(execFileSync("unzip", ["-Z1", join(dir, "t.zip")], { encoding: "utf8" })).toMatch(
        /^manifest\.json\n/,
      );
    } catch (e) {
      if (e.code !== "ENOENT") throw e; // no unzip installed: the reader check above stands
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("refuses names that could escape the folder", () => {
    for (const name of ["/abs", "../up", "a\\b"])
      expect(() => zipFiles([{ name, data: Buffer.from("x") }])).toThrow(/bad entry name/);
  });
  it("detects a damaged archive", () => {
    const zip = zipFiles([{ name: "a.txt", data: Buffer.from("hello hello hello") }]);
    zip[40] ^= 0xff;
    expect(() => readZip(zip)).toThrow();
  });
});

describe("store package check", () => {
  it("accepts the production manifest", () => {
    expect(() => checkManifest(good, files, "0.1.0")).not.toThrow();
  });
  it("rejects the e2e build (host access) and any permission drift", () => {
    expect(() =>
      checkManifest({ ...good, host_permissions: ["<all_urls>"] }, files, "0.1.0"),
    ).toThrow(/e2e build/);
    expect(() =>
      checkManifest({ ...good, permissions: [...EXPECTED_PERMISSIONS, "tabs"] }, files, "0.1.0"),
    ).toThrow(/permissions differ/);
  });
  it("rejects a version mismatch, a bad version, a missing file and source files", () => {
    expect(() => checkManifest(good, files, "0.2.0")).toThrow(/!= 0.2.0/);
    expect(() => checkManifest({ ...good, version: "1.0.0-beta" }, files, "1.0.0-beta")).toThrow(
      /integers/,
    );
    expect(() => checkManifest(good, files.slice(0, 3), "0.1.0")).toThrow(/icon-16.png/);
    expect(() => checkManifest(good, [...files, "src/x.ts"], "0.1.0")).toThrow(/unexpected file/);
  });
});
