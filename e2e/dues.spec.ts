import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Payments due: who owes money and when, against the fake backend (never the live database).

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA");
const ticket = (id: string, name: string, travel: string | null) => ({
  id, customer_name: name, customer_phone: "0300-1112223", tickets: 1, purchase_date: day(-20), flight_from: "ISB", flight_to: "JED",
  travel_date: travel, sell_price: 200000, total_sell: 200000, buy_price: 180000, total_buy: 180000, agency: "", agency_id: null, invoice_id: null,
  notes: "", created_at: "", trip_type: "oneway", stops: [], return_date: null, return_stops: [], return_from: "", return_to: "",
});

test("late, due soon and undated balances are listed, and a ticket opens from the list", async ({ page }) => {
  const be = new FakeBackend();
  be.db.tickets!.push(ticket("t1", "Late Flyer", day(-3)) as never, ticket("t2", "Soon Flyer", day(4)) as never, ticket("t3", "Undated Flyer", null) as never, ticket("t4", "Paid Flyer", day(4)) as never);
  be.db.ticket_payments!.push(
    { id: "p1", ticket_id: "t1", paid_on: day(-10), amount: 50000, method: "cash", note: "", created_at: "" } as never,
    { id: "p2", ticket_id: "t4", paid_on: day(-10), amount: 200000, method: "cash", note: "", created_at: "" } as never,
  );
  await useFakeBackend(page, be);
  await page.goto("/admin#dues");
  await expect(page.getByRole("heading", { name: "Payments due" })).toBeVisible();
  const row = (name: string) => page.locator("#admin-main li").filter({ hasText: name });
  await expect(row("Late Flyer")).toContainText("travelled 3 days ago");
  await expect(row("Late Flyer")).toContainText("PKR 150,000");
  await expect(row("Soon Flyer")).toContainText("travels");
  await expect(row("Undated Flyer")).toContainText("no travel date");
  await expect(row("Paid Flyer")).toHaveCount(0);

  await page.getByRole("button", { name: /^Late \d/ }).click();
  await expect(row("Late Flyer")).toBeVisible();
  await expect(row("Soon Flyer")).toHaveCount(0);

  await page.getByRole("button", { name: /Late Flyer/ }).click();
  await expect(page).toHaveURL(/#tickets\/t1$/);
});

test("the reminder for a ticket names the flight and the balance", async ({ page }) => {
  const be = new FakeBackend();
  be.db.tickets!.push(ticket("t1", "Late Flyer", day(-3)) as never);
  await useFakeBackend(page, be);
  await page.addInitScript(() => { window.open = ((u: string) => { (window as unknown as { opened: string }).opened = u; return null; }) as typeof window.open; });
  await page.goto("/admin#dues");
  await page.locator("#admin-main li").filter({ hasText: "Late Flyer" }).getByRole("button", { name: /Send reminder/ }).click();
  await page.getByRole("menuitem").first().click();
  const url = decodeURIComponent(await page.evaluate(() => (window as unknown as { opened: string }).opened));
  expect(url).toContain("air tickets (ISB → JED)");
  expect(url).toContain("PKR 200,000");
});
