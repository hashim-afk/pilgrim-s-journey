import { FakeBackend, useFakeBackend as withFakeBackend } from "./fake-backend";
import { expect, test } from "./test";

test("a visitor opens a hotel, looks through its photos and goes back to the same city", async ({ page }) => {
  const be = new FakeBackend();
  be.db.site_hotels!.push({ ...be.db.site_hotels![1]!, id: "sh9", name: "RUA TAIBA", city: "madina", distance_m: 200, shuttle: false });
  await withFakeBackend(page, be);
  // Clicked too early, the link is a plain page load, which the server can't answer here (it has no fake backend).
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Hotels" }).click();
  await expect(page.getByRole("link", { name: "Qila Ajyad" })).toBeVisible();
  await page.getByRole("tab", { name: "Madinah Hotels" }).click();
  await expect(page.getByRole("link", { name: "Qila Ajyad" })).toHaveCount(0);
  await page.getByRole("link", { name: "Rua Taiba" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Rua Taiba" })).toBeVisible();
  await expect(page.getByText("About 200 m from Haram")).toBeVisible();
  const ask = page.getByRole("complementary").getByRole("link", { name: "Ask on WhatsApp" });
  expect(decodeURIComponent((await ask.getAttribute("href"))!)).toContain("Rua Taiba in Madinah");

  await page.getByRole("button", { name: "All 9 photos" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog")).toContainText("2 of 9");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "All 9 photos" })).toBeFocused();

  await page.getByRole("link", { name: "All Madinah hotels" }).click();
  await expect(page.getByRole("tab", { name: "Madinah Hotels" })).toHaveAttribute("aria-selected", "true");
});

test("hotel pages work in Urdu and never scroll sideways", async ({ page }) => {
  await withFakeBackend(page, new FakeBackend());
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ["/hotels/qila-ajyad", "/ur/hotels/qila-ajyad", "/ur/hotels"]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
  await page.goto("/ur/hotels/qila-ajyad");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("قلعہ اجیاد");
});
