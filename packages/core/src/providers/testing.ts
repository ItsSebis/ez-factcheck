import type { FetchLike } from "./http.js";

export type RecordedRequest = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
};

/** A scripted fetch for tests: returns the given responses in order and records requests. No network. */
export function scriptedFetch(responses: readonly (Response | Error)[]): {
  fetch: FetchLike;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  let i = 0;
  const fetchFn: FetchLike = async (input, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    requests.push({
      url: String(input),
      headers,
      body: JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
        string,
        unknown
      >,
    });
    const next = responses[i++];
    if (!next) throw new Error("scriptedFetch: no more responses");
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch: fetchFn, requests };
}

export const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** An OpenAI-style chat completion body. */
export const completion = (
  content: string | null,
  extra: {
    finish?: string;
    usage?: Record<string, unknown> | null;
    top?: Record<string, unknown>;
  } = {},
) => ({
  id: "gen-1",
  object: "chat.completion",
  choices: [
    { index: 0, message: { role: "assistant", content }, finish_reason: extra.finish ?? "stop" },
  ],
  ...(extra.usage === null
    ? {}
    : { usage: extra.usage ?? { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } }),
  ...extra.top,
});
