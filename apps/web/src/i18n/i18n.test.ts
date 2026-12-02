import { describe, expect, it } from "vitest";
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
});
