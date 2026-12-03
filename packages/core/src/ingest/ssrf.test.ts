import { describe, expect, it } from "vitest";
import { isBlockedIp, parseIPv6, validateUrl } from "./ssrf.js";

const reason = (u: string) => {
  const r = validateUrl(u);
  return r.ok ? "ok" : r.reason;
};

describe("isBlockedIp: IPv4", () => {
  const blocked = [
    "0.0.0.0",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "127.1.2.3",
    "169.254.169.254", // cloud metadata
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.5",
    "192.168.1.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ];
  const allowed = [
    "1.1.1.1",
    "8.8.8.8",
    "93.184.216.34",
    "172.15.0.1",
    "172.32.0.1",
    "100.63.0.1",
    "100.128.0.1",
    "198.17.0.1",
    "198.20.0.1",
  ];
  for (const ip of blocked) it(`blocks ${ip}`, () => expect(isBlockedIp(ip)).toBe(true));
  for (const ip of allowed) it(`allows ${ip}`, () => expect(isBlockedIp(ip)).toBe(false));
  it("blocks garbage", () => {
    for (const s of ["", "999.1.1.1", "1.2.3", "abc", "1.2.3.4.5"])
      expect(isBlockedIp(s)).toBe(true);
  });
});

describe("isBlockedIp: IPv6", () => {
  const blocked = [
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::ffff:a9fe:a9fe", // 169.254.169.254
    "::127.0.0.1",
    "64:ff9b::7f00:1", // NAT64 to 127.0.0.1
    "64:ff9b::a00:1",
    "2002:7f00:1::1", // 6to4 of 127.0.0.1
    "2002:c0a8:101::1",
    "fe80::1",
    "fe80::1234:5678",
    "fc00::1",
    "fd12:3456:789a::1",
    "fec0::1",
    "ff02::1",
    "2001:db8::1",
    "2001::1", // Teredo
    "2001:2::1", // benchmarking
    "3fff::1",
    "100::1",
    "0:0:0:0:0:0:0:1",
    "::0001",
  ];
  const allowed = [
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "2a00:1450:4001::200e",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2002:808:808::1",
  ];
  for (const ip of blocked) it(`blocks ${ip}`, () => expect(isBlockedIp(ip)).toBe(true));
  for (const ip of allowed) it(`allows ${ip}`, () => expect(isBlockedIp(ip)).toBe(false));
  it("accepts brackets and rejects malformed input", () => {
    expect(isBlockedIp("[::1]")).toBe(true);
    expect(isBlockedIp("[2606:4700:4700::1111]")).toBe(false);
    for (const s of [":::", "1::2::3", "gggg::1", "1:2:3:4:5:6:7:8:9", "fe80::1%eth0"])
      expect(isBlockedIp(s)).toBe(true);
  });
  it("parses compressed forms", () => {
    expect(parseIPv6("1::")).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6("::ffff:1.2.3.4")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
  });
});

describe("validateUrl", () => {
  it("accepts normal public URLs", () => {
    for (const u of [
      "https://www.destatis.de/DE/Presse/x.html",
      "http://example.com/a?b=c#d",
      "https://example.com:443/",
      "http://example.com:80/",
      "https://xn--bcher-kva.example/",
      "https://8.8.8.8/",
      "https://[2606:4700:4700::1111]/",
    ])
      expect(reason(u)).toBe("ok");
  });

  it("rejects other schemes", () => {
    for (const u of [
      "file:///etc/passwd",
      "ftp://example.com/",
      "gopher://example.com/",
      "javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "ws://example.com/",
      "blob:https://example.com/x",
    ])
      expect(reason(u)).toBe("scheme");
  });

  it("rejects localhost and internal names", () => {
    for (const u of [
      "http://localhost/",
      "http://LOCALHOST/",
      "http://localhost./",
      "http://foo.localhost/",
      "http://printer.local/",
      "http://db.internal/",
      "http://router.lan/",
      "http://nas.home.arpa/",
      "http://intranet/",
      "http://metadata/",
      "http://1.0.0.127.in-addr.arpa/",
    ])
      expect(reason(u)).toBe("blocked_host");
  });

  it("rejects private and special IPv4 literals, in every spelling", () => {
    for (const u of [
      "http://127.0.0.1/",
      "http://127.1/", // short form
      "http://2130706433/", // decimal
      "http://0x7f000001/", // hex
      "http://0x7f.0.0.1/",
      "http://017700000001/", // octal
      "http://0177.0.0.1/",
      "http://0/",
      "http://0.0.0.0/",
      "http://10.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://192.168.0.1/",
      "http://172.16.5.4/",
      "http://100.64.0.1/",
      "http://3232235521/", // 192.168.0.1 as decimal
      "http://255.255.255.255/",
    ])
      expect(reason(u)).toBe("blocked_address");
  });

  it("rejects private and special IPv6 literals", () => {
    for (const u of [
      "http://[::1]/",
      "http://[::]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:7f00:1]/",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      "http://[64:ff9b::7f00:1]/",
      "http://[2002:7f00:1::]/",
      "http://[0:0:0:0:0:ffff:a9fe:a9fe]/",
    ])
      expect(reason(u)).toBe("blocked_address");
  });

  it("rejects credentials in the URL", () => {
    expect(reason("https://user:pass@example.com/")).toBe("credentials");
    expect(reason("https://user@example.com/")).toBe("credentials");
    // The classic confusion: the real host is 127.0.0.1.
    expect(reason("http://example.com@127.0.0.1/")).toBe("credentials");
  });

  it("restricts ports", () => {
    expect(reason("http://example.com:22/")).toBe("port");
    expect(reason("http://example.com:8080/")).toBe("port");
    expect(reason("https://example.com:6379/")).toBe("port");
    expect(validateUrl("http://example.com:8080/", { allowedPorts: [8080] }).ok).toBe(true);
  });

  it("rejects malformed and oversized input", () => {
    for (const u of [
      "",
      "not a url",
      "http://",
      "http:///",
      "//example.com",
      "http://256.1.1.1/",
      "http://1.2.3.4.5/",
    ])
      expect(["invalid_url", "scheme"]).toContain(reason(u));
    expect(reason(`https://example.com/${"a".repeat(2100)}`)).toBe("invalid_url");
  });

  it("does not let tricks around the host through", () => {
    // Backslash and tab/newline tricks are normalised by the URL parser; what matters is the final host.
    expect(reason("http://127.0.0.1\\@example.com/")).toBe("blocked_address");
    expect(reason("http://exa\tmple.com/")).toBe("ok");
    expect(reason("http://127.0.0.1#@example.com/")).toBe("blocked_address");
    expect(reason("http://[::1]:80/")).toBe("blocked_address");
  });
});
