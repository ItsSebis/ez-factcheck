import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const manifest = JSON.parse(readFileSync(new URL("public/manifest.webmanifest", root), "utf8")) as {
  name: string;
  theme_color: string;
  icons: { src: string; sizes: string; purpose: string }[];
};

describe("icons and manifest", () => {
  it("every icon the page and manifest point to exists in public/", () => {
    const hrefs = [...html.matchAll(/<link[^>]+href="(\/[^"]+)"/g)].map((m) => m[1] as string);
    expect(hrefs).toEqual(
      expect.arrayContaining(["/favicon.ico", "/apple-touch-icon.png", "/manifest.webmanifest"]),
    );
    for (const h of [...hrefs, ...manifest.icons.map((i) => i.src)])
      expect(existsSync(new URL(`public${h}`, root)), h).toBe(true);
  });

  it("names the app and has the 192, 512 and a maskable icon", () => {
    expect(manifest.name).toBe("EZ-Factcheck");
    expect(html).toContain(`name="theme-color" content="${manifest.theme_color}"`);
    const has = (size: string, purpose: string) =>
      manifest.icons.some((i) => i.sizes === size && i.purpose === purpose);
    expect(has("192x192", "any") && has("512x512", "any") && has("512x512", "maskable")).toBe(true);
  });
});
