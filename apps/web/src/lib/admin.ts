import { credentialHeaders } from "./api";
import type { Settings } from "./settings";

export type Assessment = {
  neutrality: string;
  trackRecord: string;
  transparency: string;
  nature: string;
  evidence: { about: string; quote: string; url: string }[];
  proposedTier: string;
  proposedRegion: string;
  summary: string;
  droppedQuotes: number;
  pagesRead: number;
};

export type Suggestion = {
  host: string;
  exampleUrl: string;
  exampleTitle: string;
  hits: number;
  firstSeen: string;
  lastSeen: string;
  status: "pending" | "rejected" | "blocked" | "accepted";
  assessment?: Assessment;
  assessedAt?: string;
};

export type AdminFailure =
  "disabled" | "unauthorized" | "off" | "limited" | "invalid" | "network" | "failed";
export type AdminResult<T> =
  { ok: true; value: T } | { ok: false; failure: AdminFailure; message: string };

const TOKEN_KEY = "ezfc.admin";
/** The admin token lives in this tab only. */
export const adminToken = {
  get: () => window.sessionStorage.getItem(TOKEN_KEY) ?? "",
  set: (t: string) => window.sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => window.sessionStorage.removeItem(TOKEN_KEY),
};

async function call<T>(
  path: string,
  token: string,
  init: { method?: string; body?: unknown; settings?: Settings } = {},
): Promise<AdminResult<T>> {
  try {
    const res = await fetch(`/api/admin/${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.settings ? credentialHeaders(init.settings) : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    } & Record<string, unknown>;
    if (res.ok) return { ok: true, value: body as T };
    const failure: AdminFailure =
      res.status === 404
        ? "disabled"
        : res.status === 401
          ? "unauthorized"
          : res.status === 409
            ? "off"
            : res.status === 429
              ? "limited"
              : res.status === 400 || res.status === 422
                ? "invalid"
                : "failed";
    return { ok: false, failure, message: body.error?.message ?? `HTTP ${res.status}` };
  } catch {
    return { ok: false, failure: "network", message: "Could not reach the server." };
  }
}

export const listSuggestions = (token: string) =>
  call<{ suggestions: Suggestion[]; policyVersion: string }>("suggestions", token);
export const assess = (token: string, host: string, settings: Settings) =>
  call<{ suggestion: Suggestion; cached: boolean }>(`suggestions/${host}/assess`, token, {
    method: "POST",
    settings,
  });
export const decide = (
  token: string,
  host: string,
  action: "accept" | "block",
  body: Record<string, unknown>,
) =>
  call<{ yaml: string; section: "sources" | "blocklist" }>(`suggestions/${host}/${action}`, token, {
    method: "POST",
    body,
  });
export const reject = (token: string, host: string) =>
  call<{ ok: true }>(`suggestions/${host}/reject`, token, { method: "POST" });
