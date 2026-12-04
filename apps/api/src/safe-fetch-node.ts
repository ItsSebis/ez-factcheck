import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { isBlockedIp, type SafeFetchLike } from "@ez-factcheck/core";
import { Agent, fetch as undiciFetch } from "undici";

type LookupFn = (
  hostname: string,
  options: { all?: boolean; family?: number; hints?: number },
  cb: (
    err: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
) => void;

/**
 * DNS lookup that refuses private addresses. undici calls it for the connection it is about to
 * open, so the address that is checked is the address that is used: a name that resolves to a
 * public address when validated and to 127.0.0.1 when connected (DNS rebinding) cannot get through.
 */
export function guardedLookup(inner: LookupFn = dnsLookup as LookupFn): LookupFn {
  return (hostname, options, cb) => {
    inner(hostname, options, (err, address, family) => {
      if (err) return cb(err, address, family);
      const list = Array.isArray(address) ? address : [{ address, family: family ?? 4 }];
      const bad = list.find((a) => isBlockedIp(a.address));
      if (bad || list.length === 0)
        return cb(
          Object.assign(new Error(`EZ_BLOCKED_ADDRESS ${bad?.address ?? "none"}`), {
            code: "EZ_BLOCKED_ADDRESS",
          }),
          "",
        );
      cb(null, address, family);
    });
  };
}

/**
 * The network connector for URL input on Node: connect-time address check plus a hard connect
 * timeout. Requests to IP literals skip DNS, so those are covered by `validateUrl` before the
 * request and re-checked here for defence in depth.
 */
export function createNodeSafeFetch(
  opts: {
    lookup?: LookupFn | undefined;
    connectTimeoutMs?: number;
    /** No address check at all: only for the operator's own SearXNG setting SEARXNG_ALLOW_PRIVATE. */
    allowPrivate?: boolean;
  } = {},
): SafeFetchLike {
  const agent = new Agent({
    connect: {
      ...(opts.allowPrivate ? {} : { lookup: guardedLookup(opts.lookup) as never }),
      timeout: opts.connectTimeoutMs ?? 5000,
    },
    // No connection reuse across users: every fetch is a fresh, checked connection.
    pipelining: 0,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
  });
  return async (url, init) => {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    if (!opts.allowPrivate && isIP(host) && isBlockedIp(host))
      throw new TypeError("fetch failed", { cause: new Error("EZ_BLOCKED_ADDRESS " + host) });
    return (await undiciFetch(url, {
      ...(init as object),
      dispatcher: agent,
    })) as unknown as Response;
  };
}
