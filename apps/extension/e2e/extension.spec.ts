import AxeBuilder from "@axe-core/playwright";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BASE = "http://127.0.0.1:8798";
const DIST = resolve(import.meta.dirname, "../dist");
const LLM_KEY = "sk-or-v1-ext0123456789abcdef0123456789";
const SEARCH_KEY = "tvly-ext0123456789abcdefghijklmn";

let context: BrowserContext;
let userData: string;
let extId = "";

test.beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), "ezfc-ext-"));
  context = await chromium.launchPersistentContext(userData, {
    channel: "chromium", // the full Chromium: the headless shell cannot load extensions
    headless: true,
    locale: "en-US",
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  extId = new URL(worker.url()).host;
});
test.afterAll(async () => {
  await context.close();
  rmSync(userData, { recursive: true, force: true });
});

const panelUrl = () => `chrome-extension://${extId}/sidepanel.html`;
async function openPanel(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(panelUrl());
  return page;
}
/** A panel that already has a server and keys (as left behind by the setup test), so every test stands alone. */
async function openConfiguredPanel(): Promise<Page> {
  const page = await openPanel();
  await page.evaluate(
    async ([server = "", llm = "", search = ""]) => {
      await chrome.storage.local.set({
        "ezfc.server": server,
        "ezfc.prefs": JSON.stringify({
          provider: "openrouter",
          models: { extract: "", verify: "", judge: "" },
          remember: true,
        }),
        "ezfc.keys": JSON.stringify({ llmKey: llm, searchKey: search }),
      });
    },
    [BASE, LLM_KEY, SEARCH_KEY],
  );
  await page.reload();
  return page;
}
async function configure(panel: Page) {
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("EZ-Factcheck server address").fill(BASE);
  await panel.getByRole("button", { name: "Save and allow" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await panel.getByLabel("Provider API key").fill(LLM_KEY);
  await panel.getByLabel(/Search API key/).fill(SEARCH_KEY);
  await panel.getByRole("button", { name: "Check", exact: true }).click();
}

test("first start asks for setup; settings and keys persist on this device, never in sync storage", async () => {
  const panel = await openPanel();
  await panel.evaluate(() => chrome.storage.local.clear());
  await panel.reload();
  await expect(panel.getByRole("heading", { name: "Set up first" })).toBeVisible();
  // Without server and key the check buttons do not exist.
  await expect(panel.getByRole("button", { name: "Check this page" })).toHaveCount(0);

  await panel.getByRole("button", { name: "Open settings" }).click();
  await panel.getByLabel("EZ-Factcheck server address").fill("http://check.example.org");
  await panel.getByRole("button", { name: "Save and allow" }).click();
  await expect(panel.getByRole("alert")).toContainText("https://");
  await panel.getByLabel("EZ-Factcheck server address").fill("https://user:pw@check.example.org");
  await panel.getByRole("button", { name: "Save and allow" }).click();
  await expect(panel.getByRole("alert")).toContainText("user name");

  await configure(panel);
  await expect(panel.getByRole("button", { name: "Check this page" })).toBeVisible();
  // Before any result the panel already says what the results are and are not.
  await expect(panel.getByRole("note").filter({ hasText: "without warranty" })).toBeVisible();
  // There is no "this tab only" choice: the extension always keeps keys on the device.
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(panel.getByLabel(/Remember my keys/)).toHaveCount(0);

  // Close and reopen: everything is still there.
  await panel.close();
  const again = await openPanel();
  await expect(again.getByRole("button", { name: "Check this page" })).toBeVisible();
  await again.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(again.getByRole("note").filter({ hasText: "without warranty" })).toBeVisible();
  await expect(again.getByLabel("Provider API key")).toHaveValue(LLM_KEY);
  await expect(again.getByLabel("EZ-Factcheck server address")).toHaveValue(BASE);

  const stored = await again.evaluate(async () => ({
    local: JSON.stringify(await chrome.storage.local.get(null)),
    sync: JSON.stringify(await chrome.storage.sync.get(null)),
    session: JSON.stringify(await chrome.storage.session.get(null)),
  }));
  expect(stored.local).toContain("ext0123456789abcdef");
  expect(stored.sync).toBe("{}");
  expect(stored.session).not.toContain("ext0123456789abcdef");
  await again.close();
});

test("settings code: export in the panel, import into a fresh panel", async () => {
  const panel = await openConfiguredPanel();
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByRole("button", { name: "Generate" }).click();
  const passphrase = await panel.getByLabel(/^Passphrase \(at least/).inputValue();
  await panel.getByRole("button", { name: "Create code" }).click();
  const code = await panel.getByLabel("Your code").inputValue();
  expect(code.startsWith("ezfc1.")).toBe(true);
  expect(code).not.toContain("ext0123456789abcdef");
  await panel.evaluate(() =>
    chrome.storage.local.set({ "ezfc.keys": JSON.stringify({ llmKey: "", searchKey: "" }) }),
  );
  await panel.reload();
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(panel.getByLabel("Provider API key")).toHaveValue("");
  await panel.getByLabel("Paste the code").fill(code);
  await panel.getByLabel("Passphrase", { exact: true }).fill(passphrase);
  await panel.getByRole("button", { name: "Import settings" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Imported." })).toBeVisible();
  await expect(panel.getByLabel("Provider API key")).toHaveValue(LLM_KEY);
  // And it was saved to the extension's own storage.
  const stored = await panel.evaluate(async () =>
    JSON.stringify(await chrome.storage.local.get("ezfc.keys")),
  );
  expect(stored).toContain("ext0123456789abcdef");
  await panel.close();
});

test("checks a whole article page: only the article's text goes in, not the navigation or ads", async () => {
  const article = await context.newPage();
  await article.goto(`${BASE}/fixture/article`);
  const panel = await openConfiguredPanel();
  await panel.getByRole("button", { name: "Check this page" }).click();
  await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(panel.getByText("Arbeitsmarkt: Zahlen und Streit").first()).toBeVisible();
  // The result carries the full disclaimer, in the language of the checked text (German here).
  const notice = panel.getByRole("region", { name: /Bitte lesen/ });
  await expect(notice).toContainText("eigenen API-Schlüsseln");
  await expect(notice).toContainText("keine Haftung");
  await expect(notice).toContainText("kein Wahrheitsorakel");
  await expect(panel.getByText(`${BASE}/fixture/article`)).toBeVisible();
  const originalText = await panel.getByRole("region", { name: /Originaltext/ }).innerText();
  expect(originalText).toContain("Die Arbeitslosenquote lag 2023");
  for (const noise of ["Anmelden", "Anzeige", "Cookie-Einstellungen"])
    expect(originalText).not.toContain(noise);
  await panel.close();
  await article.close();
});

test("notes about what was checked follow the result's language (a long page, German text)", async () => {
  const article = await context.newPage();
  await article.goto(`${BASE}/fixture/long`);
  const panel = await openConfiguredPanel(); // the panel starts in English
  await panel.getByRole("button", { name: "Check this page" }).click();
  await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  // The note was created while the panel was still English; it must be German now, not frozen.
  await expect(
    panel.getByText("Die Seite ist lang: Nur der erste Teil wurde geprüft."),
  ).toBeVisible();
  await expect(panel.getByText("The page is long")).toHaveCount(0);
  await panel.close();
  await article.close();
});

test("a selection sent from the right-click menu is checked (the job hand-over)", async () => {
  const panel = await openConfiguredPanel();
  await panel.evaluate(() =>
    chrome.storage.session.set({
      "ezfc.job": {
        id: "t1",
        text: "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent. Das ist eine Katastrophe für unser Land.",
        at: Date.now(),
        pageUrl: "https://x.example/tweet",
      },
    }),
  );
  await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(panel.getByText("https://x.example/tweet")).toBeVisible();
  // The job is consumed: reopening does not run it again.
  const left = await panel.evaluate(async () =>
    JSON.stringify(await chrome.storage.session.get("ezfc.job")),
  );
  expect(left).toBe("{}");
  await panel.close();
});

test("selected text on a page, read through the button", async () => {
  const article = await context.newPage();
  await article.goto(`${BASE}/fixture/article`);
  await article.evaluate(() => {
    const p = document.querySelector("article p:nth-of-type(1)");
    const r = document.createRange();
    r.selectNodeContents(p as Node);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  });
  const panel = await openConfiguredPanel();
  const selectButton = panel.getByRole("button", {
    name: /Check selected text|Markierten Text prüfen/,
  });
  await selectButton.click();
  await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  // Nothing selected: a clear message, no request.
  await article.evaluate(() => getSelection()?.removeAllRanges());
  await selectButton.click(); // the panel is German now: the checked text was German
  await expect(panel.getByRole("alert")).toContainText(/Nothing is selected|nichts markiert/);
  await panel.close();
  await article.close();
});

test("a screenshot of the visible tab is read and checked", async () => {
  const article = await context.newPage();
  await article.goto(`${BASE}/fixture/article`);
  const panel = await openConfiguredPanel();
  await article.bringToFront(); // the tab to capture must be the visible one
  await panel.getByRole("button", { name: "Check a screenshot of the tab" }).dispatchEvent("click");
  await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    panel.getByText(/Screenshot of the visible tab|Screenshot des sichtbaren Tabs/),
  ).toBeVisible();
  await panel.close();
  await article.close();
});

test("a page the extension may not read gives a clear message", async () => {
  const internal = await context.newPage();
  await internal.goto("chrome://version");
  const panel = await openConfiguredPanel();
  await panel.getByRole("button", { name: "Check this page" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await panel.close();
  await internal.close();
});

for (const scheme of ["light", "dark"] as const)
  test(`the panel has no accessibility violations (${scheme})`, async () => {
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: scheme });
    const scan = async (where: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
        .analyze();
      expect(
        violations.map(
          (v) =>
            `${v.id}: ${v.nodes
              .slice(0, 2)
              .map((n) => n.html.slice(0, 90))
              .join(" | ")}`,
        ),
        where,
      ).toEqual([]);
    };
    await page.goto(panelUrl());
    await page.evaluate(() => chrome.storage.local.clear());
    await page.reload();
    await expect(page.getByRole("heading", { name: "Set up first" })).toBeVisible();
    await scan("setup");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await scan("settings");

    const article = await context.newPage();
    await article.goto(`${BASE}/fixture/article`);
    const panel = await openConfiguredPanel();
    await panel.emulateMedia({ colorScheme: scheme });
    await panel.getByRole("button", { name: "Check this page" }).click();
    await expect(panel.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
      timeout: 30_000,
    });
    const { violations } = await new AxeBuilder({ page: panel })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      violations.map((v) => v.id),
      "result",
    ).toEqual([]);
    await page.close();
    await panel.close();
    await article.close();
  });
