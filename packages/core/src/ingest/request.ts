import { withBudget } from "../providers/budget.js";
import { ProviderError } from "../providers/types.js";
import type { CheckConfig, CheckDeps, CheckEvent } from "../pipeline/run-check.js";
import { DEFAULT_CHECK_CONFIG, runCheck } from "../pipeline/run-check.js";
import { ingestImage, validateImage } from "./image.js";
import type { SafeFetchOptions } from "./safe-fetch.js";
import { ingestUrl } from "./url.js";

/** What a user can ask to have checked. */
export type CheckRequest =
  | { kind: "text"; text: string }
  | { kind: "url"; url: string }
  | { kind: "image"; dataBase64: string; mimeType?: string };

export type RequestDeps = CheckDeps & {
  /** The SSRF-safe network connector for URL input (see apps/api/src/safe-fetch-node.ts). */
  fetch?: SafeFetchOptions["fetch"];
};

const ingestFailed = (problem: string, message: string): CheckEvent => ({
  type: "error",
  error: { kind: "ingest_failed", problem, message },
});

/**
 * Turn a text, URL or screenshot into text, then run the normal check. Reading a page or image
 * is a stage of its own, and a page or image that cannot be read ends the run with a typed
 * `ingest_failed` error the UI can explain ("paste the text instead").
 */
export async function* runCheckRequest(
  req: CheckRequest,
  deps: RequestDeps,
  config: Partial<CheckConfig> = {},
): AsyncGenerator<CheckEvent> {
  if (req.kind === "text") {
    yield* runCheck({ text: req.text }, deps, config);
    return;
  }
  const maxChars = config.maxInputChars ?? DEFAULT_CHECK_CONFIG.maxInputChars;

  if (req.kind === "url") {
    if (!deps.fetch) {
      yield ingestFailed("network", "This server cannot fetch web pages.");
      return;
    }
    yield { type: "stage", stage: "fetching" };
    const got = await ingestUrl({ url: req.url, fetch: deps.fetch, maxChars });
    if (!got.ok) {
      yield ingestFailed(got.problem, `The page could not be read (${got.problem}).`);
      return;
    }
    yield* runCheck({ text: got.text, source: got.source }, deps, config);
    return;
  }

  // Screenshot
  const checked = validateImage({
    dataBase64: req.dataBase64,
    ...(req.mimeType ? { mimeType: req.mimeType } : {}),
  });
  if (!checked.ok) {
    yield ingestFailed(checked.problem, `The image cannot be used (${checked.problem}).`);
    return;
  }
  yield { type: "stage", stage: "transcribing" };
  try {
    const got = await ingestImage({
      llm: withBudget(deps.llm, deps.budget),
      model: deps.models.extract,
      image: checked.image,
      maxChars,
    });
    if (!got.ok) {
      yield ingestFailed(got.problem, `The image cannot be used (${got.problem}).`);
      return;
    }
    yield* runCheck({ text: got.text, source: got.source }, deps, config);
  } catch (e) {
    if (e instanceof ProviderError)
      yield { type: "error", error: { kind: e.kind, message: e.message } };
    else
      yield {
        type: "error",
        error: { kind: "internal", message: "Unexpected error while reading the image." },
      };
  }
}
