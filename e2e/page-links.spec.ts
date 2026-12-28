import { expect, test } from "./test";

// The pages should lead to each other: a guide to the packages, a hotel to its packages, and so on, in both languages.
const wanted: Record<string, string[]> = {
  "/guides/umrah-visa-from-pakistan": ["/packages", "/hotels", "/contact", "/guides/umrah-packing-list", "/guides/umrah-step-by-step", "/guides/umrah-with-elderly-parents"],
  "/guides/umrah-with-elderly-parents": ["/packages", "/hotels", "/contact", "/guides/umrah-visa-from-pakistan", "/guides/umrah-packing-list", "/guides/umrah-step-by-step"],
  "/guides/umrah-packing-list": ["/packages", "/hotels", "/contact", "/guides/umrah-visa-from-pakistan", "/guides/umrah-step-by-step", "/guides/umrah-with-elderly-parents"],
  "/guides/umrah-step-by-step": ["/packages", "/hotels", "/contact", "/guides/umrah-visa-from-pakistan", "/guides/umrah-packing-list", "/guides/umrah-with-elderly-parents"],
  "/packages": ["/guides/umrah-visa-from-pakistan", "/guides/umrah-packing-list", "/guides/umrah-step-by-step"],
  "/": ["/umrah-rawalpindi-islamabad"],
  "/about": ["/umrah-rawalpindi-islamabad"],
  "/contact": ["/umrah-rawalpindi-islamabad"],
};

for (const prefix of ["", "/ur"]) {
  test(`pages lead to each other ${prefix || "/en"}`, async ({ page }) => {
    for (const [path, links] of Object.entries(wanted)) {
      await page.goto(`${prefix}${path}`);
      for (const link of links) await expect(page.locator(`main a[href="${prefix}${link}"]`).first(), `${path} → ${link}`).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test("guides name official sources, opened in a new tab", async ({ page }) => {
  await page.goto("/guides/umrah-packing-list");
  const link = page.locator('main a[href^="https://www.moh.gov.sa/"]');
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener");
});
