import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";
import { createNodeSafeFetch } from "./safe-fetch-node.js";

const env = parseEnv(process.env);
const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const app = createApp(env, {
  policy,
  safeFetch: createNodeSafeFetch(),
  logger: createLogger(),
  socketAddress: (c) => getConnInfo(c).remote.address,
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`EZ-Factcheck API listening on http://localhost:${info.port}`);
});

// Slow-client defences: a request must arrive within a minute, headers within 15 s, and idle
// keep-alive connections are closed quickly. The check itself streams for up to CHECK_TIMEOUT_S
// (the request timeout covers receiving the request, not the response).
// The server object is an http.Server (or http2 server with a different API; plain http here).
const http = server as unknown as {
  requestTimeout: number;
  headersTimeout: number;
  keepAliveTimeout: number;
  maxHeadersCount: number;
};
http.requestTimeout = 60_000;
http.headersTimeout = 15_000;
http.keepAliveTimeout = 5_000;
http.maxHeadersCount = 50;

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
