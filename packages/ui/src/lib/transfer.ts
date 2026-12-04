import {
  PROVIDER_NAMES,
  SEARCH_PROVIDER_NAMES,
  DEFAULT_SETTINGS,
  type ProviderName,
  type Settings,
} from "./settings";

/**
 * Moving settings (provider, both keys, model overrides) to another device without any server:
 * the user exports a code that is encrypted with a passphrase of their choice, copies or saves it,
 * and imports it on the other device. Nothing here touches the network.
 *
 * Format: `ezfc1.` + base64url(JSON {v, kdf, iter, salt, nonce, ct}).
 * PBKDF2-HMAC-SHA256 (the one password KDF every browser has in WebCrypto) -> AES-256-GCM.
 * The version, KDF name and iteration count are bound in as additional authenticated data, so they
 * cannot be changed (for example lowered) without the decryption failing.
 */
export const TRANSFER_PREFIX = "ezfc1.";
export const PBKDF2_ITERATIONS = 600_000;
/** Accepted range on import: a code with a huge count must not be able to freeze the page. */
const MIN_ITER = 100_000;
const MAX_ITER = 2_000_000;
export const PASSPHRASE_MIN_LENGTH = 12;
/** Longest code accepted: real ones are about 700 characters. */
export const MAX_CODE_LENGTH = 8_192;
const MAX_FIELD = 512;

export type TransferPayload = Pick<
  Settings,
  "provider" | "searchProvider" | "searchUrl" | "llmKey" | "searchKey" | "models"
>;

export type TransferProblem =
  | "passphrase_too_short"
  | "passphrase_too_simple"
  | "not_a_code"
  | "unsupported"
  | "wrong_passphrase_or_damaged";

export class TransferError extends Error {
  constructor(readonly problem: TransferProblem) {
    super(problem);
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TransferError("not_a_code");
  const padded =
    text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  } catch {
    throw new TransferError("not_a_code");
  }
}

/** A length and variety check only: it cannot tell a good passphrase from a bad one, the generator below can. */
export function checkPassphrase(p: string): TransferProblem | null {
  if (p.length < PASSPHRASE_MIN_LENGTH) return "passphrase_too_short";
  if (new Set(p).size < 6) return "passphrase_too_simple";
  return null;
}

/** 25 random characters from an alphabet without look-alikes (about 125 bits), in groups of five. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols: no bias when masking a random byte with 31
export function generatePassphrase(
  random: (n: Uint8Array) => Uint8Array = (a) => {
    crypto.getRandomValues(a as Uint8Array<ArrayBuffer>);
    return a;
  },
): string {
  const bytes = random(new Uint8Array(25));
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]);
  return Array.from({ length: 5 }, (_, i) => chars.slice(i * 5, i * 5 + 5).join("")).join("-");
}

const aad = (v: number, kdf: string, iter: number) => enc.encode(`ezfc|${v}|${kdf}|${iter}`);

async function deriveKey(passphrase: string, salt: Uint8Array, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function exportSettings(
  s: Settings,
  passphrase: string,
  iter: number = PBKDF2_ITERATIONS,
): Promise<string> {
  const problem = checkPassphrase(passphrase);
  if (problem) throw new TransferError(problem);
  const payload: TransferPayload = {
    provider: s.provider,
    llmKey: s.llmKey,
    searchProvider: s.searchProvider,
    searchUrl: s.searchUrl,
    searchKey: s.searchKey,
    models: s.models,
  };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iter);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: nonce as BufferSource,
        additionalData: aad(1, "pbkdf2-sha256", iter) as BufferSource,
      },
      key,
      enc.encode(JSON.stringify(payload)),
    ),
  );
  const body = {
    v: 1,
    kdf: "pbkdf2-sha256",
    iter,
    salt: toB64(salt),
    nonce: toB64(nonce),
    ct: toB64(ct),
  };
  return TRANSFER_PREFIX + toB64(enc.encode(JSON.stringify(body)));
}

const field = (v: unknown): string => (typeof v === "string" && v.length <= MAX_FIELD ? v : "");

/** Decrypted content is still untrusted: take only known fields, as strings of bounded length. */
export function parsePayload(raw: unknown): TransferPayload {
  if (!raw || typeof raw !== "object") throw new TransferError("wrong_passphrase_or_damaged");
  const o = raw as Record<string, unknown>;
  const provider = PROVIDER_NAMES.find((p: ProviderName) => p === o["provider"]);
  if (!provider) throw new TransferError("wrong_passphrase_or_damaged");
  const m = (o["models"] && typeof o["models"] === "object" ? o["models"] : {}) as Record<
    string,
    unknown
  >;
  // Codes made before Brave was an option have no search provider: they meant Tavily.
  const searchProvider =
    SEARCH_PROVIDER_NAMES.find((p) => p === o["searchProvider"]) ?? DEFAULT_SETTINGS.searchProvider;
  return {
    provider,
    searchProvider,
    searchUrl: field(o["searchUrl"]),
    llmKey: field(o["llmKey"]),
    searchKey: field(o["searchKey"]),
    models: {
      extract: field(m["extract"]),
      verify: field(m["verify"]),
      judge: field(m["judge"]),
    },
  };
}

export async function importSettings(code: string, passphrase: string): Promise<TransferPayload> {
  const text = code.replace(/\s+/g, "");
  if (text.length > MAX_CODE_LENGTH || !text.startsWith(TRANSFER_PREFIX))
    throw new TransferError("not_a_code");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(dec.decode(fromB64(text.slice(TRANSFER_PREFIX.length)))) as Record<
      string,
      unknown
    >;
  } catch (e) {
    throw e instanceof TransferError ? e : new TransferError("not_a_code");
  }
  if (!body || typeof body !== "object") throw new TransferError("not_a_code");
  if (body["v"] !== 1 || body["kdf"] !== "pbkdf2-sha256") throw new TransferError("unsupported");
  const iter = body["iter"];
  if (typeof iter !== "number" || !Number.isInteger(iter) || iter < MIN_ITER || iter > MAX_ITER)
    throw new TransferError("unsupported");
  if (
    typeof body["salt"] !== "string" ||
    typeof body["nonce"] !== "string" ||
    typeof body["ct"] !== "string"
  )
    throw new TransferError("not_a_code");
  const salt = fromB64(body["salt"]);
  const nonce = fromB64(body["nonce"]);
  const ct = fromB64(body["ct"]);
  if (salt.length !== 16 || nonce.length !== 12 || ct.length < 17 || ct.length > 4096)
    throw new TransferError("not_a_code");
  let plain: ArrayBuffer;
  try {
    const key = await deriveKey(passphrase, salt, iter);
    plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: nonce as BufferSource,
        additionalData: aad(1, "pbkdf2-sha256", iter) as BufferSource,
      },
      key,
      ct as BufferSource,
    );
  } catch {
    // A wrong passphrase and a damaged code look the same on purpose.
    throw new TransferError("wrong_passphrase_or_damaged");
  }
  try {
    return parsePayload(JSON.parse(dec.decode(plain)));
  } catch (e) {
    throw e instanceof TransferError ? e : new TransferError("wrong_passphrase_or_damaged");
  }
}

/** Apply an import to the current settings: everything but the "remember" choice comes from the code. */
export function applyPayload(current: Settings, p: TransferPayload): Settings {
  return { ...DEFAULT_SETTINGS, ...current, ...p };
}
