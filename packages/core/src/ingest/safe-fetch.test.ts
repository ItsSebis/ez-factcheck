import { describe, expect, it } from "vitest";
import { safeFetch, SafeFetchError, type FetchLike } from "./safe-fetch.js";

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
const redirect = (to: string, status = 302) =>
  new Response(null, { status, headers: { location: to } });

function net(routes: Record<string, () => Response>) {
  const seen: string[] = [];
  const fetch: FetchLike = async (url) => {
    seen.push(url);
    const r = routes[url];
    if (!r) throw new Error(`unexpected request to ${url}`);
    return r();
  };
  return { seen, fetch };
}

const kind = async (p: Promise<unknown>) => {
  try {
    await p;
    return "no error";
  } catch (e) {
    return e instanceof SafeFetchError ? e.kind : `other: ${String(e)}`;
  }
};

describe("safeFetch", () => {
  it("fetches a page and returns decoded text", async () => {
    const n = net({ "https://example.com/a": () => html("<p>Grüße</p>") });
    const r = await safeFetch("https://example.com/a", { fetch: n.fetch });
    expect(r.text).toBe("<p>Grüße</p>");
    expect(r.finalUrl).toBe("https://example.com/a");
    expect(r.truncated).toBe(false);
  });

  it("never touches the network for a blocked address", async () => {
    const n = net({});
    for (const u of [
      "http://127.0.0.1/",
      "http://169.254.169.254/",
      "file:///etc/passwd",
      "http://localhost:80/",
      "http://[::1]/",
    ])
      expect(await kind(safeFetch(u, { fetch: n.fetch }))).not.toBe("no error");
    expect(n.seen).toEqual([]);
  });

  it("follows redirects and re-validates every hop", async () => {
    const n = net({
      "https://example.com/a": () => redirect("/b"),
      "https://example.com/b": () => redirect("https://other.example.org/c"),
      "https://other.example.org/c": () => html("ok"),
    });
    const r = await safeFetch("https://example.com/a", { fetch: n.fetch });
    expect(r.finalUrl).toBe("https://other.example.org/c");
    expect(n.seen).toHaveLength(3);
  });

  it("blocks a redirect to a private address, a metadata endpoint, a bad scheme or a bad port", async () => {
    for (const target of [
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "file:///etc/passwd",
      "http://example.org:6379/",
      "http://localhost/",
      "http://2130706433/",
    ]) {
      const n = net({ "https://example.com/a": () => redirect(target) });
      expect(await kind(safeFetch("https://example.com/a", { fetch: n.fetch }))).toBe(
        "bad_redirect",
      );
      expect(n.seen).toEqual(["https://example.com/a"]); // the target was never requested
    }
  });

  it("stops redirect loops", async () => {
    const n = net({ "https://example.com/a": () => redirect("/a") });
    expect(
      await kind(safeFetch("https://example.com/a", { fetch: n.fetch, maxRedirects: 3 })),
    ).toBe("too_many_redirects");
    expect(n.seen).toHaveLength(4);
  });

  it("rejects a redirect without a target", async () => {
    const n = net({ "https://example.com/a": () => new Response(null, { status: 302 }) });
    expect(await kind(safeFetch("https://example.com/a", { fetch: n.fetch }))).toBe("bad_redirect");
  });

  it("maps HTTP errors and keeps the status", async () => {
    const n = net({ "https://example.com/a": () => new Response("no", { status: 403 }) });
    try {
      await safeFetch("https://example.com/a", { fetch: n.fetch });
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({ kind: "http_error", status: 403 });
    }
  });

  it("rejects content types that are not pages", async () => {
    for (const ct of ["application/pdf", "image/png", "application/octet-stream", ""]) {
      const n = net({
        "https://example.com/a": () => new Response("x", { headers: { "content-type": ct } }),
      });
      expect(await kind(safeFetch("https://example.com/a", { fetch: n.fetch }))).toBe(
        "unsupported_content_type",
      );
    }
  });

  it("cuts the body at maxBytes", async () => {
    const n = net({ "https://example.com/a": () => html("a".repeat(5000)) });
    const r = await safeFetch("https://example.com/a", { fetch: n.fetch, maxBytes: 1000 });
    expect(r.text).toHaveLength(1000);
    expect(r.truncated).toBe(true);
  });

  it("refuses a huge declared length without reading the body", async () => {
    const n = net({ "https://example.com/a": () => html("x", { "content-length": "999999999" }) });
    expect(await kind(safeFetch("https://example.com/a", { fetch: n.fetch, maxBytes: 1000 }))).toBe(
      "too_large",
    );
  });

  it("times out a hanging server", async () => {
    const fetch: FetchLike = (_u, init) =>
      new Promise((_res, rej) =>
        init?.signal?.addEventListener("abort", () =>
          rej(new DOMException("aborted", "AbortError")),
        ),
      );
    expect(await kind(safeFetch("https://example.com/a", { fetch, timeoutMs: 30 }))).toBe(
      "timeout",
    );
  });

  it("times out a body that never finishes", async () => {
    const fetch: FetchLike = async (_u, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode("<p>x"));
          init?.signal?.addEventListener("abort", () =>
            c.error(new DOMException("aborted", "AbortError")),
          );
        },
      });
      return new Response(body, { headers: { "content-type": "text/html" } });
    };
    expect(await kind(safeFetch("https://example.com/a", { fetch, timeoutMs: 30 }))).toBe(
      "timeout",
    );
  });

  it("maps network failures and the connector's blocked-address marker", async () => {
    const down: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await kind(safeFetch("https://example.com/a", { fetch: down }))).toBe("network");
    const rebinding: FetchLike = async () => {
      throw new TypeError("fetch failed", { cause: new Error("EZ_BLOCKED_ADDRESS 127.0.0.1") });
    };
    expect(await kind(safeFetch("https://example.com/a", { fetch: rebinding }))).toBe(
      "blocked_address",
    );
  });

  it("decodes a charset from the header or the meta tag", async () => {
    const latin1 = new Uint8Array([0x3c, 0x70, 0x3e, 0xfc, 0x3c, 0x2f, 0x70, 0x3e]); // <p>ü</p>
    const n1 = net({
      "https://example.com/a": () =>
        new Response(latin1, { headers: { "content-type": "text/html; charset=iso-8859-1" } }),
    });
    expect((await safeFetch("https://example.com/a", { fetch: n1.fetch })).text).toBe("<p>ü</p>");
    const meta = new Uint8Array([
      ...new TextEncoder().encode('<meta charset="iso-8859-1"><p>'),
      0xfc,
      0x3c,
      0x2f,
      0x70,
      0x3e,
    ]);
    const n2 = net({
      "https://example.com/a": () =>
        new Response(meta, { headers: { "content-type": "text/html" } }),
    });
    expect((await safeFetch("https://example.com/a", { fetch: n2.fetch })).text).toContain("ü");
  });

  it("does not send cookies or credentials, and sets a user agent", async () => {
    let init: RequestInit | undefined;
    const fetch: FetchLike = async (_u, i) => {
      init = i;
      return html("ok");
    };
    await safeFetch("https://example.com/a", { fetch });
    expect(init?.redirect).toBe("manual");
    const h = new Headers(init?.headers);
    expect(h.get("cookie")).toBeNull();
    expect(h.get("authorization")).toBeNull();
    expect(h.get("user-agent")).toBeTruthy();
  });
});
