import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  OPENAI_COMPATIBLE_PRESETS,
  OpenAICompatibleProvider,
  mapStatus,
  parseAndValidate,
} from "./openai-compatible.js";
import { ProviderError, redactSecrets } from "./types.js";
import { completion, jsonResponse, scriptedFetch } from "./testing.js";

const KEY = "sk-or-v1-supersecretkey1234567890";
const schema = z.object({ verdict: z.enum(["a", "b"]), n: z.number() });
const args = { model: "m/x", system: "sys", input: "hello", schema, maxTokens: 500 };
const ok = JSON.stringify({ verdict: "a", n: 1 });

function make(
  responses: Parameters<typeof scriptedFetch>[0],
  cfg: Partial<ConstructorParameters<typeof OpenAICompatibleProvider>[0]> = {},
) {
  const s = scriptedFetch(responses);
  const p = new OpenAICompatibleProvider({
    ...OPENAI_COMPATIBLE_PRESETS.openrouter,
    apiKey: KEY,
    fetch: s.fetch,
    ...cfg,
  });
  return { p, ...s };
}

describe("reasoning effort", () => {
  it("is sent only when the call asks for it and the endpoint supports it", async () => {
    const a = make([jsonResponse(completion(ok)), jsonResponse(completion(ok))]);
    await a.p.generateStructured({ ...args, reasoningEffort: "low" });
    await a.p.generateStructured(args);
    expect(a.requests[0]!.body["reasoning"]).toEqual({ effort: "low" });
    expect(a.requests[1]!.body["reasoning"]).toBeUndefined();
    const gs = scriptedFetch([jsonResponse(completion(ok))]);
    const g2 = new OpenAICompatibleProvider({
      ...OPENAI_COMPATIBLE_PRESETS.gemini,
      apiKey: KEY,
      fetch: gs.fetch,
    });
    await g2.generateStructured({ ...args, reasoningEffort: "low" });
    expect(gs.requests[0]!.body["reasoning"]).toBeUndefined();
  });
});

describe("request shape", () => {
  it("posts to /chat/completions with bearer auth, json_schema and zero temperature", async () => {
    const { p, requests } = make([jsonResponse(completion(ok))]);
    const out = await p.generateStructured(args);
    expect(out.data).toEqual({ verdict: "a", n: 1 });
    const r = requests[0]!;
    expect(r.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(r.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(r.headers["x-title"]).toBe("EZ-Factcheck");
    expect(r.body).toMatchObject({ model: "m/x", temperature: 0, max_tokens: 500 });
    const rf = r.body.response_format as {
      type: string;
      json_schema: { strict: boolean; schema: Record<string, unknown> };
    };
    expect(rf.type).toBe("json_schema");
    expect(rf.json_schema.strict).toBe(true);
    expect(rf.json_schema.schema).not.toHaveProperty("$schema");
    expect(rf.json_schema.schema).toMatchObject({ type: "object", additionalProperties: false });
    const msgs = r.body.messages as { role: string }[];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user"]);
  });
  it("normalizes the base URL and honours max_completion_tokens", async () => {
    const { p, requests } = make([jsonResponse(completion(ok))], {
      baseUrl: "https://example.test/v1///",
      maxTokensParam: "max_completion_tokens",
    });
    await p.generateStructured(args);
    expect(requests[0]!.url).toBe("https://example.test/v1/chat/completions");
    expect(requests[0]!.body).toHaveProperty("max_completion_tokens", 500);
    expect(requests[0]!.body).not.toHaveProperty("max_tokens");
  });
  it("sends images as data URLs and refuses them without vision support", async () => {
    const img = { type: "image", mimeType: "image/png", dataBase64: "AAAA" } as const;
    const { p, requests } = make([jsonResponse(completion(ok))]);
    await p.generateStructured({ ...args, input: [{ type: "text", text: "see" }, img] });
    const content = (requests[0]!.body.messages as { content: unknown[] }[])[1]!.content;
    expect(content[1]).toEqual({
      type: "image_url",
      image_url: { url: "data:image/png;base64,AAAA" },
    });
    const noVision = make([], { supportsVision: false });
    await expect(noVision.p.generateStructured({ ...args, input: [img] })).rejects.toMatchObject({
      kind: "unsupported_input",
    });
  });
  it("rejects an empty key at construction", () => {
    expect(
      () => new OpenAICompatibleProvider({ id: "x", baseUrl: "https://x.test", apiKey: "  " }),
    ).toThrow(ProviderError);
  });
});

describe("usage", () => {
  it("reports tokens and OpenRouter's cost", async () => {
    const { p } = make([
      jsonResponse(
        completion(ok, { usage: { prompt_tokens: 1000, completion_tokens: 50, cost: 0.0012 } }),
      ),
    ]);
    expect((await p.generateStructured(args)).usage).toEqual({
      inputTokens: 1000,
      outputTokens: 50,
      costUsd: 0.0012,
      reported: true,
    });
  });
  it("marks usage as not reported when the provider sends none", async () => {
    const { p } = make([jsonResponse(completion(ok, { usage: null }))]);
    expect((await p.generateStructured(args)).usage).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      reported: false,
    });
  });
});

