/**
 * Abuse test (PLAN.md M4 acceptance). Starts the real app on a real socket with a fake provider
 * behind it and attacks it the way a hostile client would: oversized and malformed requests,
 * floods, slow connections, SSRF through the API, header tricks. It checks that the server answers
 * with the right error, stays alive and responsive, leaks no key or input, and logs no input.
 *
 *   pnpm abuse            run everything, exit 1 if any check fails
 *
 * Nothing leaves the machine: providers and page fetches are faked.
 */
import { readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "../src/app.js";
import { parseEnv } from "../src/env.js";
import { createLogger } from "../src/request-log.js";
import { DEFAULT_SERVER_LIMITS, applyServerLimits, serverOptions } from "../src/server-limits.js";

const KEY = "sk-or-v1-abuse0123456789abcdef0123";
const SEARCH_KEY = "tvly-abuse0123456789abcdefgh";
const SECRET_TEXT = "Vertraulicher Satz über Frau Beispiel in Beispielstadt.";
const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);

// ---- the target: real app, real HTTP server, fake outside world
const logLines: string[] = [];
const outbound: string[] = [];
let holdProvider = false;
const waiting: (() => void)[] = [];
const emptySegment = () =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: { content: JSON.stringify({ language: "de", statements: [] }) },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }),
    { headers: { "content-type": "application/json" } },
  );
const fakeProvider = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
  outbound.push(String(url));
  if (!holdProvider) return Promise.resolve(emptySegment());
  return new Promise((resolve, reject) => {
    waiting.push(() => resolve(emptySegment()));
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
};
const releaseProvider = () => {
  holdProvider = false;
  waiting.splice(0).forEach((f) => f());
};
const fakePageFetch = (url: string): Promise<Response> => {
  outbound.push(url);
  return Promise.resolve(
    new Response("<html></html>", { headers: { "content-type": "text/html" } }),
  );
};

function start(envVars: Record<string, string>, limits = DEFAULT_SERVER_LIMITS) {
  const app = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0", ...envVars }), {
    policy,
    fetch: fakeProvider,
    safeFetch: fakePageFetch,
    logger: createLogger((l) => logLines.push(l)),
    socketAddress: (c) => getConnInfo(c).remote.address,
  });
  return new Promise<{ base: string; port: number; close: () => Promise<void> }>((resolve) => {
    const server = serve(
      { fetch: app.fetch, port: 0, hostname: "127.0.0.1", serverOptions: serverOptions(limits) },
      (info) => {
        applyServerLimits(server, limits);
        resolve({
          base: `http://127.0.0.1:${info.port}`,
          port: info.port,
          close: () =>
            new Promise<void>((r) => {
              (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
              server.close(() => r());
            }),
        });
      },
    );
  });
}

// ---- tiny test harness
let passed = 0;
const failures: string[] = [];
async function check(name: string, fn: () => Promise<void>): Promise<void> {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
const ok = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(msg);
};
const headers = (extra: Record<string, string> = {}) => ({
  "content-type": "application/json",
  "x-llm-provider": "openrouter",
  "x-llm-key": KEY,
  "x-search-key": SEARCH_KEY,
  ...extra,
});
const post = (base: string, path: string, body: string | Uint8Array, h = headers()) =>
  fetch(base + path, { method: "POST", headers: h, body: body as BodyInit });
const alive = async (base: string) => {
  const r = await fetch(`${base}/api/health`);
  ok(r.status === 200, `server not healthy afterwards (${r.status})`);
};
/** A raw TCP client: for attacks `fetch` refuses to send (partial requests, CRLF, floods). */
function raw(port: number, send: (s: ReturnType<typeof createConnection>) => void, waitMs: number) {
  return new Promise<{ data: string; closed: boolean }>((resolve) => {
    const s = createConnection({ port, host: "127.0.0.1" });
    let data = "";
    let closed = false;
    s.on("data", (d) => (data += d.toString("latin1")));
    s.on("close", () => (closed = true));
    s.on("error", () => (closed = true));
    s.on("connect", () => send(s));
    setTimeout(() => {
      const wasClosed = closed;
      s.destroy();
      resolve({ data, closed: wasClosed });
    }, waitMs);
  });
}

