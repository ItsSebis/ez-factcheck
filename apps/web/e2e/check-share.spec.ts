import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const TEXT =
  "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent. Das ist eine Katastrophe für unser Land.";

test("settings, check, export, share, open the link elsewhere, delete it", async ({
  page,
  browser,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // The server sends a strict Content-Security-Policy: nothing in the app may break it.
  const violations: string[] = [];
  page.on("console", (m) => /content security policy/i.test(m.text()) && violations.push(m.text()));
  await page.goto("/");

  // No key yet: the tool says so instead of failing later.
  await expect(page.getByRole("heading", { name: "Add your key to start" })).toBeVisible();
  await page.getByRole("link", { name: "Open settings" }).click();
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByLabel(/Search API key/).fill("tvly-e2e0123456789abcdefghijklmn");

  // Check a text.
  await page.getByRole("link", { name: "Check a text" }).click();
  await page.getByLabel("Text to check").fill(TEXT);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  // The page switches to the language of the checked text: German from here on.
  await expect(page.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("listitem").filter({ hasText: "Bestätigt durch destatis.de" }).first(),
  ).toContainText("Wahr");
  await expect(page.getByRole("heading", { name: /^Meinungen/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /was es nicht kann/ })).toBeVisible();
  // The disclaimer is on the result itself, before the first verdict, and in the checked text's language.
  const notice = page.getByRole("region", { name: /Bitte lesen/ });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("eigenen API-Schlüsseln");
  await expect(notice).toContainText("keine Haftung");
  await expect(notice).toContainText("kein Wahrheitsorakel");
  const [noticeY, factsY] = await Promise.all([
    notice.evaluate((e) => e.getBoundingClientRect().top + scrollY),
    page
      .getByRole("heading", { name: /Tatsachenaussagen/ })
      .evaluate((e) => e.getBoundingClientRect().top + scrollY),
  ]);
  expect(noticeY).toBeLessThan(factsY);

  // Markdown, JSON and the image card.
  await page.getByRole("button", { name: "Als Markdown kopieren" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Kopiert." })).toBeVisible();
  const md = await page.evaluate(() => navigator.clipboard.readText());
  expect(md).toContain("# EZ-Factcheck");
  expect(md).toContain("destatis.de");

  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "JSON herunterladen" }).click(),
  ]);
  expect(json.suggestedFilename()).toMatch(/^ez-factcheck-\d{4}-\d{2}-\d{2}\.json$/);
  const parsed = JSON.parse(await readFile((await json.path()) ?? "", "utf8")) as {
    claims: unknown[];
  };
  expect(parsed.claims).toHaveLength(1);

  const [dbg] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Debug-Bericht herunterladen" }).click(),
  ]);
  expect(dbg.suggestedFilename()).toMatch(/-debug\.json$/);
  const report = JSON.parse(await readFile((await dbg.path()) ?? "", "utf8")) as {
    format: string;
    segmentation: { claims: number } | null;
    claims: { search: { query: string } | null }[];
  };
  expect(report.format).toBe("ez-factcheck-debug-report/1");
  expect(report.segmentation?.claims).toBe(1);
  expect(report.claims[0]?.search?.query).toBeTruthy();

  const [png] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Bildkarte herunterladen" }).click(),
  ]);
  const bytes = await readFile((await png.path()) ?? "");
  expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(bytes.length).toBeGreaterThan(5_000);

  // Share link: the privacy note comes first.
  await expect(page.getByText(/einschließlich des geprüften Textes/)).toBeVisible();
  await page.getByRole("button", { name: "Teilen-Link erstellen" }).click();
  const link = await page.getByLabel("Dein Teilen-Link").inputValue();
  expect(link).toMatch(/#\/r\/[A-Za-z0-9_-]{22}$/);

  // A visitor with no keys and no cookies opens the link.
  const visitor = await browser.newContext({ locale: "en-US" });
  const other = await visitor.newPage();
  await other.goto(link);
  await expect(other.getByText(/Ein geteiltes Ergebnis vom/)).toBeVisible();
  await expect(other.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible();
  await expect(other.getByText("Die Arbeitslosenquote lag 2023").first()).toBeVisible();
  expect(
    await other.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain("sk-or");

  // Print view: only the result, no navigation, forms or buttons, and link targets are written out.
  await other.emulateMedia({ media: "print" });
  await expect(other.getByRole("navigation")).toBeHidden();
  await expect(other.getByRole("button", { name: "Drucken" })).toBeHidden();
  await expect(other.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible();
  const printedLink = await other
    .getByRole("link", { name: "Arbeitsmarkt" })
    .evaluate((el) => getComputedStyle(el, "::after").content);
  expect(printedLink).toContain("https://www.destatis.de/");
  // Chrome shows collapsed sections in print through CSS...
  await expect(other.getByText("Verglichen womit?")).toBeVisible();
  const pdf = await other.pdf();
  expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  await other.emulateMedia({ media: "screen" });
  // ...and other browsers get them opened by the print events, then closed again.
  const question = other.getByText("Verglichen womit?");
  await expect(question).toBeHidden();
  await other.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(question).toBeVisible();
  await other.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(question).toBeHidden();

  expect(violations).toEqual([]);

  // Delete it; the visitor now gets a clear message.
  await page.getByRole("button", { name: "Link jetzt löschen" }).click();
  await expect(page.getByText("Der Link wurde gelöscht.")).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { name: "This link does not work" })).toBeVisible();
  await visitor.close();
});

