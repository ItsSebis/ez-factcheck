import { describe, expect, it } from "vitest";
import { detectLanguage } from "./language.js";

describe("detectLanguage", () => {
  it("recognises short German greetings (the eval regression)", () => {
    expect(detectLanguage("Hallo, schön dass ihr da seid!")).toBe("de");
    expect(detectLanguage("Guten Morgen zusammen, danke für die Einladung.")).toBe("de");
  });
  it("recognises English", () => {
    expect(detectLanguage("Hello, nice to see you all!")).toBe("en");
    expect(
      detectLanguage(
        "The unemployment rate in Germany was 5.7 percent, and it is the highest since 2015.",
      ),
    ).toBe("en");
  });
  it("recognises factual German and English sentences", () => {
    expect(
      detectLanguage(
        "Die Arbeitslosenquote lag im Jahr 2023 bei 5,7 Prozent und ist damit nicht gesunken.",
      ),
    ).toBe("de");
    expect(
      detectLanguage(
        "Das Bundesverfassungsgericht hat seinen Sitz in Karlsruhe und ist für das ganze Land zuständig.",
      ),
    ).toBe("de");
  });
  it("says nothing when the text is too short or unclear", () => {
    expect(detectLanguage("OK")).toBeUndefined();
    expect(detectLanguage("Berlin 2023")).toBeUndefined();
    expect(detectLanguage("")).toBeUndefined();
  });
  it("says nothing for a balanced mix", () => {
    expect(
      detectLanguage("Das ist the best Idee, and wir sind sehr happy with it."),
    ).toBeUndefined();
  });
  it("never turns a mostly German text into English because of one quote", () => {
    const text =
      'Der Minister sagte, er sei nicht bereit, den Plan zu ändern. "We will not change course", sagte er.';
    expect(detectLanguage(text)).not.toBe("en");
  });
  it("abstains on short factual sentences with few function words", () => {
    expect(detectLanguage("Berlin liegt in Deutschland.")).toBeUndefined();
  });
});
