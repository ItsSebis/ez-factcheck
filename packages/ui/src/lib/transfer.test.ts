import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type Settings } from "./settings";
import {
  MAX_CODE_LENGTH,
  TRANSFER_PREFIX,
  TransferError,
  applyPayload,
  checkPassphrase,
  exportSettings,
  generatePassphrase,
  importSettings,
  parsePayload,
} from "./transfer";

const FAST = 100_000; // the lowest count import accepts; the real one (600,000) is covered once below
const settings: Settings = {
  ...DEFAULT_SETTINGS,
  provider: "gemini",
  searchProvider: "searxng",
  searchUrl: "https://private-searx.example.net",
  llmKey: "AIza-SECRET-LLM-KEY-123",
  searchKey: "tvly-SECRET-SEARCH-KEY",
  models: { extract: "m-a", verify: "m-b", judge: "" },
  remember: true,
};
const PASS = "correct horse battery";
const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const problemOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof TransferError ? e.problem : `other: ${String(e)}`;
  }
  return "no error";
};

describe("settings transfer code", () => {
  it("round-trips provider, both keys and models; the code shows none of them", async () => {
    const code = await exportSettings(settings, PASS, FAST);
    expect(code.startsWith(TRANSFER_PREFIX)).toBe(true);
    expect(code.length).toBeLessThan(1500);
    const flat = code + unb64(code.slice(TRANSFER_PREFIX.length));
    for (const secret of ["SECRET", "AIza", "tvly", "gemini", "searxng", "private-searx", "m-a"])
      expect(flat).not.toContain(secret);
    const back = await importSettings(code, PASS);
    expect(back).toEqual({
      provider: "gemini",
      searchProvider: "searxng",
      searchUrl: settings.searchUrl,
      llmKey: settings.llmKey,
      searchKey: settings.searchKey,
      models: settings.models,
    });
  });
  it("works with the real iteration count and ignores whitespace and line breaks in the code", async () => {
    const code = await exportSettings(settings, PASS);
    const wrapped = code.replace(/(.{60})/g, "$1\n  ");
    expect((await importSettings(wrapped, PASS)).llmKey).toBe(settings.llmKey);
  });
  it("every export is different (fresh salt and nonce)", async () => {
    expect(await exportSettings(settings, PASS, FAST)).not.toBe(
      await exportSettings(settings, PASS, FAST),
    );
  });
  it("a wrong passphrase and a damaged code both fail the same way, without revealing anything", async () => {
    const code = await exportSettings(settings, PASS, FAST);
    expect(await problemOf(importSettings(code, "wrong passphrase!"))).toBe(
      "wrong_passphrase_or_damaged",
    );
    const body = JSON.parse(unb64(code.slice(TRANSFER_PREFIX.length))) as Record<string, string>;
    const flipped = {
      ...body,
      ct: body["ct"]!.slice(0, 10) + (body["ct"]![10] === "A" ? "B" : "A") + body["ct"]!.slice(11),
    };
    const damaged = TRANSFER_PREFIX + b64(JSON.stringify(flipped));
    expect(await problemOf(importSettings(damaged, PASS))).toBe("wrong_passphrase_or_damaged");
  });
  it("the parameters are bound to the ciphertext: lowering the iteration count breaks it", async () => {
    const code = await exportSettings(settings, PASS, 200_000);
    const body = JSON.parse(unb64(code.slice(TRANSFER_PREFIX.length))) as Record<string, unknown>;
    const lowered = TRANSFER_PREFIX + b64(JSON.stringify({ ...body, iter: 100_000 }));
    expect(await problemOf(importSettings(lowered, PASS))).toBe("wrong_passphrase_or_damaged");
  });
  it("refuses things that are not codes, other versions and absurd parameters, before doing any work", async () => {
    const good = await exportSettings(settings, PASS, FAST);
    const body = JSON.parse(unb64(good.slice(TRANSFER_PREFIX.length))) as Record<string, unknown>;
    const mk = (o: Record<string, unknown>) => TRANSFER_PREFIX + b64(JSON.stringify(o));
    const cases: [string, string, string][] = [
      ["empty", "", "not_a_code"],
      ["plain text", "hello world", "not_a_code"],
      ["a key", "sk-or-v1-abcdef", "not_a_code"],
      ["bad base64", TRANSFER_PREFIX + "!!!", "not_a_code"],
      ["not json", TRANSFER_PREFIX + b64("nope"), "not_a_code"],
      ["too long", TRANSFER_PREFIX + "A".repeat(MAX_CODE_LENGTH), "not_a_code"],
      ["version 2", mk({ ...body, v: 2 }), "unsupported"],
      ["other kdf", mk({ ...body, kdf: "md5" }), "unsupported"],
      ["iterations 1", mk({ ...body, iter: 1 }), "unsupported"],
      ["iterations 10^10", mk({ ...body, iter: 1e10 }), "unsupported"],
      ["iterations a string", mk({ ...body, iter: "100000" }), "unsupported"],
      ["short salt", mk({ ...body, salt: "AAAA" }), "not_a_code"],
      ["short nonce", mk({ ...body, nonce: "AAAA" }), "not_a_code"],
      ["missing ct", mk({ ...body, ct: undefined }), "not_a_code"],
    ];
    for (const [name, code, expected] of cases)
      expect(await problemOf(importSettings(code, PASS)), name).toBe(expected);
  });
  it("only the known fields come out of a decrypted payload, as bounded strings", () => {
    const p = parsePayload({
      provider: "openrouter",
      llmKey: "k",
      searchKey: 5,
      models: { extract: "x".repeat(600), verify: "ok", judge: null, evil: "y" },
      remember: true,
      __proto__: { polluted: 1 },
      extra: "<script>",
    });
    expect(p).toEqual({
      provider: "openrouter",
      searchProvider: "tavily", // a code from before Brave existed means Tavily
      searchUrl: "",
      llmKey: "k",
      searchKey: "",
      models: { extract: "", verify: "ok", judge: "" },
    });
    expect(() => parsePayload({ provider: "nope" })).toThrow(TransferError);
    expect(() => parsePayload(null)).toThrow(TransferError);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
  it("a payload with an unknown search provider falls back to Tavily", () => {
    expect(parsePayload({ provider: "openrouter", searchProvider: "bing" }).searchProvider).toBe(
      "tavily",
    );
  });
  it("an import changes provider, keys and models but keeps this device's 'remember' choice", () => {
    const current: Settings = { ...DEFAULT_SETTINGS, remember: false, llmKey: "old" };
    const next = applyPayload(current, {
      provider: "gemini",
      searchProvider: "brave",
      searchUrl: "",
      llmKey: "new",
      searchKey: "s",
      models: { extract: "", verify: "", judge: "" },
    });
    expect(next).toMatchObject({
      provider: "gemini",
      searchProvider: "brave",
      llmKey: "new",
      searchKey: "s",
      remember: false,
    });
  });
  it("refuses a short or monotonous passphrase when exporting", async () => {
    expect(checkPassphrase("short")).toBe("passphrase_too_short");
    expect(checkPassphrase("aaaaaaaaaaaaaaaa")).toBe("passphrase_too_simple");
    expect(checkPassphrase("twelve chars+")).toBeNull();
    expect(await problemOf(exportSettings(settings, "short", FAST))).toBe("passphrase_too_short");
  });
  it("generated passphrases are long enough, use no look-alike characters and differ", () => {
    const a = generatePassphrase();
    const b = generatePassphrase();
    expect(a).toMatch(/^([A-HJ-NP-Z2-9]{5}-){4}[A-HJ-NP-Z2-9]{5}$/);
    expect(a).not.toBe(b);
    expect(checkPassphrase(a)).toBeNull();
    // Deterministic source: the mapping uses every symbol exactly once per 32 byte values.
    const seen = new Set<string>();
    for (let v = 0; v < 32; v++)
      seen.add(generatePassphrase((arr) => arr.fill(v)).replace(/-/g, "")[0]!);
    expect(seen.size).toBe(32);
  });
});
