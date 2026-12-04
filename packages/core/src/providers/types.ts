import type { z } from "zod";
import type { Region } from "../sources.js";

// ---------------------------------------------------------------- LLM

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  /** Cost in USD when the provider reports it (OpenRouter does). */
  costUsd?: number;
  /** False when the provider sent no usage block, so the numbers are zeros, not measurements. */
  reported: boolean;
};

export type TextPart = { type: "text"; text: string };
export type ImagePart = { type: "image"; mimeType: string; dataBase64: string };
export type ContentPart = TextPart | ImagePart;

export type GenerateArgs<T> = {
  model: string;
  system: string;
  /** The user message. Untrusted text must already be wrapped in delimited blocks by the caller. */
  input: string | readonly ContentPart[];
  schema: z.ZodType<T>;
  /** Cap on generated tokens for this call. */
  maxTokens: number;
  /**
   * Cap on hidden reasoning for reasoning models, where the endpoint supports it. Long structured
   * extraction on a reasoning model otherwise takes minutes (gpt-5-nano: 363 s against 14 s at "low").
   */
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
  /** Name sent with json_schema response formats (letters, digits, _ and -). */
  schemaName?: string;
};

export interface LLMProvider {
  readonly id: string;
  readonly supportsVision: boolean;
  generateStructured<T>(args: GenerateArgs<T>): Promise<{ data: T; usage: Usage }>;
}

// ---------------------------------------------------------------- Search

export type SearchHit = {
  url: string;
  title: string;
  snippet: string;
  publishedDate?: string;
  /** Full page text when the backend returns it (Tavily raw content). Still goes through the verbatim check. */
  content?: string;
};

export type SearchOptions = {
  /** Required and non-empty: searching the open web would defeat the source policy. */
  allowedDomains: readonly string[];
  max: number;
  region?: Region;
  /**
   * Source discovery (M5b): search the open web and keep only domain, url and title of the hits,
   * so unlisted domains can be suggested for review. Only `discoverUnlisted` sets this; the hits
   * never reach the evidence path. `allowedDomains` may then be empty.
   */
  discovery?: boolean;
};

export type SearchResponse = {
  hits: SearchHit[];
  /** Billing units used (Tavily credits, Brave requests; 0 for a free self-hosted search). */
  credits: number;
  /**
   * Upstream engines that did not answer, when the provider can tell (SearXNG). The hits are then
   * possibly incomplete; the run says so instead of reading "nothing found" as "nothing exists".
   */
  degraded?: string[];
};

export interface SearchProvider {
  readonly id: string;
  search(query: string, opts: SearchOptions): Promise<SearchResponse>;
}

// ---------------------------------------------------------------- Errors

export type ProviderErrorKind =
  | "invalid_key"
  | "quota_exhausted"
  | "rate_limited"
  | "bad_request"
  | "model_not_found"
  | "unsupported_structured_output"
  | "unsupported_input"
  | "content_blocked"
  | "output_truncated"
  | "invalid_output"
  | "timeout"
  | "network"
  | "server"
  /** The host environment refused more outgoing requests (Cloudflare Workers subrequest limit). */
  | "request_limit";

const RETRYABLE: ReadonlySet<ProviderErrorKind> = new Set([
  "rate_limited",
  "timeout",
  "network",
  "server",
]);

/** Thrown by a fetch wrapper that has used up the host's outgoing-request allowance for this check. */
export class RequestLimitError extends Error {
  override readonly name = "RequestLimitError";
}

/** Typed provider failure. Messages are redacted: they never contain the API key. */
export class ProviderError extends Error {
  override readonly name = "ProviderError";
  readonly status: number | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    readonly kind: ProviderErrorKind,
    readonly provider: string,
    message: string,
    details: { status?: number; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.status = details.status;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.kind);
  }
}

// ---------------------------------------------------------------- Secret redaction

const SECRET_PATTERNS: readonly RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bsk-[A-Za-z0-9_-]{8,}/g, // OpenAI / OpenRouter style
  /\btvly-[A-Za-z0-9_-]{8,}/g, // Tavily
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google
];

/** Remove known secrets and anything that looks like an API key from text before it is shown or logged. */
export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of secrets) if (s.length >= 8) out = out.split(s).join("[redacted]");
  for (const p of SECRET_PATTERNS) out = out.replace(p, "[redacted]");
  return out;
}
