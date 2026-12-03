import {
  ProviderError,
  type GenerateArgs,
  type LLMProvider,
  type SearchProvider,
} from "./types.js";

export type RetryOptions = {
  /** Retries after the first attempt for rate limits, server errors and network errors. Default 2. */
  maxRetries?: number;
  /** A timeout is the slow case (the call already used its whole time budget), so it gets fewer retries. Default 1. */
  maxTimeoutRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** A provider asking for a longer wait than this is not worth waiting for: fail instead. Default 15 s. */
  maxRetryAfterMs?: number;
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Stop retrying (and waiting) when the caller gave up. */
  signal?: AbortSignal | undefined;
  onRetry?: (info: { attempt: number; kind: string; delayMs: number }) => void;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Run `fn`, retrying transient provider failures with exponential backoff and full jitter. The
 * wait follows `Retry-After` when the provider sent one. Errors that retrying cannot fix (bad key,
 * no credit, bad request, unreadable model output) are thrown at once.
 */
export async function withRetries<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const maxRetries = opts.maxRetries ?? 2;
  const maxTimeoutRetries = opts.maxTimeoutRetries ?? 1;
  const base = opts.baseDelayMs ?? 500;
  const maxDelay = opts.maxDelayMs ?? 8000;
  const maxRetryAfter = opts.maxRetryAfterMs ?? 15_000;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;

  let timeouts = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ProviderError) || !e.retryable || opts.signal?.aborted) throw e;
      if (e.kind === "timeout") timeouts += 1;
      if (attempt >= maxRetries || timeouts > maxTimeoutRetries) throw e;

      let delay: number;
      if (e.retryAfterSeconds !== undefined) {
        delay = e.retryAfterSeconds * 1000;
        if (delay > maxRetryAfter) throw e;
      } else {
        delay = Math.floor(random() * Math.min(maxDelay, base * 2 ** attempt));
      }
      opts.onRetry?.({ attempt: attempt + 1, kind: e.kind, delayMs: delay });
      await sleep(delay);
      if (opts.signal?.aborted) throw e;
    }
  }
}

/** An LLM provider that retries transient failures. Usage is recorded by the caller only for answers that arrived. */
export function retryingLLM(inner: LLMProvider, opts: RetryOptions = {}): LLMProvider {
  return {
    id: inner.id,
    supportsVision: inner.supportsVision,
    generateStructured: <T>(args: GenerateArgs<T>) =>
      withRetries(() => inner.generateStructured(args), opts),
  };
}

export function retryingSearch(inner: SearchProvider, opts: RetryOptions = {}): SearchProvider {
  return {
    id: inner.id,
    search: (query, o) => withRetries(() => inner.search(query, o), opts),
  };
}
