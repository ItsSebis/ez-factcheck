import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";
import { createNodeSafeFetch } from "./safe-fetch-node.js";
import { applyServerLimits, serverOptions } from "./server-limits.js";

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

const server = serve(
  { fetch: app.fetch, port: env.PORT, serverOptions: serverOptions() },
  (info) => {
    console.log(`EZ-Factcheck API listening on http://localhost:${info.port}`);
  },
);

applyServerLimits(server);

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
