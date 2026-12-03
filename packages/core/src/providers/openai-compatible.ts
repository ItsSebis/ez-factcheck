import { z } from "zod";
import { postJson, parseRetryAfter, type FetchLike, type HttpResult } from "./http.js";
import {
  ProviderError,
  redactSecrets,
  type ContentPart,
  type GenerateArgs,
  type LLMProvider,
  type Usage,
} from "./types.js";

/**
 * One adapter for every OpenAI-compatible chat completions endpoint
 * (OpenAI, OpenRouter, Gemini's compatible endpoint, later Ollama/vLLM).
 *
 * Structured output strategy ("auto"): try `json_schema`, fall back to `json_object`, then to
 * prompt-only JSON when the endpoint rejects the response format. The mode that worked is
 * remembered per instance. In every mode the reply is validated with zod and gets exactly
 * one repair retry before failing with `invalid_output`.
 */

export type StructuredMode = "json_schema" | "json_object" | "prompt";

export type OpenAICompatibleConfig = {
  /** Shown in results and errors, e.g. "openrouter". */
  id: string;
  /** e.g. https://openrouter.ai/api/v1 (with or without trailing slash). */
  baseUrl: string;
  apiKey: string;
  fetch?: FetchLike;
  supportsVision?: boolean;
  /** Default "auto". */
  structuredMode?: "auto" | StructuredMode;
  /** Send `strict: true` with json_schema. Default true. */
  strictSchema?: boolean;
  /** Some newer OpenAI models want max_completion_tokens. Default max_tokens. */
  maxTokensParam?: "max_tokens" | "max_completion_tokens";
  /** The endpoint accepts `reasoning.effort` (OpenRouter does; Gemini's compatible endpoint is not assumed to). */
  supportsReasoningEffort?: boolean;
  /** Extra non-secret headers (e.g. an app title). */
  headers?: Record<string, string>;
  timeoutMs?: number;
};

/** Presets for the settings UI. Models are chosen per role elsewhere. */
export const OPENAI_COMPATIBLE_PRESETS = {
  openai: { id: "openai", baseUrl: "https://api.openai.com/v1", supportsVision: true },
  openrouter: {
    id: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    supportsVision: true,
    headers: { "X-Title": "EZ-Factcheck" },
    supportsReasoningEffort: true,
  },
  gemini: {
    id: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
    supportsVision: true,
  },
} as const satisfies Record<string, Omit<OpenAICompatibleConfig, "apiKey">>;

/** Ceiling for the truncation retry. */
const MAX_RETRY_TOKENS = 16_000;

const DOWNGRADE: Record<StructuredMode, StructuredMode | undefined> = {
  json_schema: "json_object",
  json_object: "prompt",
  prompt: undefined,
};

type Message = { role: "system" | "user" | "assistant"; content: string | unknown[] };

const responseSchema = z.looseObject({
  choices: z
    .array(
      z.looseObject({
        message: z.looseObject({ content: z.string().nullable().optional() }).optional(),
        finish_reason: z.string().nullable().optional(),
        error: z.unknown().optional(),
      }),
    )
    .optional(),
  usage: z
    .looseObject({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      cost: z.number().optional(),
    })
    .nullish(),
  error: z.unknown().optional(),
});

export class OpenAICompatibleProvider implements LLMProvider {
  readonly id: string;
  readonly supportsVision: boolean;
  private readonly fetchFn: FetchLike;
  private readonly endpoint: string;
  private resolvedMode: StructuredMode | undefined;

  constructor(private readonly cfg: OpenAICompatibleConfig) {
    if (!cfg.apiKey.trim()) throw new ProviderError("invalid_key", cfg.id, "No API key given");
    this.id = cfg.id;
    this.supportsVision = cfg.supportsVision ?? false;
    this.fetchFn = cfg.fetch ?? ((...a) => fetch(...a));
    this.endpoint = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    if (cfg.structuredMode && cfg.structuredMode !== "auto") this.resolvedMode = cfg.structuredMode;
  }

  /** The response format that worked so far (undefined before the first successful call). */
  get structuredModeInUse(): StructuredMode | undefined {
    return this.resolvedMode;
  }

