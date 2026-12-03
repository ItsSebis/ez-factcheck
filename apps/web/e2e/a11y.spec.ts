import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TEXT =
  "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent. Das ist eine Katastrophe für unser Land.";

async function expectNoViolations(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  const summary = violations.map(
    (v) =>
      `${v.id}: ${v.nodes
        .slice(0, 2)
        .map((n) => n.html.slice(0, 100))
        .join(" | ")}`,
  );
  expect(summary, where).toEqual([]);
}

for (const scheme of ["light", "dark"] as const)
  for (const vp of [
    { name: "desktop", width: 1280, height: 900 },
    { name: "phone", width: 360, height: 740 },
  ])
    test(`no accessibility violations: ${scheme}, ${vp.name}`, async ({ browser }) => {
      const ctx = await browser.newContext({
        colorScheme: scheme,
        viewport: { width: vp.width, height: vp.height },
        locale: "en-US",
      });
      const page = await ctx.newPage();
      await page.goto("/");
      await expectNoViolations(page, "start page without a key");
      await page.goto("/#/about");
      await expectNoViolations(page, "about page");
      await page.goto("/#/legal");
      await page.getByRole("heading", { name: "Imprint (Impressum)" }).waitFor();
      await expectNoViolations(page, "legal page");
      await page.goto("/#/settings");
      await page.getByLabel("Provider API key").fill("sk-or-v1-e2e0123456789abcdef0123456789");
      await page.getByLabel(/Search API key/).fill("tvly-e2e0123456789abcdefghijklmn");
      await expectNoViolations(page, "settings page");
      await page.getByRole("link", { name: "Check a text" }).click();
      await page.getByRole("tab", { name: "Link" }).click();
      await expectNoViolations(page, "check page, link tab");
      await page.getByRole("tab", { name: "Text" }).click();
      await page.getByLabel("Text to check").fill(TEXT);
      await page.getByRole("button", { name: "Check", exact: true }).click();
      await page.getByRole("heading", { name: /Tatsachenaussagen/ }).waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Teilen-Link erstellen" }).click();
      const link = await page.getByLabel("Dein Teilen-Link").inputValue();
      await expectNoViolations(page, "result with share link");
      await page.goto(link);
      await page.getByText(/Ein geteiltes Ergebnis vom/).waitFor();
      await expectNoViolations(page, "shared result page");
      // The samples page switches the interface language to that of the sample, so it goes last.
      await page.goto("/#/samples");
      await expectNoViolations(page, "samples page");
      await ctx.close();
    });
