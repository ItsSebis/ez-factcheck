import { resultSchema, type Result } from "./schema.js";

/** What a share link stores (PLAN.md M5): the result and its expiry. Never keys, never the request. */
export type ShareRecord = {
  result: Result;
  createdAt: string;
  expiresAt: string;
  /** SHA-256 of the delete token. The token itself is only ever shown to the creator once. */
  deleteTokenHash: string;
};

export const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 128 random bits: not guessable, so the link itself is the access control. */
export function newShareId(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(16)));
}

export function newDeleteToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(24)));
}

export async function hashToken(token: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison of two equal-length hex strings. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Parse a stored or uploaded result. Same schema as a fresh check, so links stay safe (http(s) only). */
export function parseSharedResult(value: unknown): Result | undefined {
  const r = resultSchema.safeParse(value);
  return r.success ? r.data : undefined;
}
