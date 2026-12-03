/**
 * SSRF guards (PLAN.md section 2): which URLs and addresses the server may fetch for a user.
 * Pure functions, no network. The connect-time check that closes DNS rebinding lives in the
 * runtime adapter (apps/api/src/safe-fetch-node.ts), which calls `isBlockedIp` on every address
 * a name resolves to.
 */

export type UrlRejection =
  "invalid_url" | "scheme" | "credentials" | "port" | "blocked_host" | "blocked_address";

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: UrlRejection };

export const MAX_URL_LENGTH = 2048;

/** Name suffixes that never resolve to the public internet. */
const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".corp",
  ".private",
  ".home.arpa",
  ".in-addr.arpa",
  ".ip6.arpa",
];

/** Parse an IPv4 dotted quad. Returns the four octets or undefined. */
export function parseIPv4(s: string): [number, number, number, number] | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return undefined;
  const o = m.slice(1, 5).map(Number);
  if (o.some((n) => n > 255)) return undefined;
  return o as [number, number, number, number];
}

/** Parse an IPv6 address (no brackets, no zone) into eight 16-bit groups. */
export function parseIPv6(input: string): number[] | undefined {
  let s = input.toLowerCase();
  if (s.includes("%") || !s.includes(":")) return undefined;
  // Embedded IPv4 tail (::ffff:1.2.3.4) becomes two groups.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail);
    if (!v4) return undefined;
    s = `${s.slice(0, lastColon + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return undefined;
  const parse = (part: string): number[] | undefined => {
    if (part === "") return [];
    const groups = part.split(":");
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return undefined;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parse(halves[0] ?? "");
  if (!head) return undefined;
  if (halves.length === 1) return head.length === 8 ? head : undefined;
  const rest = parse(halves[1] ?? "");
  if (!rest) return undefined;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return undefined;
  return [...head, ...Array<number>(missing).fill(0), ...rest];
}

function blockedIPv4([a, b, c]: [number, number, number, number]): boolean {
  return (
    a === 0 || // "this" network
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    a === 127 ||
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol, TEST-NET-1
    (a === 192 && b === 88 && c === 99) || // 6to4 relay
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

function blockedIPv6(g: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const embedded = (hi: number, lo: number): [number, number, number, number] => [
    hi >> 8,
    hi & 255,
    lo >> 8,
    lo & 255,
  ];
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d): judge the embedded address.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0))
    return g5 === 0 && g6 === 0 && g7 <= 1 ? true : blockedIPv4(embedded(g6, g7));
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return blockedIPv4(embedded(g6, g7));
  // 6to4 2002::/16 embeds the IPv4 address in groups 1 and 2.
  if (g0 === 0x2002) return blockedIPv4(embedded(g1, g2));
  // Only global unicast 2000::/3 is allowed, minus special-purpose blocks inside it.
  if ((g0 & 0xe000) !== 0x2000) return true;
  if (g0 === 0x2001 && g1 < 0x200) return true; // 2001::/23 incl. Teredo and benchmarking
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation
  if (g0 === 0x3fff && g1 < 0x1000) return true; // documentation
  return false;
}

/** True when `ip` (IPv4 dotted quad or IPv6, no brackets) must not be fetched. Unparseable input is blocked. */
export function isBlockedIp(ip: string): boolean {
  const v4 = parseIPv4(ip);
  if (v4) return blockedIPv4(v4);
  const v6 = parseIPv6(ip.replace(/^\[|\]$/g, ""));
  if (v6) return blockedIPv6(v6);
  return true;
}

/**
 * Validate a user-supplied or redirect-target URL before any request. The WHATWG URL parser has
 * already normalised exotic IPv4 spellings (decimal, hex, octal) to dotted quads by the time we
 * look at the hostname.
 */
export function validateUrl(
  raw: string,
  opts: { allowedPorts?: readonly number[] } = {},
): UrlCheck {
  if (raw.length > MAX_URL_LENGTH) return { ok: false, reason: "invalid_url" };
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "scheme" };
  if (url.username || url.password) return { ok: false, reason: "credentials" };

  const allowed = opts.allowedPorts ?? [80, 443];
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!allowed.includes(port)) return { ok: false, reason: "port" };

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, reason: "invalid_url" };

  if (host.startsWith("[")) {
    return isBlockedIp(host) ? { ok: false, reason: "blocked_address" } : { ok: true, url };
  }
  if (parseIPv4(host)) {
    return isBlockedIp(host) ? { ok: false, reason: "blocked_address" } : { ok: true, url };
  }
  // A name made only of digits and dots that did not parse as IPv4 is a malformed address.
  if (/^[\d.]+$/.test(host)) return { ok: false, reason: "invalid_url" };
  if (host === "localhost" || !host.includes(".")) return { ok: false, reason: "blocked_host" };
  if (BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return { ok: false, reason: "blocked_host" };
  return { ok: true, url };
}
