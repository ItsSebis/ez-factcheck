import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { parseHTML } from "linkedom";
import { describe, expect, it } from "vitest";
import i18n from "../i18n/index";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { SettingsForm } from "./SettingsForm";

const doc = () =>
  parseHTML(
    `<!doctype html><html><body>${renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <SettingsForm
          settings={{ ...DEFAULT_SETTINGS, llmKey: "sk-SECRET" }}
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
