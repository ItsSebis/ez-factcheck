import { describe, expect, it } from "vitest";
import sourcesYaml from "../../../config/sources.yaml?raw";
import { allowedDomains, lookupSource, parseSourcePolicy } from "./sources.js";

const policy = parseSourcePolicy(sourcesYaml);

describe("config/sources.yaml", () => {
  it("is valid and has all three tiers plus a blocklist", () => {
    expect(new Set(policy.sources.map((s) => s.tier))).toEqual(new Set([1, 2, 3]));
    expect(policy.blocklist.length).toBeGreaterThan(0);
    expect(policy.version).toMatch(/\S/);
  });
  it("lists DE and EU sources first in search order", () => {
    const domains = allowedDomains(policy);
    expect(domains.indexOf("destatis.de")).toBeLessThan(domains.indexOf("who.int"));
    expect(domains.indexOf("europa.eu")).toBeLessThan(domains.indexOf("who.int"));
    expect(domains.indexOf("who.int")).toBeLessThan(domains.indexOf("snopes.com"));
  });
});

describe("lookupSource", () => {
  it("matches the domain and its subdomains", () => {
    expect(lookupSource(policy, "https://www.destatis.de/DE/x.html").status).toBe("allowed");
    expect(lookupSource(policy, "https://ec.europa.eu/eurostat/x")).toMatchObject({
      status: "allowed",
      entry: { tier: 1 },
    });
  });
  it("does not match look-alike domains", () => {
    expect(lookupSource(policy, "https://notdestatis.de/").status).toBe("unknown");
    expect(lookupSource(policy, "https://destatis.de.evil.example/").status).toBe("unknown");
  });
  it("uses the most specific entry (path prefix)", () => {
    expect(lookupSource(policy, "https://www.tagesschau.de/faktenfinder/abc")).toMatchObject({
      entry: { tier: 2 },
    });
    expect(lookupSource(policy, "https://www.tagesschau.de/inland/abc")).toMatchObject({
      entry: { tier: 3 },
    });
    expect(lookupSource(policy, "https://www.tagesschau.de/faktenfinderx")).toMatchObject({
      entry: { tier: 3 },
    });
  });
  it("blocks blocklisted domains, including subdomains", () => {
    expect(lookupSource(policy, "https://de.rt.com/x").status).toBe("blocked");
  });
  it("rejects non-http schemes and garbage", () => {
    expect(lookupSource(policy, "javascript:alert(1)").status).toBe("unknown");
    expect(lookupSource(policy, "ftp://destatis.de/x").status).toBe("unknown");
    expect(lookupSource(policy, "not a url").status).toBe("unknown");
  });
});

describe("parseSourcePolicy validation", () => {
  const entry = (extra = "") =>
    `  - domain: a.example\n    tier: 1\n    region: de\n    rationale: long enough rationale\n    evidence: https://example.org/e\n${extra}`;
  const block = (d: string) =>
    `  - domain: ${d}\n    rationale: long enough rationale\n    evidence: https://example.org/e\n`;

  it("accepts a minimal policy", () => {
    expect(() =>
      parseSourcePolicy(`version: v\nsources:\n${entry()}blocklist: []\n`),
    ).not.toThrow();
  });
  it("rejects a missing evidence link", () => {
    const bad = entry().replace(/ {4}evidence.*\n/, "");
    expect(() => parseSourcePolicy(`version: v\nsources:\n${bad}blocklist: []\n`)).toThrow(
      /evidence/,
    );
  });
  it("rejects duplicates", () => {
    expect(() =>
      parseSourcePolicy(`version: v\nsources:\n${entry()}${entry()}blocklist: []\n`),
    ).toThrow(/duplicate/);
  });
  it("rejects a blocklist that overlaps the source list", () => {
    expect(() =>
      parseSourcePolicy(`version: v\nsources:\n${entry()}blocklist:\n${block("x.a.example")}`),
    ).toThrow(/overlaps/);
    expect(() =>
      parseSourcePolicy(`version: v\nsources:\n${entry()}blocklist:\n${block("a.example")}`),
    ).toThrow(/overlaps/);
  });
  it("rejects bad domains, tiers and broken YAML", () => {
    expect(() =>
      parseSourcePolicy(
        `version: v\nsources:\n${entry().replace("a.example", "https://A.example/x")}blocklist: []\n`,
      ),
    ).toThrow();
    expect(() =>
      parseSourcePolicy(
        `version: v\nsources:\n${entry().replace("tier: 1", "tier: 4")}blocklist: []\n`,
      ),
    ).toThrow();
    expect(() => parseSourcePolicy("a: [unclosed")).toThrow(/YAML/);
  });
});
