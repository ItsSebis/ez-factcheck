import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { loadLegal } from "./legal.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const good = {
  operatorName: "Erika Beispiel",
  street: "Musterweg 1",
  postalCode: "12345",
  city: "Musterstadt",
  email: "erika@example.org",
  hosting: "own server in Germany",
};

describe("legal details", () => {
  it("are optional: /api/legal says not configured", async () => {
    const app = createApp(parseEnv({}), { policy });
    expect(await (await app.request("/api/legal")).json()).toEqual({ configured: false });
  });
  it("are served when configured, with defaults", async () => {
    const app = createApp(parseEnv({ LEGAL_JSON: JSON.stringify(good) }), { policy });
    expect(await (await app.request("/api/legal")).json()).toMatchObject({
      configured: true,
      operatorName: "Erika Beispiel",
      country: "Deutschland",
    });
  });
  it("refuse the example file with its REPLACE placeholders", () => {
    const example = readFileSync(
      new URL("../../../config/legal.example.json", import.meta.url),
      "utf8",
    );
    expect(() => loadLegal(example)).toThrow(/REPLACE/);
  });
  it("accept empty optional fields", () => {
    expect(loadLegal(JSON.stringify({ ...good, phone: "", vatId: "" }))?.phone).toBeUndefined();
  });
  it("refuse bad JSON, a bad email and missing fields at startup", () => {
    expect(
      () => parseEnv({ LEGAL_JSON: "{" }) && createApp(parseEnv({ LEGAL_JSON: "{" }), { policy }),
    ).toThrow(/valid JSON/);
    expect(() => loadLegal(JSON.stringify({ ...good, email: "nope" }))).toThrow(/Invalid legal/);
    expect(() => loadLegal(JSON.stringify({ operatorName: "x" }))).toThrow(/Invalid legal/);
  });
});
