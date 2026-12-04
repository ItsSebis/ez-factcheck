import type { CheckEvent } from "@ez-factcheck/core";
import { effectiveModels, type Settings } from "./settings";

/** BYOK request headers (server side: apps/api/src/byok.ts). Only sent to our own backend. */
export function credentialHeaders(s: Settings): Record<string, string> {
  const m = effectiveModels(s);
  return {
    "x-llm-provider": s.provider,
    "x-search-provider": s.searchProvider,
    ...(s.searchProvider === "searxng" && s.searchUrl.trim()
      ? { "x-search-url": s.searchUrl.trim() }
      : {}),
    "x-llm-key": s.llmKey.trim(),
    ...(s.searchKey.trim() ? { "x-search-key": s.searchKey.trim() } : {}),
    "x-llm-model-extract": m.extract,
    "x-llm-model-verify": m.verify,
    "x-llm-model-judge": m.judge,
  };
}

/** Incremental Server-Sent Events parser: feed chunks, get complete `event`/`data` pairs. */
export function createSseParser(onMessage: (event: string, data: string) => void) {
  let buffer = "";
  return (chunk: string): void => {
    buffer += chunk.replace(/\r\n?/g, "\n");
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
      if (data.length > 0) onMessage(event, data.join("\n"));
    }
  };
}

export type ApiFailure = { kind: string; message: string };

export async function failureFrom(res: Response): Promise<ApiFailure> {
  const body = (await res.json().catch(() => undefined)) as
    { error?: { kind?: string; message?: string } } | undefined;
  return {
    kind: body?.error?.kind ?? "network",
    message: body?.error?.message ?? `HTTP ${res.status}`,
  };
}

/** Run a check; resolves when the stream ends. Failures arrive as an `error` event. */
export type CheckInput =
  { text: string } | { url: string } | { image: { dataBase64: string; mimeType: string } };

export async function streamCheck(
  input: CheckInput,
  settings: Settings,
  onEvent: (e: CheckEvent) => void,
  signal?: AbortSignal,
  /** Address of the backend, no trailing slash. Empty: the page's own origin (the web app). The extension passes its configured server. */
  baseUrl = "",
): Promise<void> {
  const fail = (f: ApiFailure) =>
    onEvent({ type: "error", error: { kind: f.kind as "internal", message: f.message } });
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/check`, {
      method: "POST",
      headers: { "content-type": "application/json", ...credentialHeaders(settings) },
      body: JSON.stringify(input),
      ...(signal ? { signal } : {}),
    });
  } catch {
    if (signal?.aborted) return;
    return fail({ kind: "network", message: "Could not reach the server." });
  }
  if (!res.ok || !res.body) return fail(await failureFrom(res));

  const parse = createSseParser((_event, data) => {
    try {
      onEvent(JSON.parse(data) as CheckEvent);
    } catch {
      // A malformed event is skipped; the stream continues.
    }
  });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parse(value);
    }
  } catch {
    if (!signal?.aborted) fail({ kind: "network", message: "The connection was interrupted." });
  }
}

/** What the server offers beyond the basics (GET /api/config). Unknown or unreadable: everything is assumed available, a failed check then explains itself. */
export type ServerOffers = {
  urlInput: boolean;
  searxng: { enabled: boolean; allowPrivate: boolean };
};

export async function fetchServerOffers(baseUrl = ""): Promise<ServerOffers> {
  const unknown: ServerOffers = { urlInput: true, searxng: { enabled: true, allowPrivate: false } };
  try {
    const res = await fetch(`${baseUrl}/api/config`);
    const b = (await res.json()) as {
      urlInput?: boolean;
      searxng?: { enabled?: boolean; allowPrivate?: boolean };
    };
    return {
      urlInput: b.urlInput !== false,
      // An older server has no such field and no SearXNG.
      searxng: {
        enabled: b.searxng?.enabled === true,
        allowPrivate: b.searxng?.allowPrivate === true,
      },
    };
  } catch {
    return unknown;
  }
}

export type TestKeyResponse = {
  ok: boolean;
  llm: Record<string, { ok: true } | { ok: false; kind: string; message: string }>;
  search?: { ok: true } | { ok: false; kind: string; message: string };
  warnings: ("no_search_key" | "no_vision")[];
};

export async function testKey(
  settings: Settings,
  baseUrl = "",
): Promise<{ ok: true; value: TestKeyResponse } | { ok: false; failure: ApiFailure }> {
  try {
    const res = await fetch(`${baseUrl}/api/test-key`, {
      method: "POST",
      headers: credentialHeaders(settings),
    });
    if (!res.ok) return { ok: false, failure: await failureFrom(res) };
    return { ok: true, value: (await res.json()) as TestKeyResponse };
  } catch {
    return { ok: false, failure: { kind: "network", message: "Could not reach the server." } };
  }
}
