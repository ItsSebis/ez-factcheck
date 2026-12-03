import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import i18n from "../i18n/index";
import { Mail } from "./LegalPage";

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

describe("mail links on the legal page", () => {
  it("link a plain address", () => {
    const { document } = parseHTML(render(<Mail address="erika@example.org" />));
    expect(document.querySelector("a")?.getAttribute("href")).toBe("mailto:erika@example.org");
  });
  it("show anything else as text only", () => {
    for (const bad of [
      "x@example.org?cc=evil@example.org&body=hi",
      'a"b@example.org',
      "javascript:alert(1)@example.org",
      "<img src=x onerror=alert(1)>@example.org",
      "[E-Mail-Adresse]",
    ]) {
      const html = render(<Mail address={bad} />);
      const { document } = parseHTML(`<body>${html}</body>`);
      expect(document.querySelector("a"), bad).toBeNull();
      expect(document.querySelectorAll("img").length).toBe(0);
    }
  });
});