// =================================================================== attacks
const main = await start(
  { MAX_CONCURRENT_PER_CLIENT: "2" },
  {
    requestTimeoutMs: 2500,
    headersTimeoutMs: 1500,
    keepAliveTimeoutMs: 1000,
    maxHeadersCount: 50,
    maxConnections: 60,
  },
);
const B = main.base;

console.log("--- malformed and oversized requests");
await check("malformed JSON, empty body, wrong shapes: 400, never 500", async () => {
  for (const body of [
    "",
    "{",
    "null",
    "[]",
    '"text"',
    '{"text": 5}',
    '{"text":"a","url":"https://a.example/"}',
    '{"image":{}}',
    "\u0000\u0001",
  ]) {
    const r = await post(B, "/api/check", body);
    ok(r.status === 400, `${JSON.stringify(body).slice(0, 30)} gave ${r.status}`);
    await r.text();
  }
  await alive(B);
});
await check("deeply nested JSON (200,000 levels) is refused quickly", async () => {
  const t0 = Date.now();
  const r = await post(B, "/api/check", "[".repeat(200_000) + "]".repeat(200_000));
  ok(r.status === 400 || r.status === 413, `status ${r.status}`);
  ok(Date.now() - t0 < 2000, "too slow");
  await r.text();
  await alive(B);
});
await check("oversized bodies: 413 (declared and undeclared), no crash", async () => {
  const big = JSON.stringify({ text: "a".repeat(20_000_000) });
  const r = await post(B, "/api/check", big);
  ok(r.status === 413, `20 MB gave ${r.status}`);
  await r.text();
  const img = await post(
    B,
    "/api/check",
    JSON.stringify({ image: { dataBase64: "A".repeat(7_000_000) } }),
  );
  ok(img.status === 413, `7 MB image gave ${img.status}`);
  await img.text();
  const long = await post(B, "/api/check", JSON.stringify({ text: "x".repeat(17_000) }));
  ok(long.status === 413, `17,000-char text gave ${long.status}`);
  await long.text();
  await alive(B);
});
await check("over-long text under the body cap ends with an error event, not a run", async () => {
  const r = await post(B, "/api/check", JSON.stringify({ text: "Ein Satz. ".repeat(1200) }));
  const t = await r.text();
  ok(t.includes("input_too_long"), "no input_too_long");
  ok(!t.includes("event: result"), "ran anyway");
});
await check("URL longer than 2048 is refused", async () => {
  const r = await post(
    B,
    "/api/check",
    JSON.stringify({ url: `https://example.com/${"a".repeat(3000)}` }),
  );
  ok(r.status === 400, `status ${r.status}`);
  await r.text();
});
await check(
  "control characters, NUL, lone surrogates and RTL tricks do not break the server",
  async () => {
    for (const text of [
      "a\u0000b\u0001c",
      "\ud800 lone surrogate",
      "‮evil‬ text",
      "👨‍👩‍👧‍👦".repeat(500),
      "​".repeat(5000),
    ]) {
      const r = await post(B, "/api/check", JSON.stringify({ text }));
      ok(r.status === 200, `status ${r.status}`);
      await r.text();
    }
    await alive(B);
  },
);
await check("odd methods and paths: never 5xx", async () => {
  for (const [m, p] of [
    ["GET", "/api/check"],
    ["PUT", "/api/check"],
    ["DELETE", "/api/check"],
    ["OPTIONS", "/api/check"],
    ["HEAD", "/api/check"],
    ["GET", "/api/../etc/passwd"],
    ["GET", "/api/%00"],
    ["POST", "/api/check/../test-key"],
    ["GET", "/" + "a".repeat(10_000)],
  ] as const) {
    const r = await fetch(B + p, { method: m });
    ok(r.status < 500, `${m} ${p.slice(0, 30)} gave ${r.status}`);
    await r.arrayBuffer();
  }
});
await check("header tricks: bad provider, bad model ids, CRLF in headers", async () => {
  for (const h of [
    headers({ "x-llm-provider": "evil" }),
    headers({ "x-llm-model-verify": "x; rm -rf /" }),
    headers({ "x-llm-model-judge": "a".repeat(5000) }),
    headers({ "x-llm-key": "" }),
  ]) {
    const r = await post(B, "/api/test-key", "", h);
    ok(r.status === 400 || r.status === 401, `status ${r.status}`);
    await r.text();
  }
  const crlf = await raw(
    main.port,
    (s) =>
      s.write(
        `POST /api/test-key HTTP/1.1\r\nHost: x\r\nx-llm-provider: openrouter\r\nx-llm-key: ${KEY}\r\nx-injected: a\r\nSet-Cookie: pwned=1\r\n\r\n`,
      ),
    500,
  );
  ok(
    !/set-cookie: pwned/i.test(crlf.data.split("\r\n\r\n")[0] ?? ""),
    "header injection reached the response",
  );
  await alive(B);
});
await check("a 20 KB header is refused by the server", async () => {
  const r = await raw(
    main.port,
    (s) => s.write(`GET /api/health HTTP/1.1\r\nHost: x\r\nx-big: ${"a".repeat(20_000)}\r\n\r\n`),
    800,
  );
  ok(/431|400/.test(r.data.slice(0, 20)) || r.closed, `got: ${r.data.slice(0, 30)}`);
  await alive(B);
});
await check("more than 50 headers are refused", async () => {
  const many = Array.from({ length: 120 }, (_, i) => `x-h${i}: v`).join("\r\n");
  const r = await raw(
    main.port,
    (s) => s.write(`GET /api/health HTTP/1.1\r\nHost: x\r\n${many}\r\n\r\n`),
    800,
  );
  ok(/431|400/.test(r.data.slice(0, 20)) || r.closed, `got: ${r.data.slice(0, 30)}`);
  await alive(B);
});

