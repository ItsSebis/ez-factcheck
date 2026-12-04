import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it } from "vitest";
import i18n from "../i18n/index";
import { Intro } from "../components/Intro";
import { AboutPage } from "./AboutPage";

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
afterEach(() => i18n.changeLanguage("en"));

describe("disclaimer on the website's pages", () => {
  it("About has a responsibility section with all points, in English", () => {
    const out = render(<AboutPage focusLimits={false} />);
    expect(out).toContain("Responsibility and disclaimer");
    expect(out).toMatch(/chose and pay for with your own API keys/);
    expect(out).toMatch(/no responsibility or liability/);
    expect(out).toMatch(/not a truth oracle/);
    expect(out).toMatch(/does not mean the operator vouches/);
  });
  it("About has a responsibility section with all points, in German", async () => {
    await i18n.changeLanguage("de");
    const out = render(<AboutPage focusLimits={false} />);
    expect(out).toContain("Verantwortung und Haftungsausschluss");
    expect(out).toMatch(/eigenen API-Schlüsseln bezahlst/);
    expect(out).toMatch(/keine Verantwortung und keine Haftung/);
    expect(out).toMatch(/kein Wahrheitsorakel/);
  });
  it("About points to the browser extension with unpacked-install steps, in both languages", async () => {
    const en = render(<AboutPage focusLimits={false} />);
    expect(en).toContain("Also available as a browser extension");
    expect(en).toMatch(/Load unpacked/);
    expect(en).toMatch(/apps\/extension\/README\.md/);
    await i18n.changeLanguage("de");
    const de = render(<AboutPage focusLimits={false} />);
    expect(de).toContain("Auch als Browser-Erweiterung");
    expect(de).toMatch(/Entpackte Erweiterung laden/);
  });
  it("the landing text carries the short disclaimer with a link to it", () => {
    const out = render(<Intro />);
    expect(out).toContain("Not a truth oracle");
    expect(out).toContain('href="#/about"');
  });
});