test("About page states the limits, in both languages", async ({ page }) => {
  await page.goto("/#/limits");
  await expect(page.getByRole("heading", { name: "Limits" })).toBeVisible();
  await expect(page.getByText(/not a truth oracle/).first()).toBeVisible();
  await page.getByRole("button", { name: "de", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Grenzen" })).toBeVisible();
});

test("the disclaimer is on the landing page, settings, About and the legal page, in both languages", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("note").filter({ hasText: "Not a truth oracle" })).toBeVisible();
  await page.goto("/#/settings");
  await expect(page.getByRole("note").filter({ hasText: "without warranty" })).toBeVisible();
  await page.goto("/#/about");
  await expect(page.getByRole("heading", { name: "Responsibility and disclaimer" })).toBeVisible();
  await expect(page.getByText(/no responsibility or liability/)).toBeVisible();
  await page.goto("/#/legal");
  await expect(
    page.getByRole("heading", { name: /Disclaimer \(Haftungsausschluss\)/ }),
  ).toBeVisible();
  await expect(page.getByText(/no responsibility or liability/)).toBeVisible();
  await page.getByRole("button", { name: "de", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Haftungsausschluss/ })).toBeVisible();
  await expect(page.getByText(/keine Verantwortung und keine Haftung/)).toBeVisible();
  await page.goto("/#/about");
  await expect(
    page.getByRole("heading", { name: "Verantwortung und Haftungsausschluss" }),
  ).toBeVisible();
});

test("a screenshot is picked, read and checked", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByLabel(/Search API key/).fill("tvly-e2e0123456789abcdefghijklmn");
  await page.getByRole("link", { name: "Check a text" }).click();
  await page.getByRole("tab", { name: "Screenshot" }).click();

  // A file that is not an image is refused in the browser, before anything is sent.
  const sent: string[] = [];
  page.on("request", (r) => r.url().includes("/api/check") && sent.push(r.url()));
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not an image"),
  });
  await expect(page.getByRole("alert")).toContainText("file type");
  expect(sent).toEqual([]);

  // A real screenshot: preview, upload, source card, result.
  await page
    .locator('input[type="file"]')
    .setInputFiles("../../evals/samples/screenshots/01-de-post-arbeitslosigkeit.png");
  await expect(page.getByAltText("The screenshot to check")).toBeVisible();
  const request = page.waitForRequest((r) => r.url().includes("/api/check"));
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const body = (await request).postDataJSON() as {
    image: { dataBase64: string; mimeType: string };
  };
  expect(body.image.mimeType).toMatch(/^image\//);
  expect(body.image.dataBase64.length).toBeGreaterThan(1000);
  await expect(page.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Erika Beispiel").first()).toBeVisible();
});

