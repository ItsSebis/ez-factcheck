import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safeFetch, SafeFetchError } from "@ez-factcheck/core";
import { createNodeSafeFetch, guardedLookup } from "./safe-fetch-node.js";

let server: Server;
let port: number;
const hits: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    if (req.url === "/redirect-to-metadata") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
    } else {
      res.writeHead(200, { "content-type": "text/html" }).end("<p>secret internal page</p>");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());

const kind = async (p: Promise<unknown>) => {
  try {
    await p;
    return "fetched";
  } catch (e) {
    return e instanceof SafeFetchError ? e.kind : String(e);
  }
};

// A resolver that lies: a public-looking name that resolves to loopback or other private addresses.
const resolvesTo = (...addrs: string[]) =>
  ((_h, opts, cb) =>
    cb(
      null,
      opts.all
        ? addrs.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))
        : (addrs[0] ?? ""),
      addrs[0]?.includes(":") ? 6 : 4,
    )) as Parameters<typeof guardedLookup>[0];

describe("Node SSRF connector (real sockets)", () => {
  it("DNS rebinding: a public-looking name that resolves to 127.0.0.1 is refused at connect time", async () => {
    hits.length = 0;
    const f = createNodeSafeFetch({ lookup: resolvesTo("127.0.0.1") });
    expect(
      await kind(
        safeFetch(`http://rebind.example.com:${port}/`, { fetch: f, allowedPorts: [port] }),
      ),
    ).toBe("blocked_address");
    expect(hits).toEqual([]); // the internal server never saw a request
  });

  it("allowPrivate (the operator's SEARXNG_ALLOW_PRIVATE) reaches a local server; the default never does", async () => {
    hits.length = 0;
    const open = createNodeSafeFetch({ allowPrivate: true });
    const res = await open(`http://127.0.0.1:${port}/x`);
    expect(res.status).toBeGreaterThan(0);
    expect(hits.length).toBe(1);
    hits.length = 0;
    const guarded = createNodeSafeFetch();
    await expect(guarded(`http://127.0.0.1:${port}/x`)).rejects.toThrow();
    expect(hits).toEqual([]);
  });

  it("refuses names that resolve to any private address, even among public ones", async () => {
    hits.length = 0;
    for (const addrs of [
      ["10.0.0.5"],
      ["8.8.8.8", "127.0.0.1"],
      ["::1"],
      ["169.254.169.254"],
      ["::ffff:127.0.0.1"],
      ["192.168.1.1"],
    ]) {
      const f = createNodeSafeFetch({ lookup: resolvesTo(...addrs) });
      expect(
        await kind(safeFetch(`http://x.example.com:${port}/`, { fetch: f, allowedPorts: [port] })),
        addrs.join(),
      ).toBe("blocked_address");
    }
    expect(hits).toEqual([]);
  });

  it("IP literals to private ranges are refused by the connector too (defence in depth)", async () => {
    hits.length = 0;
    const f = createNodeSafeFetch();
    await expect(f(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    await expect(f(`http://[::1]:${port}/`)).rejects.toThrow();
    expect(hits).toEqual([]);
  });

  it("safeFetch refuses loopback by default, before any socket is opened (port and address rules)", async () => {
    hits.length = 0;
    const f = createNodeSafeFetch();
    expect(await kind(safeFetch(`http://127.0.0.1:${port}/`, { fetch: f }))).toBe("port");
    expect(
      await kind(safeFetch(`http://127.0.0.1:${port}/`, { fetch: f, allowedPorts: [port] })),
    ).toBe("blocked_address");
    expect(
      await kind(safeFetch(`http://localhost:${port}/`, { fetch: f, allowedPorts: [port] })),
    ).toBe("blocked_host");
    expect(hits).toEqual([]);
  });

  it("the guard passes public addresses through unchanged", async () => {
    const out = await new Promise<string>((resolve, reject) =>
      guardedLookup(resolvesTo("93.184.216.34"))("example.com", { all: false }, (e, a) =>
        e ? reject(e) : resolve(String(a)),
      ),
    );
    expect(out).toBe("93.184.216.34");
  });

  it("the connector refuses the cloud metadata address", async () => {
    // Redirect hops are covered in core with a scripted fetch; here the connector itself must refuse.
    const f = createNodeSafeFetch();
    await expect(f("http://169.254.169.254/latest/meta-data/")).rejects.toThrow();
  });
});