describe("structured output fallback", () => {
  const rejectSchema = () =>
    jsonResponse(
      { error: { message: "response_format json_schema is not supported by this model" } },
      400,
    );

  it("falls back json_schema -> json_object and remembers it", async () => {
    const { p, requests } = make([
      rejectSchema(),
      jsonResponse(completion(ok)),
      jsonResponse(completion(ok)),
    ]);
    await p.generateStructured(args);
    expect((requests[0]!.body.response_format as { type: string }).type).toBe("json_schema");
    expect((requests[1]!.body.response_format as { type: string }).type).toBe("json_object");
    expect((requests[1]!.body.messages as { content: string }[])[0]!.content).toContain(
      "JSON Schema",
    );
    await p.generateStructured(args);
    expect(requests).toHaveLength(3);
    expect((requests[2]!.body.response_format as { type: string }).type).toBe("json_object");
  });
  it("falls back all the way to prompt-only", async () => {
    const { p, requests } = make([
      rejectSchema(),
      jsonResponse({ error: { message: "json_object response_format unsupported" } }, 400),
      jsonResponse(completion(ok)),
    ]);
    await p.generateStructured(args);
    expect(requests[2]!.body).not.toHaveProperty("response_format");
  });
  it("does not downgrade when a mode is pinned", async () => {
    const { p } = make([rejectSchema()], { structuredMode: "json_schema" });
    await expect(p.generateStructured(args)).rejects.toMatchObject({
      kind: "unsupported_structured_output",
    });
  });
});

describe("validation and repair", () => {
  it("accepts fenced JSON and JSON with surrounding prose", async () => {
    const a = make([jsonResponse(completion("```json\n" + ok + "\n```"))]);
    expect((await a.p.generateStructured(args)).data.n).toBe(1);
    const b = make([jsonResponse(completion("Sure! Here you go: " + ok + " Hope that helps."))]);
    expect((await b.p.generateStructured(args)).data.n).toBe(1);
  });
  it("repairs once, sums usage, and sends the problem back", async () => {
    const bad = JSON.stringify({ verdict: "zzz", n: 1 });
    const { p, requests } = make([jsonResponse(completion(bad)), jsonResponse(completion(ok))]);
    const out = await p.generateStructured(args);
    expect(out.data).toEqual({ verdict: "a", n: 1 });
    expect(out.usage.inputTokens).toBe(200);
    const msgs = requests[1]!.body.messages as { role: string; content: string }[];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(msgs[3]!.content).toContain("verdict");
  });
  it("fails with invalid_output after one failed repair, never a third call", async () => {
    const { p, requests } = make([
      jsonResponse(completion("nope")),
      jsonResponse(completion("still nope")),
    ]);
    await expect(p.generateStructured(args)).rejects.toMatchObject({ kind: "invalid_output" });
    expect(requests).toHaveLength(2);
  });
  it("parseAndValidate reports schema paths", () => {
    const r = parseAndValidate('{"verdict":"a"}', schema);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toContain("n:");
  });
});

