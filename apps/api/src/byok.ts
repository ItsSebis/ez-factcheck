import type { Context } from "hono";
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  ProviderError,
  BraveProvider,
  SearxngProvider,
  TavilyProvider,
  type ModelsByRole,
  type SafeFetchLike,
  type SearchProvider,
} from "@ez-factcheck/core";
import { z } from "zod";
import type { AppContext, FetchLike } from "./context.js";

/**
 * Per-request BYOK credentials. They come from request headers only, are used for this one
 * request and are never stored or logged:
 *   X-LLM-Provider: openrouter | gemini
 *   X-LLM-Key: the user's key
 *   X-Search-Key: optional search key (without it claims end "unverifiable")
 *   X-Search-Provider: tavily (default) | brave | searxng: whose key X-Search-Key is
 *   X-Search-Url: the SearXNG instance address (required for searxng; the key is then optional)
 *   X-LLM-Model-Extract / -Verify / -Judge: optional model overrides
 */
const providerSchema = z.enum(["openrouter", "gemini"]);
const searchProviderSchema = z.enum(["tavily", "brave", "searxng"]);
/** Model ids look like "vendor/name:tag"; anything else is rejected before it reaches a URL or log. */
const modelSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/);

export type Credentials = {
  providerName: z.infer<typeof providerSchema>;
  searchProviderName: z.infer<typeof searchProviderSchema>;
  llmKey: string;
  searchKey: string;
  /** SearXNG instance address (empty for the other search providers). */
  searchUrl: string;
  models: ModelsByRole;
  /** Every secret of this request, for redaction. */
  secrets: string[];
};

export type CredentialsResult =
  | { ok: true; value: Credentials }
  | { ok: false; status: 400 | 401; kind: "bad_request" | "invalid_key"; message: string };

export function readCredentials(c: Context): CredentialsResult {
  const llmKey = c.req.header("x-llm-key")?.trim() ?? "";
  const searchKey = c.req.header("x-search-key")?.trim() ?? "";
  const searchUrl = c.req.header("x-search-url")?.trim() ?? "";
  const provider = providerSchema.safeParse(c.req.header("x-llm-provider")?.trim());
  // Absent means Tavily, so clients from before Brave keep working.
  const searchProvider = searchProviderSchema.safeParse(
    c.req.header("x-search-provider")?.trim() || "tavily",
  );
  if (!searchProvider.success)
    return {
      ok: false,
      status: 400,
      kind: "bad_request",
      message: "Header X-Search-Provider must be tavily or brave.",
    };
  if (!provider.success)
    return {
      ok: false,
      status: 400,
      kind: "bad_request",
      message: "Header X-LLM-Provider must be openrouter or gemini.",
    };
  if (!llmKey)
    return { ok: false, status: 401, kind: "invalid_key", message: "Header X-LLM-Key is missing." };
  if (searchProvider.data === "searxng" && (!searchUrl || searchUrl.length > 300))
    return {
      ok: false,
      status: 400,
      kind: "bad_request",
      message:
        "Header X-Search-Url must hold the SearXNG instance address (at most 300 characters).",
    };

  const models: ModelsByRole = { ...PROVIDER_PRESETS[provider.data].models };
  for (const role of ["extract", "verify", "judge"] as const) {
    const raw = c.req.header(`x-llm-model-${role}`)?.trim();
    if (!raw) continue;
    const parsed = modelSchema.safeParse(raw);
    if (!parsed.success)
      return {
        ok: false,
        status: 400,
        kind: "bad_request",
        message: `Header X-LLM-Model-${role[0]?.toUpperCase()}${role.slice(1)} is not a valid model id.`,
      };
    models[role] = parsed.data;
  }
  return {
    ok: true,
    value: {
      providerName: provider.data,
      searchProviderName: searchProvider.data,
      llmKey,
      searchKey,
      searchUrl: searchProvider.data === "searxng" ? searchUrl : "",
      models,
      // The instance address is not a secret, but it is the user's own: never echoed in an error.
      secrets: [llmKey, searchKey, searchProvider.data === "searxng" ? searchUrl : ""].filter(
        Boolean,
      ),
    },
  };
}

export type BuiltProviders =
  | {
      ok: true;
      llm: OpenAICompatibleProvider;
      search: SearchProvider | undefined;
    }
  | { ok: false; status: 400 | 401; kind: "bad_request" | "invalid_key"; message: string };

/** What the server can do for SearXNG: only where a connector with the address check exists (Node). */
export type SearxngSupport = { fetch: SafeFetchLike; allowPrivate: boolean } | undefined;

export function searxngSupport(ctx: AppContext): SearxngSupport {
  return ctx.searxngFetch
    ? { fetch: ctx.searxngFetch, allowPrivate: ctx.env.SEARXNG_ALLOW_PRIVATE }
    : undefined;
}

export function buildProviders(
  cred: Credentials,
  fetchFn: FetchLike | undefined,
  searxng?: SearxngSupport,
): BuiltProviders {
  try {
    if (cred.searchProviderName === "searxng" && !searxng)
      return {
        ok: false,
        status: 400,
        kind: "bad_request",
        message: "This server cannot use SearXNG (it needs a server that can fetch safely).",
      };
    const preset = PROVIDER_PRESETS[cred.providerName];
    const fetchOpt = fetchFn ? { fetch: fetchFn } : {};
    return {
      ok: true,
      llm: new OpenAICompatibleProvider({
        ...preset.connection,
        apiKey: cred.llmKey,
        ...fetchOpt,
      }),
      search:
        cred.searchProviderName === "searxng" && searxng
          ? new SearxngProvider({
              baseUrl: cred.searchUrl,
              apiKey: cred.searchKey || undefined,
              allowPrivate: searxng.allowPrivate,
              // Tests inject a fake network; otherwise the connector with the address check.
              fetch:
                fetchFn ??
                ((input, init) =>
                  searxng.fetch(input instanceof Request ? input.url : String(input), init)),
            })
          : cred.searchKey
            ? cred.searchProviderName === "brave"
              ? new BraveProvider({ apiKey: cred.searchKey, ...fetchOpt })
              : new TavilyProvider({ apiKey: cred.searchKey, ...fetchOpt })
            : undefined,
    };
  } catch (e) {
    return {
      ok: false,
      status: e instanceof ProviderError && e.kind === "bad_request" ? 400 : 401,
      kind: e instanceof ProviderError && e.kind === "bad_request" ? "bad_request" : "invalid_key",
      message: e instanceof ProviderError ? e.message : "Could not set up the providers.",
    };
  }
}
