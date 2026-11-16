import type { Page } from "@playwright/test";
import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Final polish (16 Nov): the remaining eight checks show their message at the field (D3), and leaving an invoice,
// ticket, agency or quote form with changes that are not saved asks first. Fake backend only.
const FIRST = { timeout: 30_000 };

/** The field with this id shows this message beside it, is marked invalid and has the focus. */
async function expectFieldError(page: Page, id: string, message: string) {
  const field = page.locator(`#${id}`);
  await expect(page.locator(`#${id}-err`)).toHaveText(message);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAttribute("aria-describedby", `${id}-err`);
  await expect(field).toBeFocused();
}

/** Counts the requests that would change data (anything but reads). */
function watchWrites(page: Page) {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD" && /\/rest\/v1\//.test(r.url())) writes.push(`${r.method()} ${r.url()}`);
  });
  return writes;
}

const leaveDialog = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ hasText: "Leave without saving?" });

async function openAgencies(page: Page, be = new FakeBackend()) {
  await useFakeBackend(page, be);
  await page.goto("/admin#agency");
  await expect(page.locator("#admin-main h1")).toHaveText("Agencies", FIRST);
  return be;
}

/* ---------------------------------------------------------------- field errors ---------------------------------- */

test("agency form: missing name, then a bad email, each shown at its field with focus; nothing is sent", async ({ page }) => {
  await openAgencies(page);
  const writes = watchWrites(page);
  await page.getByRole("button", { name: "Add agency" }).first().click();
  await page.getByRole("button", { name: "Save agency" }).click();
  await expectFieldError(page, "ag-name", "Please enter the agency name.");
  await page.locator("#ag-name").fill("Test Agency (polish)");
  await expect(page.locator("#ag-name-err")).toHaveCount(0); // typing clears it
  await page.locator("#ag-email").fill("not-an-email");
  await page.getByRole("button", { name: "Save agency" }).click();
  await expectFieldError(page, "ag-email", "Please enter a valid email address.");
  expect(writes).toHaveLength(0);
});

test("add amount due: missing description, then missing amount, each shown at its field with focus", async ({ page }) => {
  await openAgencies(page);
  await page.getByText("Al-Noor Hotels & Visa").first().click();
  const writes = watchWrites(page);
  await page.getByRole("button", { name: "Add amount due" }).first().click();
  const saveBill = page.getByRole("button", { name: "Add amount due" }).last(); // the form's own button
  await saveBill.click();
  await expectFieldError(page, "bill-desc", "Please say what the amount is for.");
  await page.locator("#bill-desc").fill("Test visa fees (polish)");
  await saveBill.click();
  await expectFieldError(page, "bill-amount", "Please enter an amount above zero.");
  expect(writes).toHaveLength(0);
});

test("agency payment: Save waits for an agency (unchanged); no amount is shown at its field with focus", async ({ page }) => {
  await openAgencies(page);
  const writes = watchWrites(page);
  await page.getByRole("button", { name: "Record payment" }).first().click();
  const agency = page.locator("#agpay-agency");
  const savePay = page.getByRole("button", { name: "Save payment" });
  // As before, Save payment stays off until an agency is chosen; the agency message is the safeguard behind it.
  await expect(agency).toHaveValue("");
  await expect(savePay).toBeDisabled();
  await agency.selectOption({ index: 1 }); // Al-Noor Hotels & Visa, first by name
  await savePay.click();
  await expectFieldError(page, "agpay-amount", "Please enter an amount above zero.");
  expect(writes).toHaveLength(0);
});

test("quote: saving with no price shows the message at the Makkah rate, with focus; nothing is sent", async ({ page }) => {
  const be = new FakeBackend();
  be.db.package_quotes = [];
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByRole("button", { name: "Save quote" })).toBeVisible(FIRST);
  const writes = watchWrites(page);
  await page.getByRole("button", { name: "Save quote" }).click();
  await expectFieldError(page, "pb-price", "Enter the hotel, visa and riyal rates first.");
  expect(writes).toHaveLength(0);
});

test("hotel rate: missing name shown at its field with focus; nothing is sent", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#builder");
  await page.getByRole("tab", { name: /^Hotel rates/ }).click(FIRST);
  const writes = watchWrites(page);
  await page.getByRole("button", { name: "Add hotel" }).click(); // the form is always open; this is its save button
  await expectFieldError(page, "hr-name", "Please enter the hotel name.");
  expect(writes).toHaveLength(0);
});

