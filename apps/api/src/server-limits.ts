/** Slow-client and connection-flood defences for the Node server (the abuse script uses the same function with short values). */
export type ServerLimits = {
  /** The whole request (headers and body) must arrive within this time. */
  requestTimeoutMs: number;
  /** Headers must arrive within this time (slowloris). */
  headersTimeoutMs: number;
  keepAliveTimeoutMs: number;
  maxHeadersCount: number;
  /** Open connections in total; further ones are dropped. */
  maxConnections: number;
};

export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  requestTimeoutMs: 60_000,
  headersTimeoutMs: 15_000,
  keepAliveTimeoutMs: 5_000,
  maxHeadersCount: 50,
  maxConnections: 1000,
};

/**
 * Node enforces the header and request timeouts on a periodic sweep (`connectionsCheckingInterval`,
 * default 30 s), so with the defaults a slowloris client lives up to 30 s past the limit. These
 * options must be given when the server is created; the abuse script found the problem.
 */
export function serverOptions(limits: ServerLimits = DEFAULT_SERVER_LIMITS) {
  return {
    requestTimeout: limits.requestTimeoutMs,
    headersTimeout: limits.headersTimeoutMs,
    keepAliveTimeout: limits.keepAliveTimeoutMs,
    connectionsCheckingInterval: Math.max(
      250,
      Math.min(5000, Math.floor(limits.headersTimeoutMs / 4)),
    ),
    maxHeaderSize: 16 * 1024,
  };
}

type NodeHttpServer = { maxHeadersCount: number; maxConnections: number };

/** The two limits that can be set after creation. The check itself streams for up to CHECK_TIMEOUT_S: the request timeout covers receiving the request, not the response. */
export function applyServerLimits(
  server: unknown,
  limits: ServerLimits = DEFAULT_SERVER_LIMITS,
): void {
  const s = server as NodeHttpServer;
  s.maxHeadersCount = limits.maxHeadersCount;
  s.maxConnections = limits.maxConnections;
}