test("a source nobody listed is suggested, assessed and turned into a draft entry; never cited", async ({
  page,
}) => {
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByLabel(/Search API key/).fill("tvly-e2e0123456789abcdefghijklmn");
  await page.getByRole("link", { name: "Check a text" }).click();
  await page.getByLabel("Text to check").fill("Das Verfahren KEINE-QUELLE wurde 2019 eingeführt.");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Tatsachenaussagen/ })).toBeVisible({
    timeout: 30_000,
  });
  // The claim is not checkable with listed sources: no verdict, no source cited.
  await expect(page.getByRole("button", { name: /^Wahr|^Falsch/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Beispiel-Nachrichten" })).toHaveCount(0);

  // Admin: wrong token first.
  await page.goto("/#/admin");
  await page.getByRole("button", { name: "en", exact: true }).click(); // the check switched to German
  await page.getByLabel("Admin token").fill("wrong-token-wrong-token");
  await page.getByRole("button", { name: "Load suggestions" }).click();
  await expect(page.getByRole("alert")).toContainText("The token is wrong");

  await page.getByLabel("Admin token").fill("e2e-admin-token-0123456789");
  await page.getByRole("button", { name: "Load suggestions" }).click();
  await expect(page.getByRole("heading", { name: "news.example" })).toBeVisible();
  await expect(page.getByText("seen in 1 check")).toBeVisible();

  await page.getByRole("button", { name: "Assess with my key" }).click();
  await expect(page.getByText("Assessment: a hint for you")).toBeVisible();
  await expect(page.getByText("gehört zu 100 Prozent der Stiftung Beispiel")).toBeVisible();

  await page.getByRole("button", { name: "Accept …" }).click();
  await page
    .getByLabel(/^Rationale/)
    .fill("Established news outlet with a published corrections policy.");
  await page.getByRole("button", { name: "Create source entry" }).click();
  const yaml = await page.getByLabel(/Draft entry for the sources list/).inputValue();
  expect(yaml).toContain("domain: news.example");
  expect(yaml).toContain("tier: 2");
  await expect(page.getByText("accepted (draft made)")).toBeVisible();

  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "best-practice"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("legal page: placeholders and a warning until the operator fills in the details", async ({
  page,
}) => {
  await page.goto("/#/legal");
  await expect(page.getByRole("alert")).toContainText("has not entered their details yet");
  await expect(page.getByText("[Name des Betreibers / operator name]").first()).toBeVisible();
  // Every page links to it.
  await page.goto("/#/about");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Imprint & privacy" }),
  ).toBeVisible();
});

test("legal page: shows the operator's details, mail link only for a plain address", async ({
  page,
}) => {
  await page.route("**/api/legal", (route) =>
    route.fulfill({
      json: {
        configured: true,
        operatorName: "Erika Beispiel",
        street: "Musterweg 1",
        postalCode: "12345",
        city: "Musterstadt",
        country: "Deutschland",
        email: "erika@example.org",
        hosting: "own server in Germany",
        privacyEmail: "x@example.org?cc=evil@example.org",
      },
    }),
  );
  await page.goto("/#/legal");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("Erika Beispiel").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "erika@example.org" })).toHaveAttribute(
    "href",
    "mailto:erika@example.org",
  );
  await expect(page.getByText(/own server in Germany/)).toBeVisible();
  // The odd privacy address is text, not a link.
  await expect(page.locator('a[href^="mailto:x@"]')).toHaveCount(0);
});

test("settings move to a fresh browser through an encrypted code; wrong passphrase fails; nothing leaves the page", async ({
  page,
  browser,
}) => {
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-move0123456789abcdef0123456789");
  await page.getByLabel(/Search API key/).fill("tvly-move0123456789abcdefghijklmn");

  // Too short is refused; the generator makes a usable one.
  await page.getByLabel(/^Passphrase \(at least/).fill("short");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByRole("alert")).toContainText("at least 12");
  await page.getByRole("button", { name: "Generate" }).click();
  const passphrase = await page.getByLabel(/^Passphrase \(at least/).inputValue();
  expect(passphrase).toMatch(/^([A-Z0-9]{5}-){4}[A-Z0-9]{5}$/);
  await page.getByRole("button", { name: "Create code" }).click();
  const code = await page.getByLabel("Your code").inputValue();
  expect(code.startsWith("ezfc1.")).toBe(true);
  expect(code).not.toContain("move0123456789");

  // The same code can be saved as a file.
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save as file" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("ez-factcheck-settings.txt");
  const saved = await file.path();
  expect((await readFile(saved, "utf8")).trim()).toBe(code);

  // axe on the settings page with the code showing.
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "best-practice"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  // A different browser profile: nothing there yet.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/#/settings");
  await expect(other.getByLabel("Provider API key")).toHaveValue("");
  await other.getByLabel("Paste the code").fill(code);
  await other.getByLabel("Passphrase", { exact: true }).fill("not the right one at all");
  await other.getByRole("button", { name: "Import settings" }).click();
  await expect(other.getByRole("alert")).toContainText("wrong, or the code is damaged");
  await expect(other.getByLabel("Provider API key")).toHaveValue("");
  await other.getByLabel("Passphrase", { exact: true }).fill(passphrase);
  await other.getByRole("button", { name: "Import settings" }).click();
  await expect(other.getByRole("status").filter({ hasText: "Imported." })).toBeVisible();
  await expect(other.getByLabel("Provider API key")).toHaveValue(
    "sk-or-v1-move0123456789abcdef0123456789",
  );
  await expect(other.getByLabel(/Search API key/)).toHaveValue("tvly-move0123456789abcdefghijklmn");
  // The keys came with the code, not through the server: no request carried the code or a key.
  expect(sent.filter((r) => /ezfc1\.|move0123456789/.test(r))).toEqual([]);
  await other.context().close();
});

test("search provider Brave: chosen in settings, announced to the server, and a check works through it", async ({
  page,
}) => {
  const searchProviders: string[] = [];
  page.on("request", (r) => {
    const h = r.headers()["x-search-provider"];
    if (h && r.url().includes("/api/")) searchProviders.push(h);
  });
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await expect(page.getByLabel("Search provider")).toHaveValue("tavily");
  await page.getByLabel("Search provider").selectOption("brave");
  await expect(page.getByText(/asks for a credit card/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Get a Brave Search key" })).toBeVisible();
  await page.getByLabel(/Search API key/).fill("BSAe2e0123456789abcdefghijklmnopqr");
  await page.getByRole("button", { name: "Test key" }).click();
  await expect(page.getByText(/Brave Search/).last()).toBeVisible();
  await expect(page.getByText("All good.")).toBeVisible();

  await page.getByRole("link", { name: "Check a text" }).click();
  await page.getByLabel("Text to check").fill(TEXT);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Bestätigt durch destatis.de" }).first(),
  ).toContainText("Wahr", { timeout: 30_000 });
  expect(searchProviders.length).toBeGreaterThan(0);
  expect(new Set(searchProviders)).toEqual(new Set(["brave"]));
});

test("a server that cannot read links says so: the Link tab is off and a note explains it", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: {
        hostedMode: false,
        maxInputChars: 8000,
        urlInput: false,
        share: { enabled: true, maxTtlDays: 30, defaultTtlDays: 7 },
      },
    }),
  );
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByRole("link", { name: "Check a text" }).click();
  await expect(page.getByRole("tab", { name: "Link" })).toBeDisabled();
  await expect(page.getByText(/Link input is not available on this server/)).toBeVisible();
  await expect(page.getByRole("tab", { name: "Text" })).toBeEnabled();
});

