import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createNodeSafeFetch } from "./safe-fetch-node.js";

const env = parseEnv(process.env);
const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const app = createApp(env, { policy, safeFetch: createNodeSafeFetch() });

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`EZ-Factcheck API listening on http://localhost:${info.port}`);
});
