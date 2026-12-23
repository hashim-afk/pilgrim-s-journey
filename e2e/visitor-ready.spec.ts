import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// What a visitor sees before the agency's photos and prices are in: nothing cut off, no empty sections.

for (const width of [320, 390]) {
  test(`nothing is cut off at the side of a ${width}px phone, in English and Urdu`, async ({
    page,
  }) => {
    await useFakeBackend(page, new FakeBackend());
    await page.setViewportSize({ width, height: 800 });
    const cut: string[] = [];
    for (const path of ["/", "/packages", "/contact", "/hotels", "/umrah-rawalpindi-islamabad"]) {
      for (const url of [path, path === "/" ? "/ur" : `/ur${path}`]) {
        await page.goto(url);
        await page.waitForLoadState("networkidle");
        // The page hides sideways overflow, so its scroll width can't show this: measure the boxes themselves.
        const n = await page.evaluate(
          () =>
            [...document.querySelectorAll("main *, footer *")].filter((el) => {
              if (el.closest("svg, .sr-only")) return false;
              const r = el.getBoundingClientRect();
              return r.width > 1 && r.height > 1 && (r.right > innerWidth + 1 || r.left < -1);
            }).length,
        );
        if (n) cut.push(`${url}: ${n}`);
      }
    }
    expect(cut).toEqual([]);
  });
}

test("without group photos, the gallery isn't linked and About has no empty photo section", async ({
  page,
}) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/about");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Hotels" })).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Gallery" })).toHaveCount(0);
  await expect(page.getByText("will be added soon")).toHaveCount(0);
});

test("without saved rates, the packages page leaves the cost estimator out", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/packages");
  await expect(page.getByRole("heading", { name: "Umrah packages from Pakistan" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Umrah cost estimator" })).toHaveCount(0);
  await expect(page.locator("#estimator")).toHaveCount(0);
});

test("a wrong address is explained in English and Urdu, with a way back and WhatsApp", async ({
  page,
}) => {
  await useFakeBackend(page, new FakeBackend());
  const res = await page.goto("/no-such-page");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("صفحہ نہیں ملا")).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: "WhatsApp" })).toBeVisible();
  await page.locator("main").getByRole("link", { name: /^Home/ }).click();
  await expect(page).toHaveURL(/\/$/);
});