  async generateStructured<T>(args: GenerateArgs<T>): Promise<{ data: T; usage: Usage }> {
    const jsonSchema = toJsonSchema(args.schema);
    const userContent = this.userContent(args.input);
    const auto = (this.cfg.structuredMode ?? "auto") === "auto";
    let mode: StructuredMode = this.resolvedMode ?? "json_schema";
    let usage = emptyUsage();

    const baseMessages = (m: StructuredMode): Message[] => [
      { role: "system", content: systemFor(args.system, m, jsonSchema) },
      { role: "user", content: userContent },
    ];

    // 1. First attempt, downgrading the response format if the endpoint rejects it.
    let reply: { content: string; usage: Usage };
    for (;;) {
      try {
        reply = await this.completeWithRoom(args, baseMessages(mode), mode, jsonSchema);
        break;
      } catch (e) {
        const next = DOWNGRADE[mode];
        if (
          auto &&
          next &&
          e instanceof ProviderError &&
          e.kind === "unsupported_structured_output"
        ) {
          mode = next;
          continue;
        }
        throw e;
      }
    }
    if (auto) this.resolvedMode = mode;
    usage = addUsage(usage, reply.usage);

    const first = parseAndValidate(reply.content, args.schema);
    if (first.ok) return { data: first.data, usage };

    // 2. One repair retry. Only schema paths go back, not the model's own text beyond its reply.
    const repair: Message[] = [
      ...baseMessages(mode),
      { role: "assistant", content: reply.content },
      {
        role: "user",
        content: `That reply was not valid: ${first.problem}. Reply again with ONLY the corrected JSON object.`,
      },
    ];
    const retry = await this.completeWithRoom(args, repair, mode, jsonSchema);
    usage = addUsage(usage, retry.usage);
    const second = parseAndValidate(retry.content, args.schema);
    if (second.ok) return { data: second.data, usage };
    throw new ProviderError(
      "invalid_output",
      this.id,
      `Model reply did not match the schema after one repair retry: ${second.problem}`,
    );
  }

  private userContent(input: string | readonly ContentPart[]): string | unknown[] {
    if (typeof input === "string") return input;
    const hasImage = input.some((p) => p.type === "image");
    if (hasImage && !this.supportsVision)
      throw new ProviderError(
        "unsupported_input",
        this.id,
        "This provider/model is not configured for images",
      );
    return input.map((p) =>
      p.type === "text"
        ? { type: "text", text: p.text }
        : { type: "image_url", image_url: { url: `data:${p.mimeType};base64,${p.dataBase64}` } },
    );
  }

  /**
   * Reasoning models can spend the whole token cap on hidden thinking and return nothing
   * (finish_reason "length"). Retry once with double the cap, up to a ceiling.
   */
  private async completeWithRoom<T>(
    args: GenerateArgs<T>,
    messages: Message[],
    mode: StructuredMode,
    jsonSchema: Record<string, unknown>,
  ): Promise<{ content: string; usage: Usage }> {
    try {
      return await this.complete(args, messages, mode, jsonSchema);
    } catch (e) {
      if (!(e instanceof ProviderError) || e.kind !== "output_truncated") throw e;
      const bigger = Math.min(args.maxTokens * 2, MAX_RETRY_TOKENS);
      if (bigger <= args.maxTokens) throw e;
      return this.complete({ ...args, maxTokens: bigger }, messages, mode, jsonSchema);
    }
  }

  private async complete<T>(
    args: GenerateArgs<T>,
    messages: Message[],
    mode: StructuredMode,
    jsonSchema: Record<string, unknown>,
  ): Promise<{ content: string; usage: Usage }> {
    const body: Record<string, unknown> = {
      model: args.model,
      messages,
      temperature: 0,
      [this.cfg.maxTokensParam ?? "max_tokens"]: args.maxTokens,
      ...(this.cfg.supportsReasoningEffort && args.reasoningEffort
        ? { reasoning: { effort: args.reasoningEffort } }
        : {}),
    };
    if (mode === "json_schema") {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: args.schemaName ?? "result",
          strict: this.cfg.strictSchema ?? true,
          schema: jsonSchema,
        },
      };
    } else if (mode === "json_object") {
      body.response_format = { type: "json_object" };
    }

    const res = await postJson({
      fetch: this.fetchFn,
      provider: this.id,
      url: this.endpoint,
      headers: { authorization: `Bearer ${this.cfg.apiKey}`, ...this.cfg.headers },
      body,
      timeoutMs: this.cfg.timeoutMs ?? 180_000,
      secrets: [this.cfg.apiKey],
    });
    if (!res.ok) throw this.httpError(res);

    const parsed = responseSchema.safeParse(res.json);
    if (!parsed.success)
      throw new ProviderError("server", this.id, "Unexpected response format from the provider", {
        status: res.status,
      });
    const data = parsed.data;

    // Some gateways (OpenRouter) report model/provider errors inside a 200 response.
    const embedded = data.error ?? data.choices?.[0]?.error;
    if (embedded) throw this.embeddedError(embedded, res);

    const choice = data.choices?.[0];
    const content = choice?.message?.content ?? "";
    if (choice?.finish_reason === "length" && content.trim() === "")
      throw new ProviderError(
        "output_truncated",
        this.id,
        "The model ran out of tokens before answering. Raise the token limit or use a model with less hidden reasoning.",
      );
    if (choice?.finish_reason === "content_filter")
      throw new ProviderError(
        "content_blocked",
        this.id,
        "The provider's content filter blocked the reply",
      );

    const u = data.usage;
    const usage: Usage = u
      ? {
          inputTokens: u.prompt_tokens ?? 0,
          outputTokens: u.completion_tokens ?? 0,
          ...(typeof u.cost === "number" ? { costUsd: u.cost } : {}),
          reported: true,
        }
      : emptyUsage();
    return { content, usage };
  }

  private message(res: HttpResult): string {
    const err = extractError(res.json);
    return redactSecrets(err.message ?? res.safeText, [this.cfg.apiKey]).slice(0, 300);
  }

  private httpError(res: HttpResult): ProviderError {
    return mapStatus(this.id, res.status, this.message(res), parseRetryAfter(res.headers));
  }

  private embeddedError(embedded: unknown, res: HttpResult): ProviderError {
    const e = z
      .looseObject({
        code: z.union([z.number(), z.string()]).optional(),
        message: z.string().optional(),
      })
      .safeParse(embedded);
    const code = e.success ? Number(e.data.code) : NaN;
    const msg = redactSecrets(e.success ? (e.data.message ?? "Provider error") : "Provider error", [
      this.cfg.apiKey,
    ]).slice(0, 300);
    return mapStatus(
      this.id,
      Number.isFinite(code) ? code : 502,
      msg,
      parseRetryAfter(res.headers),
    );
  }
}

