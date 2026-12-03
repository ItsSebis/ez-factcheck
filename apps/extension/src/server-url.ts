export type ServerUrl =
  | {
      ok: true;
      origin: string;
      /** Match pattern to request as a host permission. */ pattern: string;
    }
  | { ok: false; reason: "empty" | "invalid" | "scheme" | "credentials" | "path" };

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The backend address the user types. https only, except for a server on this computer. Credentials
 * and paths are refused (the API lives at the root). The permission pattern names the host only: match
 * patterns ignore the port.
 */
export function normalizeServerUrl(input: string): ServerUrl {
  const raw = input.trim();
  if (!raw) return { ok: false, reason: "empty" };
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && LOCAL.has(u.hostname)))
    return { ok: false, reason: "scheme" };
  if (u.username || u.password) return { ok: false, reason: "credentials" };
  if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash)
    return { ok: false, reason: "path" };
  return { ok: true, origin: u.origin, pattern: `${u.protocol}//${u.hostname}/*` };
}
