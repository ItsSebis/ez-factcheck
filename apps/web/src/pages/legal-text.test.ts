import { describe, expect, it } from "vitest";
import de from "../locales/de.json";
import en from "../locales/en.json";

const L = { de: de as Record<string, string>, en: en as Record<string, string> };

describe("privacy text: browser extension section", () => {
  it("has nine numbered sections in both languages, in order, ending with the rights", () => {
    for (const lang of ["de", "en"] as const)
      for (let n = 1; n <= 9; n++) {
        expect(L[lang][`legal.p${n}.h`], `${lang} p${n}`).toMatch(new RegExp(`^${n}\\. `));
        expect(L[lang][`legal.p${n}.t`], `${lang} p${n}.t`).toBeTruthy();
      }
    expect(de["legal.p9.h"]).toBe("9. Ihre Rechte");
    expect(en["legal.p9.h"]).toBe("9. Your rights");
    // the rights text still carries the contact address placeholder
    expect(de["legal.p9.t"]).toContain("{{email}}");
    expect(en["legal.p9.t"]).toContain("{{email}}");
  });
  it("the English section says what the German (binding) one says", () => {
    const t = { de: L.de["legal.p8.t"]!, en: L.en["legal.p8.t"]! };
    expect(t.de).toMatch(/nur an die Serveradresse, die Sie .* eingetragen haben/);
    expect(t.de).toContain("chrome.storage.local");
    expect(t.de).toMatch(/nie synchronisiert/);
    expect(t.de).toMatch(/speichert geprüfte Texte nicht/);
    expect(t.de).toMatch(/Screenshot/);
    expect(t.en).toMatch(/only to the server address you entered/);
    expect(t.en).toContain("chrome.storage.local");
    expect(t.en).toMatch(/never synced/);
    expect(t.en).toMatch(/does not store checked texts/);
    expect(t.en).toMatch(/screenshot/);
  });
  it("names no operator details (those come from the legal file)", () => {
    for (const lang of ["de", "en"] as const) expect(L[lang]["legal.p8.t"]).not.toMatch(/@|\+49/);
  });
});
