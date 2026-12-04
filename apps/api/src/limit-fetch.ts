import { RequestLimitError } from "@ez-factcheck/core";

/**
 * Caps simultaneous outgoing requests. A Cloudflare Worker may only hold a handful of open
 * connections at once (6 per invocation); more are queued by the runtime and, when one is held
 * open waiting for a slot that never frees, can fail with a network error. A check runs several
 * claims in parallel, each searching and calling a model, so it must stay under that.
 * The slot is held until the body has been read (the provider code always reads it whole), which
 * is what actually frees the connection.
 */
export function limitFetch(
  inner: typeof fetch,
  max = 5,
  /**
   * Allowance of outgoing requests for the current incoming request (Workers count them per
   * invocation, 50 on the Free plan). Returns undefined outside a request. Over it, the call fails
   * with a RequestLimitError instead of letting the runtime fail it at random.
   */
  allowance?: () => { used: number; limit: number } | undefined,
): typeof fetch {
  let active = 0;
  const waiting: (() => void)[] = [];
  const acquire = (): Promise<void> =>
    active < max
      ? (active++, Promise.resolve())
      : new Promise<void>((resolve) => waiting.push(resolve));
  const release = () => {
    const next = waiting.shift();
    if (next)
      next(); // hand the slot over: `active` stays the same
    else active--;
  };
  return (async (input, init) => {
    const a = allowance?.();
    if (a) {
      if (a.used >= a.limit)
        throw new RequestLimitError(`Outgoing request limit of ${a.limit} per check reached`);
      a.used += 1;
    }
    await acquire();
    try {
      const res = await inner(input, init);
      const body = await res.arrayBuffer();
      return new Response(body, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    } finally {
      release();
    }
  }) as typeof fetch;
}
