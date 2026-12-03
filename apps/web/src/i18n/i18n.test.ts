import { describe, expect, it } from "vitest";
import uiDe from "../../../../packages/ui/src/locales/de.json";
import uiEn from "../../../../packages/ui/src/locales/en.json";
import de from "../locales/de.json";
import en from "../locales/en.json";
import { detectLanguage } from "./index";

describe("i18n", () => {
  it("detects German and falls back to English", () => {
    expect(detectLanguage(["de-DE", "en"])).toBe("de");
    expect(detectLanguage(["fr-FR"])).toBe("en");
    expect(detectLanguage([])).toBe("en");
  });
  it("de and en have the same keys", () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });
  it("the web keys do not shadow the shared ones", () => {
    const shared = new Set([...Object.keys(uiDe), ...Object.keys(uiEn)]);
    expect(Object.keys(en).filter((k) => shared.has(k))).toEqual([]);
  });
});
