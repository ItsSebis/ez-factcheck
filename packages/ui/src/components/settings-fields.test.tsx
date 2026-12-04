import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import i18n from "../i18n/index";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { SettingsForm } from "./SettingsForm";

const doc = (extra: Partial<typeof DEFAULT_SETTINGS> = {}) =>
  parseHTML(
    `<!doctype html><html><body>${renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <SettingsForm
          settings={{ ...DEFAULT_SETTINGS, llmKey: "sk-SECRET", ...extra }}
          onChange={() => {}}
          onForget={() => {}}
        />
      </I18nextProvider>,
    )}</body></html>`,
  ).document;

/** React's server markup writes camelCase attribute names; browsers treat names case-insensitively. */
const attr = (el: Element, name: string) =>
  Array.from(el.attributes).find((a) => a.name.toLowerCase() === name)?.value ?? null;
const has = (el: Element, name: string) => attr(el, name) !== null;

describe("settings form: password managers and transfer", () => {
  it("each key sits in its own form with a user name, a name and a password autocomplete", () => {
    const d = doc();
    for (const [id, user] of [
      ["llm-key", "EZ-Factcheck OpenRouter"],
      ["search-key", "EZ-Factcheck Tavily"],
    ] as const) {
      const field = d.getElementById(id)!;
      expect(field.getAttribute("type")).toBe("password");
      expect(attr(field, "autocomplete")).toBe("current-password");
      expect(attr(field, "name")).toBeTruthy();
      const form = field.closest("form")!;
      expect(form).not.toBeNull();
      const name = Array.from(form.querySelectorAll("input")).find(
        (i) => attr(i, "autocomplete") === "username",
      )!;
      expect(attr(name, "value")).toBe(user);
      expect(has(name, "readonly")).toBe(true);
      // one secret per form, or managers read it as "change password"
      expect(form.querySelectorAll('input[type="password"]').length).toBe(1);
    }
  });
  it("search provider: Tavily by default, Brave on choice, with the card note and its own sign-up link", () => {
    const tavily = doc();
    const sel = tavily.getElementById("search-provider")!;
    expect(Array.from(sel.querySelectorAll("option")).map((o) => o.textContent)).toEqual([
      "Tavily",
      "Brave Search",
      "SearXNG (self-hosted)",
    ]);
    expect(tavily.body.textContent).toContain("no card needed to start");
    expect(tavily.body.innerHTML).toContain("https://app.tavily.com");

    const brave = doc({ searchProvider: "brave" });
    expect(brave.body.textContent).toContain("asks for a credit card");
    expect(brave.body.textContent).toContain("Get a Brave Search key");
    expect(brave.body.innerHTML).toContain("https://api-dashboard.search.brave.com");
    const field = brave.getElementById("search-key")!;
    const name = Array.from(field.closest("form")!.querySelectorAll("input")).find(
      (i) => attr(i, "autocomplete") === "username",
    )!;
    expect(attr(name, "value")).toBe("EZ-Factcheck Brave Search");
  });
  it("SearXNG: address field, optional key, and the reliability note; the other providers show no address field", () => {
    expect(doc().getElementById("search-url")).toBeNull();
    const d = doc({ searchProvider: "searxng" });
    const url = d.getElementById("search-url")!;
    expect(url.getAttribute("type")).toBe("url");
    expect(attr(url, "autocomplete")).toBe("off");
    expect(d.body.textContent).toContain("SearXNG is free, but you run it");
    expect(d.body.textContent).toContain("less reliable than a paid provider");
    expect(d.body.textContent).toContain("Access key for the instance (optional)");
    expect(d.body.textContent).toContain("json");
    expect(
      Array.from(d.getElementById("search-provider")!.querySelectorAll("option")).map(
        (o) => o.textContent,
      ),
    ).toEqual(["Tavily", "Brave Search", "SearXNG (self-hosted)"]);
    // the key stays a password field in its own form, named for the service
    const name = Array.from(
      d.getElementById("search-key")!.closest("form")!.querySelectorAll("input"),
    ).find((i) => attr(i, "autocomplete") === "username")!;
    expect(attr(name, "value")).toBe("EZ-Factcheck SearXNG");
    expect(d.getElementById("search-key")!.getAttribute("type")).toBe("password");
  });
  it("shows the transfer section with its warning, and the capped-key tip", () => {
    const d = doc();
    expect(d.getElementById("transfer-h")?.textContent).toBe("Move settings to another device");
    expect(d.body.textContent).toContain("anyone who has both the code and the passphrase");
    expect(d.body.textContent).toContain("spending limit");
  });
  it("no key or code is ever put into the markup of the transfer section", () => {
    expect(doc().getElementById("tx-code")).toBeNull();
    expect(doc().querySelector('[aria-labelledby="transfer-h"]')?.innerHTML).not.toContain(
      "SECRET",
    );
  });
});
