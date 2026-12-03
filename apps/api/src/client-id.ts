import type { Context } from "hono";
import { parseIPv6 } from "@ez-factcheck/core";

/** IPv6 clients rotate through a whole /64 at no cost, so the limit key is the /64 prefix. */
export function normalizeClientKey(raw: string): string {
  const ip = raw.trim().replace(/^\[|\]$/g, "");
  if (ip.includes(":") && !/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) {
    const g = parseIPv6(ip);
    if (g)
      return `v6:${g
        .slice(0, 4)
        .map((x) => x.toString(16))
        .join(":")}`;
  }
  return ip.replace(/^::ffff:/i, "") || "unknown";
}

/**
 * Who is calling, for rate limits only. `socketAddress` comes from the server runtime. Forwarded
 * headers are believed only for the number of reverse proxies the operator says are in front:
 * the entry that many hops from the right is the one the outermost trusted proxy saw.
 */
export function clientKey(
  c: Context,
  opts: { trustedProxyHops: number; socketAddress?: (c: Context) => string | undefined },
): string {
  const socket = opts.socketAddress?.(c);
  if (opts.trustedProxyHops > 0) {
    const chain = (c.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const hit = chain[chain.length - opts.trustedProxyHops];
    if (hit) return normalizeClientKey(hit);
  }
  return normalizeClientKey(socket ?? "unknown");
}
