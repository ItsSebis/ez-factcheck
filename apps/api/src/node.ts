import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";
import { resolveFile } from "./resolve-file.js";
import { createSqliteStore } from "./sqlite-store.js";
import { createNodeSafeFetch } from "./safe-fetch-node.js";
import { staticRoute } from "./static.js";
import { applyServerLimits, serverOptions } from "./server-limits.js";

// LEGAL_FILE: a JSON file with the operator details (mount it in Docker). LEGAL_JSON wins if both are set.
const legalFile = process.env["LEGAL_FILE"];
const env = parseEnv({
  ...process.env,
  ...(!process.env["LEGAL_JSON"] && legalFile
    ? { LEGAL_JSON: readFileSync(resolveFile(legalFile), "utf8") }
    : {}),
});
const policy = parseSourcePolicy(
  readFileSync(
    env.SOURCES_FILE
      ? resolveFile(env.SOURCES_FILE)
      : new URL("../../../config/sources.yaml", import.meta.url),
    "utf8",
  ),
);
const app = createApp(env, {
  policy,
  safeFetch: createNodeSafeFetch(),
  // Users' SearXNG instances: public addresses only, unless the operator opted in to private ones.
  searxngFetch: createNodeSafeFetch({ allowPrivate: env.SEARXNG_ALLOW_PRIVATE }),
  logger: createLogger(),
  ...(env.SUGGEST_DB_PATH ? { suggestStore: createSqliteStore(env.SUGGEST_DB_PATH, 10) } : {}),
  ...(env.SHARE_DB_PATH
    ? { store: createSqliteStore(env.SHARE_DB_PATH, env.SHARE_MAX_ENTRIES) }
    : {}),
  socketAddress: (c) => getConnInfo(c).remote.address,
});

// With WEB_DIST_DIR the same process serves the built web app (Docker); the API routes come first.
const root = new Hono();
root.route("/", app);
if (env.WEB_DIST_DIR) root.route("/", staticRoute(resolveFile(env.WEB_DIST_DIR)));

const server = serve(
  {
    fetch: root.fetch,
    port: env.PORT,
    ...(env.HOST ? { hostname: env.HOST } : {}),
    serverOptions: serverOptions(),
  },
  (info) => {
    console.log(
      `EZ-Factcheck listening on port ${info.port}${env.WEB_DIST_DIR ? " (API and web app)" : " (API only)"}`,
    );
  },
);

applyServerLimits(server);

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
