import { resultSchema, type Result } from "@ez-factcheck/core";
import { failureFrom, type ApiFailure } from "@ez-factcheck/ui";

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