test("approve: no agency, then no customer name, each shown at its field with focus; nothing is recorded", async ({ page }) => {
  const be = new FakeBackend();
  const stay = (rate: number) => ({ hotel_id: null, hotel_name: "Test hotel", room_type: "quad", basis: "room", rate_sar: rate, nights: 5 });
  be.db.package_quotes!.push({
    id: "qp", quote_number: "KH-Q-2026-0077", title: "Test quote (polish)", customer_name: "", customer_phone: "",
    travellers: 2, inputs: { makkah: stay(400), madinah: stay(300), visa_sar: 500, riyal_rate: 75, ticket_pkr: 0, ticket_id: null },
    per_person_pkr: 300000, total_pkr: 600000, notes: "", created_at: "2026-11-01T10:00:00Z", status: "draft", ticket_mode: "none",
  });
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByText("KH-Q-2026-0077").first()).toBeVisible(FIRST);
  const writes = watchWrites(page);
  const rpc: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/rpc/")) rpc.push(r.url()); });
  await page.getByRole("button", { name: "Open" }).first().click();
  await page.getByRole("button", { name: "Customer approved" }).first().click();
  const panel = page.locator("#approve-panel");
  const agency = page.locator("#pa-agency");
  if ((await agency.inputValue()) !== "") await agency.selectOption("");
  await panel.getByRole("button", { name: "Approve and record" }).click();
  await expectFieldError(page, "pa-agency", "Please choose the agency.");
  await agency.selectOption({ label: "Al-Noor Hotels & Visa" });
  await panel.getByRole("button", { name: "Approve and record" }).click();
  await expectFieldError(page, "pa-customer", "Add the customer's name to the quote and save it first.");
  expect(rpc).toHaveLength(0);
  expect(writes).toHaveLength(0);
  expect(be.db.package_quotes!.find((q) => q.id === "qp")!.status).toBe("draft");
});

/* ---------------------------------------------------------------- unsaved changes ------------------------------- */

test("agency form: unchanged leaves freely; changed asks; Keep editing keeps the text; Leave discards without saving", async ({ page }) => {
  const be = await openAgencies(page);
  const before = be.db.agencies!.length;
  const writes = watchWrites(page);

  // Opened and untouched: leaving asks nothing.
  await page.getByRole("button", { name: "Add agency" }).first().click();
  await page.getByRole("button", { name: "Tickets" }).first().click();
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets");
  await expect(leaveDialog(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Agencies" }).first().click();
  await page.getByRole("button", { name: "Add agency" }).first().click();
  await page.locator("#ag-name").fill("Unsaved Agency (polish)");
  await page.getByRole("button", { name: "Tickets" }).first().click();
  const dlg = leaveDialog(page);
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await page.keyboard.press("Escape"); // Escape is the same as Keep editing
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tickets" }).first()).toBeFocused(); // focus goes back to what asked
  await expect(page.locator("#admin-main h1")).toHaveText("Agencies");
  await expect(page.locator("#ag-name")).toHaveValue("Unsaved Agency (polish)");

  await page.getByRole("button", { name: "Tickets" }).first().click();
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets");
  expect(be.db.agencies!.length).toBe(before); // nothing saved automatically
  expect(writes).toHaveLength(0);

  // Leaving afterwards asks nothing more.
  await page.getByRole("button", { name: "Agencies" }).first().click();
  await expect(page.locator("#admin-main h1")).toHaveText("Agencies");
  await expect(leaveDialog(page)).toHaveCount(0);
});

test("agency form: Save still saves, and afterwards leaving asks nothing", async ({ page }) => {
  const be = await openAgencies(page);
  const before = be.db.agencies!.length;
  await page.getByRole("button", { name: "Add agency" }).first().click();
  await page.locator("#ag-name").fill("Saved Agency (polish)");
  await page.getByRole("button", { name: "Save agency" }).click();
  await expect.poll(() => be.db.agencies!.length).toBe(before + 1);
  await page.getByRole("button", { name: "Tickets" }).first().click();
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets");
  await expect(leaveDialog(page)).toHaveCount(0);
});

test("ticket form: the back arrow and the browser Back both ask when changed; Close keeps its own behaviour", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#tickets");
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets", FIRST);
  const before = (be.db.tickets ?? []).length;

  await page.getByRole("button", { name: "Add ticket" }).first().click();
  await page.getByRole("textbox", { name: "Customer name" }).fill("Unsaved Traveller (polish)");
  await page.getByRole("button", { name: "Back" }).first().click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("textbox", { name: "Customer name" })).toHaveValue("Unsaved Traveller (polish)");

  // Browser Back from the form's section goes to the previous section only after asking.
  await page.goto("/admin#tickets"); // same hash: no navigation
  await page.evaluate(() => { location.hash = "#invoices"; });
  await expect(leaveDialog(page)).toBeVisible();
  await expect(page).toHaveURL(/#tickets$/);
  await leaveDialog(page).getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("textbox", { name: "Customer name" })).toHaveValue("Unsaved Traveller (polish)");

  await page.evaluate(() => { location.hash = "#invoices"; });
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/#invoices$/);
  await expect(page.locator("#admin-main h1")).toHaveText("Invoices");
  expect((be.db.tickets ?? []).length).toBe(before);
});