console.log("--- SSRF through the API");
await check("internal and odd URLs are refused and never fetched", async () => {
  outbound.length = 0;
  const urls = [
    "http://127.0.0.1/",
    "http://localhost:8788/api/health",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://10.0.0.1:8080/",
    "http://192.168.1.1/",
    "file:///etc/passwd",
    "gopher://x.example/",
    "ftp://x.example/",
    "http://user:pw@example.com/",
    "http://metadata.google.internal/",
    "javascript:alert(1)",
    "http://[::ffff:127.0.0.1]/",
    "http://example.com:22/",
  ];
  for (const url of urls) {
    const r = await post(B, "/api/check", JSON.stringify({ url }));
    const t = await r.text();
    ok(t.includes("ingest_failed"), `${url} was not refused: ${t.slice(0, 80)}`);
  }
  ok(outbound.length === 0, `network touched: ${outbound.join(", ")}`);
});

console.log("--- floods");
await check(
  "parallel checks from one client: the extra ones are refused with Retry-After",
  async () => {
    holdProvider = true;
    const reqs = Array.from({ length: 6 }, () =>
      post(B, "/api/check", JSON.stringify({ text: "Ein Satz." })),
    );
    await new Promise((r) => setTimeout(r, 300));
    releaseProvider();
    const res = await Promise.all(reqs);
    const codes = res.map((r) => r.status);
    await Promise.all(res.map((r) => r.text()));
    ok(codes.filter((c) => c === 200).length === 2, `expected 2 running, got ${codes}`);
    ok(codes.filter((c) => c === 429).length === 4, `expected 4 refused, got ${codes}`);
    ok(
      res.filter((r) => r.status === 429).every((r) => Number(r.headers.get("retry-after")) > 0),
      "no Retry-After",
    );
    await alive(B);
  },
);
await check("a connection flood beyond the cap is dropped, and the server recovers", async () => {
  const socks = await Promise.all(
    Array.from(
      { length: 150 },
      () =>
        new Promise<ReturnType<typeof createConnection>>((resolve) => {
          const s = createConnection({ port: main.port, host: "127.0.0.1" });
          s.on("error", () => {});
          s.on("connect", () => resolve(s));
          s.on("close", () => resolve(s));
        }),
    ),
  );
  await new Promise((r) => setTimeout(r, 300));
  const dropped = socks.filter((s) => s.destroyed).length;
  ok(dropped > 40, `only ${dropped} of 150 connections were dropped`);
  socks.forEach((s) => s.destroy());
  await new Promise((r) => setTimeout(r, 400));
  await alive(B);
});

