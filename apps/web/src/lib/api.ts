import { resultSchema, type CheckEvent, type Result } from "@ez-factcheck/core";
import { effectiveModels, type Settings } from "./settings";

/** BYOK request headers (server side: apps/api/src/byok.ts). Only sent to our own backend. */
export function credentialHeaders(s: Settings): Record<string, string> {
  const m = effectiveModels(s);
  return {
    "x-llm-provider": s.provider,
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

async function failureFrom(res: Response): Promise<ApiFailure> {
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
): Promise<void> {
  const fail = (f: ApiFailure) =>
    onEvent({ type: "error", error: { kind: f.kind as "internal", message: f.message } });
  let res: Response;
  try {
    res = await fetch("/api/check", {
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

export type TestKeyResponse = {
  ok: boolean;
  llm: Record<string, { ok: true } | { ok: false; kind: string; message: string }>;
  search?: { ok: true } | { ok: false; kind: string; message: string };
  warnings: ("no_search_key" | "no_vision")[];
};

export async function testKey(
  settings: Settings,
): Promise<{ ok: true; value: TestKeyResponse } | { ok: false; failure: ApiFailure }> {
  try {
    const res = await fetch("/api/test-key", {
      method: "POST",
      headers: credentialHeaders(settings),
    });
    if (!res.ok) return { ok: false, failure: await failureFrom(res) };
    return { ok: true, value: (await res.json()) as TestKeyResponse };
  } catch {
    return { ok: false, failure: { kind: "network", message: "Could not reach the server." } };
  }
}

export type ShareConfig = { enabled: boolean; maxTtlDays: number; defaultTtlDays: number };

export async function fetchShareConfig(): Promise<ShareConfig> {
  try {
    const res = await fetch("/api/config");
    const body = (await res.json()) as { share?: ShareConfig };
    return body.share ?? { enabled: false, maxTtlDays: 0, defaultTtlDays: 0 };
  } catch {
    return { enabled: false, maxTtlDays: 0, defaultTtlDays: 0 };
  }
}

export type Shared = { id: string; expiresAt: string; deleteToken: string };

export async function createShare(
  result: Result,
  ttlDays: number,
): Promise<{ ok: true; value: Shared } | { ok: false; failure: ApiFailure }> {
  try {
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ result, ttlDays }),
    });
    if (!res.ok) return { ok: false, failure: await failureFrom(res) };
    return { ok: true, value: (await res.json()) as Shared };
  } catch {
    return { ok: false, failure: { kind: "network", message: "Could not reach the server." } };
  }
}

export async function deleteShare(id: string, deleteToken: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/share/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-delete-token": deleteToken },
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Load a shared result. The server validated it on the way in and validates it again on the way out; so does the client. */
export async function loadShare(
  id: string,
): Promise<{ ok: true; result: Result; expiresAt: string } | { ok: false; failure: ApiFailure }> {
  try {
    const res = await fetch(`/api/share/${encodeURIComponent(id)}`);
    if (!res.ok) return { ok: false, failure: await failureFrom(res) };
    const body = (await res.json()) as { result: unknown; expiresAt: string };
    const parsed = resultSchema.safeParse(body.result);
    if (!parsed.success)
      return { ok: false, failure: { kind: "not_found", message: "Invalid result." } };
    return { ok: true, result: parsed.data, expiresAt: body.expiresAt };
  } catch {
    return { ok: false, failure: { kind: "network", message: "Could not reach the server." } };
  }
}

export type Legal = {
  operatorName: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone?: string;
  responsiblePerson?: string;
  vatId?: string;
  hosting: string;
  privacyEmail?: string;
};

/** Operator details for the Impressum and privacy page, or undefined if the operator has not entered them. */
export async function fetchLegal(): Promise<Legal | undefined> {
  try {
    const res = await fetch("/api/legal");
    const body = (await res.json()) as { configured?: boolean } & Partial<Legal>;
    return body.configured ? (body as Legal) : undefined;
  } catch {
    return undefined;
  }
}