describe("error mapping", () => {
  const cases: [number, unknown, string][] = [
    [401, { error: { code: 401, message: "No auth credentials found" } }, "invalid_key"],
    [402, { error: { code: 402, message: "Insufficient credits" } }, "quota_exhausted"],
    [429, { error: { code: 429, message: "Rate limit exceeded" } }, "rate_limited"],
    [
      429,
      { error: { message: "You exceeded your current quota, please check your billing" } },
      "quota_exhausted",
    ],
    [403, { error: { message: "Your input was flagged by moderation" } }, "content_blocked"],
    [404, { error: { message: "No endpoints found for x/y" } }, "model_not_found"],
    [
      400,
      [{ error: { message: "API key not valid. Please pass a valid API key." } }],
      "invalid_key",
    ],
    [400, { error: { message: "Invalid parameter: messages" } }, "bad_request"],
    [502, { error: { message: "Provider returned error" } }, "server"],
    // Real Gemini responses (2026-12-02): errors arrive wrapped in an array.
    [
      503,
      [
        {
          error: {
            code: 503,
            message:
              "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
            status: "UNAVAILABLE",
          },
        },
      ],
      "server",
    ],
    [
      429,
      [
        {
          error: {
            code: 429,
            message: "You exceeded your current quota, please check your plan and billing details.",
            status: "RESOURCE_EXHAUSTED",
          },
        },
      ],
      "quota_exhausted",
    ],
  ];
  it.each(cases)("HTTP %i maps to %s", async (status, body, kind) => {
    const { p } = make([jsonResponse(body, status)]);
    await expect(p.generateStructured(args)).rejects.toMatchObject({ kind, status });
  });
  it("carries Retry-After on rate limits and marks retryable kinds", async () => {
    const { p } = make([
      jsonResponse({ error: { message: "slow down" } }, 429, { "retry-after": "7" }),
    ]);
    const err = await p.generateStructured(args).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).retryAfterSeconds).toBe(7);
    expect((err as ProviderError).retryable).toBe(true);
    expect(mapStatus("x", 402, "no credits").retryable).toBe(false);
  });
  it("detects errors hidden inside a 200 response", async () => {
    const top = make([jsonResponse({ error: { code: 429, message: "upstream rate limited" } })]);
    await expect(top.p.generateStructured(args)).rejects.toMatchObject({ kind: "rate_limited" });
    const nested = make([
      jsonResponse({
        choices: [{ error: { code: 502, message: "model down" }, finish_reason: "error" }],
      }),
    ]);
    await expect(nested.p.generateStructured(args)).rejects.toMatchObject({ kind: "server" });
  });
  it("retries once with double the token cap when a reasoning model runs out of tokens", async () => {
    const { p, requests } = make([
      jsonResponse(completion("", { finish: "length" })),
      jsonResponse(completion(ok)),
    ]);
    const out = await p.generateStructured(args);
    expect(out.data.n).toBe(1);
    expect(requests.map((r) => r.body.max_tokens)).toEqual([500, 1000]);
  });
  it("gives up after that one retry", async () => {
    const { p, requests } = make([
      jsonResponse(completion("", { finish: "length" })),
      jsonResponse(completion("", { finish: "length" })),
    ]);
    await expect(p.generateStructured(args)).rejects.toMatchObject({ kind: "output_truncated" });
    expect(requests).toHaveLength(2);
  });
  it("reports truncation by reasoning models instead of retrying forever", async () => {
    const { p, requests } = make([
      jsonResponse(completion("", { finish: "length" })),
      jsonResponse(completion("", { finish: "length" })),
    ]);
    await expect(p.generateStructured({ ...args, maxTokens: 20_000 })).rejects.toMatchObject({
      kind: "output_truncated",
    });
    expect(requests).toHaveLength(1);
  });
  it("maps network failures and timeouts", async () => {
    const net = make([new TypeError("fetch failed")]);
    await expect(net.p.generateStructured(args)).rejects.toMatchObject({ kind: "network" });
    const to = make([Object.assign(new Error("t"), { name: "TimeoutError" })]);
    await expect(to.p.generateStructured(args)).rejects.toMatchObject({ kind: "timeout" });
  });
  it("classifies a timeout while reading the body as a timeout, not a network error", async () => {
    const slow = new Response(
      new ReadableStream({
        pull() {
          throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
        },
      }),
      { status: 200 },
    );
    const { p } = make([slow]);
    await expect(p.generateStructured(args)).rejects.toMatchObject({
      kind: "timeout",
      retryable: true,
    });
  });
  it("rejects a malformed 200 body", async () => {
    const { p } = make([new Response("<html>gateway</html>", { status: 200 })]);
    await expect(p.generateStructured(args)).rejects.toMatchObject({ kind: "server" });
  });
});

describe("secrets never leak", () => {
  it("redacts the key from error messages even if the provider echoes it", async () => {
    const { p } = make([
      jsonResponse({ error: { message: `Incorrect API key provided: ${KEY}` } }, 401),
    ]);
    const err = (await p.generateStructured(args).catch((e: unknown) => e)) as ProviderError;
    expect(err.message).not.toContain(KEY);
    expect(err.message).not.toContain("supersecret");
    expect(JSON.stringify(err)).not.toContain("supersecret");
  });
  it("redacts keys echoed in non-JSON bodies and via patterns", async () => {
    const { p } = make([new Response(`bad request for Bearer ${KEY}`, { status: 500 })]);
    const err = (await p.generateStructured(args).catch((e: unknown) => e)) as ProviderError;
    expect(err.message).not.toContain("supersecret");
  });
  it("redactSecrets handles known vendor key shapes", () => {
    const text =
      "a sk-abcdefghijkl b tvly-abcdefghijkl c AIzaSyA1234567890123456789012 d Bearer abcdefgh12345";
    const out = redactSecrets(text);
    expect(out).not.toMatch(/sk-abc|tvly-abc|AIzaSy|abcdefgh12345/);
  });
});