console.log("--- slow clients");
await check("slowloris: headers that trickle in are cut off", async () => {
  const t0 = Date.now();
  const r = await raw(
    main.port,
    (s) => {
      s.write("POST /api/check HTTP/1.1\r\nHost: x\r\n");
      const i = setInterval(() => s.writable && s.write("x-slow: 1\r\n"), 400);
      s.on("close", () => clearInterval(i));
    },
    4500,
  );
  ok(r.closed || /408|400/.test(r.data.slice(0, 20)), "connection stayed open");
  ok(Date.now() - t0 < 4600, "timing");
  await alive(B);
});
await check("slow body: a request that stalls after its headers is cut off", async () => {
  const r = await raw(
    main.port,
    (s) =>
      s.write(
        `POST /api/check HTTP/1.1\r\nHost: x\r\ncontent-type: application/json\r\ncontent-length: 5000\r\nx-llm-provider: openrouter\r\nx-llm-key: ${KEY}\r\n\r\n{"text":"`,
      ),
    5000,
  );
  ok(r.closed || /408|400/.test(r.data.slice(0, 20)), "connection stayed open");
  await alive(B);
});
await check("a client that disconnects mid-check frees its slot", async () => {
  holdProvider = true;
  const ctl = new AbortController();
  const p = fetch(B + "/api/check", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ text: "Ein Satz." }),
    signal: ctl.signal,
  }).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 200));
  ctl.abort();
  await p;
  await new Promise((r) => setTimeout(r, 300));
  releaseProvider();
  for (let i = 0; i < 2; i++) {
    const r = await post(B, "/api/check", JSON.stringify({ text: "Ein Satz." }));
    ok(r.status === 200, `slot not freed: ${r.status}`);
    await r.text();
  }
});

console.log("--- rate limit (own server, limit on)");
const limited = await start({ RATE_LIMIT_PER_MIN: "6", RATE_LIMIT_BURST: "4" });
await check(
  "burst of 15 requests: the first 4 pass, the rest get 429 with Retry-After",
  async () => {
    const codes: number[] = [];
    let retry = 0;
    for (let i = 0; i < 15; i++) {
      const r = await post(limited.base, "/api/check", JSON.stringify({ text: "x" }));
      codes.push(r.status);
      if (r.status === 429) retry = Number(r.headers.get("retry-after"));
      await r.text();
    }
    ok(
      codes.slice(0, 4).every((c) => c === 200),
      `burst: ${codes}`,
    );
    ok(
      codes.slice(4).every((c) => c === 429),
      `after burst: ${codes}`,
    );
    ok(retry > 0, "no Retry-After");
    await alive(limited.base);
  },
);
await check(
  "rotating X-Forwarded-For does not get around the limit (proxy not trusted)",
  async () => {
    for (let i = 0; i < 6; i++) {
      const r = await post(
        limited.base,
        "/api/check",
        JSON.stringify({ text: "x" }),
        headers({ "x-forwarded-for": `198.51.100.${i}` }),
      );
      ok(r.status === 429, `request ${i} got ${r.status}`);
      await r.text();
    }
  },
);
await limited.close();

console.log("--- privacy of responses and logs");
await check("no key or input text appears in any log line", async () => {
  await (await post(B, "/api/check", JSON.stringify({ text: SECRET_TEXT }))).text();
  await (
    await post(B, "/api/check", JSON.stringify({ url: "https://geheim.example/pfad?token=xyz" }))
  ).text();
  const all = logLines.join("\n");
  ok(logLines.length > 20, "expected log output");
  for (const s of [
    KEY,
    SEARCH_KEY,
    SECRET_TEXT,
    "Beispielstadt",
    "geheim.example",
    "token=xyz",
    "127.0.0.1",
  ])
    ok(!all.includes(s), `log contains ${s}`);
});
await check("error responses never echo keys or input", async () => {
  const r = await post(B, "/api/check", JSON.stringify({ text: SECRET_TEXT, extra: KEY }));
  const t = await r.text();
  ok(!t.includes(KEY) && !t.includes(SECRET_TEXT), "echoed");
});

await main.close();
console.log(
  `\n${passed} passed, ${failures.length} failed${failures.length ? `: ${failures.join("; ")}` : ""}`,
);
process.exit(failures.length === 0 ? 0 : 1);
