import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { passRobotCheck, FakeBackend, useFakeBackend } from "./fake-backend";

// Google Analytics (src/lib/analytics.ts): on the live address only, never in the admin, and never with a
// customer's details. The live address is played by the test server; nothing reaches Google or the real site.

const LIVE = "https://karwanehasnat.com";

async function asLiveSite(page: Page, baseURL: string) {
  const google: string[] = [];
  await page.route(`${LIVE}/**`, async (route) => {
    const url = route.request().url().replace(LIVE, baseURL);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  await page.route(/googletagmanager\.com|google-analytics\.com/, (route) => {
    google.push(route.request().url());
    return route.fulfill({ contentType: "text/javascript", body: "" });
  });
  return google;
}
const sent = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((a) =>
      Array.from(a),
    ),
  );

test("live address: visits, WhatsApp taps and enquiries are counted, without the customer's details", async ({
  page,
  context,
  baseURL,
}) => {
  await useFakeBackend(page, new FakeBackend());
  await context.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ body: "WhatsApp" }));
  // With the pop-up blocked, the page offers a WhatsApp link holding everything the customer typed.
  await page.addInitScript(() => {
    window.open = () => null;
  });
  const google = await asLiveSite(page, baseURL!);
  await page.goto(`${LIVE}/contact`);
  await expect.poll(() => google.length).toBe(1);
  expect(google[0]).toContain("id=G-");
  await page.locator('[name="name"]').fill("Zubaida Testwali");
  await page.locator('[name="phone"]').fill("0300-1234567");
  await page.locator('[name="package"]').selectOption({ index: 1 });
  await page.locator('[name="month"]').fill("2027-01");
  await passRobotCheck(page);
  await page.locator('form button[type="submit"]').click();
  await expect.poll(async () => JSON.stringify(await sent(page))).toContain("generate_lead");
  const link = page.getByTestId("enquiry-status").locator('a[href*="Zubaida"]');
  await link.click();
  await expect.poll(async () => JSON.stringify(await sent(page))).toContain("whatsapp_click");
  expect(JSON.stringify(await sent(page))).not.toMatch(/Zubaida|1234567|wa\.me/);
  expect(google).toHaveLength(1);
});

test("the admin, and any address but the live one, load no analytics", async ({
  page,
  baseURL,
}) => {
  await useFakeBackend(page, new FakeBackend());
  const google = await asLiveSite(page, baseURL!);
  await page.goto(`${LIVE}/admin`);
  await page.waitForLoadState("networkidle");
  await page.goto("/packages");
  await page.waitForLoadState("networkidle");
  expect(google).toEqual([]);
  expect(await sent(page)).toEqual([]);
});
