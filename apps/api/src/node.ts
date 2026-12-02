import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

const env = parseEnv(process.env);
const app = createApp(env);

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`EZ-Factcheck API listening on http://localhost:${info.port}`);
});