/** Map an HTTP status (real or embedded) plus message to a typed error. Exported for tests. */
export function mapStatus(
  provider: string,
  status: number,
  message: string,
  retryAfter?: number,
): ProviderError {
  const d = { status, ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }) };
  const m = message.toLowerCase();
  if (status === 401) return new ProviderError("invalid_key", provider, message, d);
  // Gemini reports a bad key as 400 "API key not valid".
  if (/api key (is )?not valid|invalid api key|incorrect api key/.test(m))
    return new ProviderError("invalid_key", provider, message, d);
  if (status === 402) return new ProviderError("quota_exhausted", provider, message, d);
  if (status === 429) {
    // Free-tier and credit exhaustion sometimes arrive as 429.
    const exhausted = /quota|insufficient|billing|credit/.test(m) && !/per minute|rate/.test(m);
    return new ProviderError(exhausted ? "quota_exhausted" : "rate_limited", provider, message, d);
  }
  if (status === 403) {
    const blocked = /moderat|flagged|policy|safety|guardrail/.test(m);
    return new ProviderError(blocked ? "content_blocked" : "invalid_key", provider, message, d);
  }
  if (status === 404) return new ProviderError("model_not_found", provider, message, d);
  if (status === 408) return new ProviderError("timeout", provider, message, d);
  if (status === 400 || status === 422) {
    if (/response_format|json_schema|structured|json mode|json_object/.test(m))
      return new ProviderError("unsupported_structured_output", provider, message, d);
    return new ProviderError("bad_request", provider, message, d);
  }
  return new ProviderError("server", provider, message, d);
}

function extractError(json: unknown): { message?: string } {
  const root = Array.isArray(json) ? json[0] : json; // Gemini sometimes wraps errors in an array
  const parsed = z
    .looseObject({
      error: z.union([z.string(), z.looseObject({ message: z.string().optional() })]).optional(),
    })
    .safeParse(root);
  if (!parsed.success || parsed.data.error === undefined) return {};
  return typeof parsed.data.error === "string"
    ? { message: parsed.data.error }
    : parsed.data.error.message
      ? { message: parsed.data.error.message }
      : {};
}

function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, reported: false };
}

function addUsage(a: Usage, b: Usage): Usage {
  const cost =
    a.costUsd === undefined && b.costUsd === undefined
      ? undefined
      : (a.costUsd ?? 0) + (b.costUsd ?? 0);
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(cost === undefined ? {} : { costUsd: cost }),
    reported: a.reported || b.reported,
  };
}

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const out: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete out.$schema;
  return out;
}

function systemFor(
  system: string,
  mode: StructuredMode,
  jsonSchema: Record<string, unknown>,
): string {
  if (mode === "json_schema") return system;
  return `${system}\n\nReturn ONLY a single JSON object (no markdown fences, no commentary) that conforms to this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
}

/** Strip markdown fences and surrounding prose, then parse and validate. */
export function parseAndValidate<T>(
  content: string,
  schema: z.ZodType<T>,
): { ok: true; data: T } | { ok: false; problem: string } {
  const json = extractJsonText(content);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, problem: "it was not parseable JSON" };
  }
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, data: r.data };
  const issues = r.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
  return { ok: false, problem: `schema violations: ${issues}` };
}

function extractJsonText(content: string): string {
  const t = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  if (fenced?.[1]) return fenced[1];
  if (t.startsWith("{") || t.startsWith("[")) return t;
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  return start >= 0 && end > start ? t.slice(start, end + 1) : t;
}