test("the real test server offers the Link tab", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByRole("link", { name: "Check a text" }).click();
  await expect(page.getByRole("tab", { name: "Link" })).toBeEnabled();
});

test("search provider SearXNG: address and note, announced to the server, a check works, failed engines are reported", async ({
  page,
}) => {
  const sent: { provider: string; url: string }[] = [];
  page.on("request", (r) => {
    const h = r.headers();
    if (h["x-search-provider"] && r.url().includes("/api/check"))
      sent.push({ provider: h["x-search-provider"], url: h["x-search-url"] ?? "" });
  });
  await page.goto("/#/settings");
  await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
  await page.getByLabel("Search provider").selectOption("searxng");
  await expect(page.getByText(/SearXNG is free, but you run it/)).toBeVisible();
  await expect(page.getByText(/less reliable than a paid provider/)).toBeVisible();
  await expect(page.getByLabel("Access key for the instance (optional)")).toBeVisible();
  // No address yet: the check page says search is not set up.
  await page.getByRole("link", { name: "Check a text" }).click();
  await expect(page.getByText(/No search set up/)).toBeVisible();

  await page.goto("/#/settings");
  await page.getByLabel("SearXNG instance address").fill("https://search.example.org");
  await page.getByRole("button", { name: "Test key" }).click();
  await expect(page.getByText("All good.")).toBeVisible();
  await page.getByRole("link", { name: "Check a text" }).click();
  await expect(page.getByText(/No search set up/)).toHaveCount(0);
  await page.getByLabel("Text to check").fill(TEXT);
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Bestätigt durch destatis.de" }).first(),
  ).toContainText("Wahr", { timeout: 30_000 });
  expect(sent).toEqual([{ provider: "searxng", url: "https://search.example.org" }]);
  await expect(page.getByText(/Suchmaschinen hinter deiner SearXNG-Instanz/)).toHaveCount(0);

  // An instance whose engines did not all answer: the result says the search may be incomplete.
  await page.goto("/#/settings");
  await page.getByLabel("Adresse der SearXNG-Instanz").fill("https://flaky.example.org");
  await page.getByRole("link", { name: "Text prüfen" }).click();
  await page.getByLabel("Zu prüfender Text").fill(`${TEXT} FLAKY-SUCHE`);
  await page.getByRole("button", { name: "Prüfen", exact: true }).click();
  await expect(page.getByText(/Suchmaschinen hinter deiner SearXNG-Instanz/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/google \(CAPTCHA\)/)).toBeVisible();
});

test("a server without SearXNG support says so in settings and disables the choice", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: {
        hostedMode: false,
        maxInputChars: 8000,
        urlInput: false,
        searxng: { enabled: false, allowPrivate: false },
        share: { enabled: true, maxTtlDays: 30, defaultTtlDays: 7 },
      },
    }),
  );
  await page.goto("/#/settings");
  await expect(page.getByRole("option", { name: "SearXNG (self-hosted)" })).toBeDisabled();
});
