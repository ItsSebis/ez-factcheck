import { describe, expect, it } from "vitest";
import { stubLLM } from "../pipeline/testing.js";
import { ingestImage, sniffImageType, validateImage } from "./image.js";

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10];
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

describe("image validation", () => {
  it("judges the type by the bytes, not the declared type", () => {
    expect(sniffImageType(new Uint8Array(PNG))).toBe("image/png");
    expect(sniffImageType(new Uint8Array(JPG))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array(GIF))).toBe("image/gif");
    expect(sniffImageType(new Uint8Array(WEBP))).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(sniffImageType(new TextEncoder().encode("<html>"))).toBeUndefined();
    expect(sniffImageType(new Uint8Array())).toBeUndefined();
  });

  it("accepts a real PNG even when it claims another type, and strips a data URL prefix", () => {
    const r = validateImage({
      mimeType: "text/html",
      dataBase64: `data:image/png;base64,${b64(PNG)}`,
    });
    expect(r).toEqual({ ok: true, image: { mimeType: "image/png", dataBase64: b64(PNG) } });
  });

  it("rejects SVG, HTML, PDF, text and garbage", () => {
    for (const body of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<html>", "%PDF-1.7", "hello"])
      expect(validateImage({ dataBase64: btoa(body) })).toEqual({
        ok: false,
        problem: "image_unsupported",
      });
    expect(validateImage({ dataBase64: "!!!not base64!!!" })).toEqual({
      ok: false,
      problem: "image_invalid",
    });
    expect(validateImage({ dataBase64: "" })).toEqual({ ok: false, problem: "image_invalid" });
  });

  it("rejects oversized images before decoding", () => {
    expect(validateImage({ dataBase64: b64(PNG) }, 8)).toEqual({
      ok: false,
      problem: "image_too_large",
    });
    expect(validateImage({ dataBase64: "A".repeat(10_000) }, 1000)).toEqual({
      ok: false,
      problem: "image_too_large",
    });
  });
});

const transcript = (over: Record<string, unknown> = {}) => ({
  readable: true,
  text: "Die Mieten sind 2023 um 20 Prozent gestiegen.",
  platform: "X",
  author: "Max Muster",
  handle: "@max",
  date: "3:14 PM · Mar 5, 2024",
  engagement: "12K likes",
  context: null,
  uncertain: false,
  ...over,
});
const image = { mimeType: "image/png" as const, dataBase64: b64(PNG) };

describe("ingestImage", () => {
  it("returns the transcript and provenance, and sends the image as an image part", async () => {
    const llm = stubLLM({ transcribe: () => transcript() }, 100, true);
    const r = await ingestImage({ llm, model: "m", image, maxChars: 8000 });
    expect(r).toEqual({
      ok: true,
      text: "Die Mieten sind 2023 um 20 Prozent gestiegen.",
      source: {
        kind: "image",
        platform: "X",
        author: "Max Muster",
        handle: "@max",
        date: "3:14 PM · Mar 5, 2024",
        engagement: "12K likes",
        notes: [],
      },
    });
    expect(llm.calls[0]?.input).toContain('"type":"image"');
    expect(llm.calls[0]?.system).toMatch(/DATA from a third party/);
  });

  it("refuses providers without vision, without calling them", async () => {
    const llm = stubLLM({ transcribe: () => transcript() });
    expect(await ingestImage({ llm, model: "m", image, maxChars: 100 })).toEqual({
      ok: false,
      problem: "image_unsupported",
    });
    expect(llm.calls).toHaveLength(0);
  });

  it("reports unreadable images", async () => {
    for (const out of [transcript({ readable: false, text: "" }), transcript({ text: "   " })]) {
      const llm = stubLLM({ transcribe: () => out }, 100, true);
      expect(await ingestImage({ llm, model: "m", image, maxChars: 100 })).toEqual({
        ok: false,
        problem: "image_unreadable",
      });
    }
  });

  it("notes uncertainty and truncation", async () => {
    const llm = stubLLM(
      { transcribe: () => transcript({ uncertain: true, text: "a ".repeat(100) }) },
      100,
      true,
    );
    const r = await ingestImage({ llm, model: "m", image, maxChars: 50 });
    expect(r.ok && r.source.notes).toEqual(["image_uncertain", "truncated"]);
    expect(r.ok && r.text.length).toBeLessThanOrEqual(50);
    const llm2 = stubLLM(
      { transcribe: () => transcript({ text: "Foo [unreadable] bar" }) },
      100,
      true,
    );
    const r2 = await ingestImage({ llm: llm2, model: "m", image, maxChars: 500 });
    expect(r2.ok && r2.source.notes).toEqual(["image_uncertain"]);
  });
});