test("ticket form: Close is unchanged (closes without a second question)", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#tickets");
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets", FIRST);
  await page.getByRole("button", { name: "Add ticket" }).first().click();
  await page.getByRole("textbox", { name: "Customer name" }).fill("Closed Traveller (polish)");
  await page.getByRole("button", { name: "Close" }).first().click();
  await expect(leaveDialog(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Customer name" })).toHaveCount(0);
});

test("invoice: editing and changing a field asks before going back; untouched editing leaves freely", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#invoices");
  await page.getByText("Hamza Ali").first().click(FIRST);
  const saved = JSON.stringify(be.db.invoices);
  const editBtn = page.getByRole("button", { name: /^Edit/ }).first();

  await editBtn.click();
  await page.getByRole("button", { name: "Back" }).first().click();
  await expect(leaveDialog(page)).toHaveCount(0); // nothing changed

  await page.getByText("Hamza Ali").first().click();
  await editBtn.click();
  await page.locator("#inv-name").fill("Hamza Ali (changed, polish)");
  await page.getByRole("button", { name: "Back" }).first().click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole("button", { name: "Keep editing" }).click();
  await expect(page.locator("#inv-name")).toHaveValue("Hamza Ali (changed, polish)");

  await page.getByRole("button", { name: "Profit" }).first().click();
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.locator("#admin-main h1")).toHaveText(/^Profit/);
  expect(JSON.stringify(be.db.invoices)).toBe(saved); // not saved
});

test("quote: a new quote asks only after a change; opening another quote asks; Leave discards", async ({ page }) => {
  const be = new FakeBackend();
  be.db.package_quotes!.push({
    id: "qx", quote_number: "KH-Q-2026-0088", title: "Saved quote (polish)", customer_name: "Test Family", customer_phone: "",
    travellers: 2, inputs: {}, per_person_pkr: 100000, total_pkr: 200000, notes: "", created_at: "2026-11-01T10:00:00Z",
    status: "draft", ticket_mode: "none",
  });
  await useFakeBackend(page, be);
  await page.goto("/admin#builder");
  await expect(page.getByText("KH-Q-2026-0088").first()).toBeVisible(FIRST);
  const writes = watchWrites(page);

  // A new quote that is untouched: other sections open without a question.
  await page.getByRole("button", { name: "New package" }).first().click();
  await page.getByRole("button", { name: "Tickets" }).first().click();
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets");
  await expect(leaveDialog(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Package builder" }).first().click();
  await page.getByRole("button", { name: "New package" }).first().click();
  await page.getByRole("textbox", { name: /Customer name/ }).first().fill("Unsaved Customer (polish)");
  // Opening a saved quote would replace the form: asks first.
  await page.getByRole("tab", { name: /^Quotes/ }).click();
  await page.getByRole("button", { name: "Open" }).first().click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("tab", { name: /^New quote|^Editing/ }).first().click();
  await expect(page.getByRole("textbox", { name: /Customer name/ }).first()).toHaveValue("Unsaved Customer (polish)");

  await page.getByRole("button", { name: "Tickets" }).first().click();
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.locator("#admin-main h1")).toHaveText("Tickets");
  expect(writes).toHaveLength(0);
});

test("unsaved changes: reloading the page asks the browser to confirm", async ({ page }) => {
  await openAgencies(page);
  await page.getByRole("button", { name: "Add agency" }).first().click();
  await page.locator("#ag-name").fill("Unsaved Agency (reload)");
  // The browser's own "Leave site?" question is asked when the page's beforeunload handler cancels the event.
  const cancels = () => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  expect(await cancels()).toBe(true);
  await page.getByRole("button", { name: "Close" }).first().click(); // closing the form drops the unsaved state
  expect(await cancels()).toBe(false);
});

test("Urdu: the leave dialog and a field error are in Urdu", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.addInitScript(() => { try { localStorage.setItem("kh-admin-lang", "ur"); } catch { /* */ } });
  await page.goto("/admin#agency");
  await expect(page.locator("#admin-main h1")).toHaveText("ایجنسیاں", FIRST);
  await page.getByRole("button", { name: "ایجنسی شامل کریں" }).first().click();
  await page.getByRole("button", { name: "ایجنسی محفوظ کریں" }).click();
  await expectFieldError(page, "ag-name", "براہِ کرم ایجنسی کا نام لکھیں۔");
  await page.locator("#ag-name").fill("ٹیسٹ");
  await page.evaluate(() => { location.hash = "#tickets"; });
  await expect(page.getByText("محفوظ کیے بغیر چھوڑ دیں؟")).toBeVisible();
  await expect(page.getByRole("button", { name: "ترمیم جاری رکھیں" })).toBeFocused();
});

test("enquiry travel month reads as a month (December 2026 / دسمبر 2026), not 2026-12", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#enquiries");
  await expect(page.getByText(/5 people · December 2026/).first()).toBeVisible(FIRST);
  await page.getByText("Farah Qureshi").first().click();
  await expect(page.getByText("December 2026").last()).toBeVisible();
  await expect(page.getByText("2026-12")).toHaveCount(0);
  await page.getByRole("button", { name: "اردو" }).click();
  await expect(page.getByText(/دسمبر 2026/).first()).toBeVisible();
});
