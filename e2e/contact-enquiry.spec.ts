import type { BrowserContext, Page, Route } from "@playwright/test";
import { en } from "../src/i18n/en";
import { ur } from "../src/i18n/ur";
import { expect, test } from "./test";
// Imported under another name: a Playwright helper, not a React hook (the hooks lint rule goes by the name).
import {
  captchaReady,
  TURNSTILE,
  FakeBackend,
  ORIGIN,
  useFakeBackend as routeToFakeBackend,
} from "./fake-backend";

// The public enquiry form (D8, 2026-10-21): the customer is told whether the enquiry was saved, refused or not
// confirmed; WhatsApp is only reported as opened when a window really opened; retries never create a second record.
// Fake backend only. A visitor, not signed in. WhatsApp itself is answered locally and never reached.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ENQUIRIES = `${ORIGIN}/functions/v1/submit-enquiry`;

async function visitor(
  page: Page,
  context: BrowserContext,
  be: FakeBackend,
  lang: "en" | "ur" = "en",
) {
  await routeToFakeBackend(page, be);
  // The helper also signs in as an admin; the contact form is used by visitors, so drop that session again.
  await page.addInitScript((l) => {
    localStorage.removeItem("kh-admin-auth");
    localStorage.setItem("kh-lang", l);
  }, lang);
  await context.route("https://wa.me/**", (r) => r.fulfill({ status: 200, body: "whatsapp" }));
  await page.goto("/contact");
  await page.waitForLoadState("networkidle");
}

async function fill(page: Page, name = "Bilal Ahmed", phone = "0300-1112223") {
  const f = page.locator("form").first();
  await f.locator('input[name="name"]').fill(name);
  await f.locator('input[name="phone"]').fill(phone);
  await f.locator('select[name="package"]').selectOption({ index: 1 });
  await f.locator('input[name="travellers"]').fill("3");
  await f.locator('input[name="month"]').fill("2027-01");
  await f.locator('textarea[name="message"]').fill("Elderly parents");
}

const submit = (page: Page) => page.locator('form button[type="submit"]');
const status = (page: Page) => page.getByTestId("enquiry-status");
/** Every enquiry insert the browser sent, with the id it carried. */
function recordInserts(page: Page) {
  const ids: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url() === ENQUIRIES)
      ids.push(String(JSON.parse(r.postData() ?? "{}").enquiry.id));
  });
  return ids;
}
/** Send the form and return the WhatsApp window once it has reached wa.me. */
async function sendAndGetWhatsApp(page: Page) {
  await captchaReady(page);
  const [popup] = await Promise.all([page.waitForEvent("popup"), submit(page).click()]);
  await popup.waitForURL(/^https:\/\/wa\.me\//);
  return popup;
}
async function expectFormKept(page: Page) {
  const f = page.locator("form").first();
  await expect(f.locator('input[name="name"]')).toHaveValue("Bilal Ahmed");
  await expect(f.locator('input[name="phone"]')).toHaveValue("0300-1112223");
  await expect(f.locator('input[name="month"]')).toHaveValue("2027-01");
  await expect(f.locator('textarea[name="message"]')).toHaveValue("Elderly parents");
}
async function expectDirectContact(page: Page) {
  const wa = status(page).getByRole("link", { name: en.contact.openWhatsapp });
  await expect(wa).toHaveAttribute("href", /^https:\/\/wa\.me\/923154488600\?text=.*Bilal%20Ahmed/);
  await expect(status(page).getByRole("link", { name: /Call 051-4853348/ })).toHaveAttribute(
    "href",
    "tel:0514853348",
  );
}

test("saved: the customer is told it was received, WhatsApp opened with every field, one record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  await fill(page, "  Bilal Ahmed  ", " 0300-1112223 ");
  const wa = await sendAndGetWhatsApp(page);
  const text = decodeURIComponent(wa.url());
  for (const part of [
    "Name: Bilal Ahmed",
    "Phone/WhatsApp: 0300-1112223",
    "Package: ",
    "Travellers: 3",
    "Preferred month: 2027-01",
    "Message: Elderly parents",
  ])
    expect(text).toContain(part);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  await expect(status(page).locator('[data-whatsapp="opened"]')).toHaveText(en.contact.waOpened);
  await expect(status(page).getByRole("alert")).toHaveCount(0);
  await expect(status(page).getByRole("button", { name: en.contact.retry })).toHaveCount(0);
  await expect(submit(page)).toBeEnabled();
  expect(ids).toHaveLength(1);
  expect(ids[0]).toMatch(UUID);
  const rows = be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    id: ids[0],
    phone: "0300-1112223",
    travellers: 3,
    preferred_month: "2027-01",
    status: "new",
  });
});

test("server error: not confirmed, form kept, retry and direct contact offered; retry saves once with the same id", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let fail = true;
  await page.route(ENQUIRIES, (r: Route) =>
    fail && r.request().method() === "POST"
      ? r.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "internal error" }),
        })
      : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  const alert = status(page).getByRole("alert");
  await expect(alert).toHaveText(en.contact.uncertain);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveCount(0);
  await expectFormKept(page);
  await expectDirectContact(page);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(0);

  fail = false;
  await status(page).getByRole("button", { name: en.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  await expect(status(page).getByRole("alert")).toHaveCount(0);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("refused by the database: says it was not recorded (not 'not confirmed'), offers retry and direct contact", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be);
  await page.route(ENQUIRIES, (r: Route) =>
    r.request().method() === "POST"
      ? r.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ code: "23514", message: "violates check constraint" }),
        })
      : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.failed);
  await expect(status(page).getByRole("button", { name: en.contact.retry })).toBeVisible();
  await expectDirectContact(page);
  await expectFormKept(page);
});

test("network failure: not confirmed, form kept; retry saves exactly one record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let fail = true;
  await page.route(ENQUIRIES, (r: Route) =>
    fail && r.request().method() === "POST" ? r.abort("failed") : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.uncertain);
  await expectFormKept(page);
  fail = false;
  await status(page).getByRole("button", { name: en.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(new Set(ids).size).toBe(1);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("saved but the answer was lost: retry is recognised as already saved, no second record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let loseAnswer = true;
  await page.route(ENQUIRIES, async (r: Route) => {
    if (!loseAnswer || r.request().method() !== "POST") return r.fallback();
    loseAnswer = false;
    // The database saves the enquiry, then the answer never reaches the browser.
    be.db.enquiries!.push({
      ...JSON.parse(r.request().postData()!).enquiry,
      status: "new",
      admin_note: null,
      created_at: new Date().toISOString(),
    });
    return r.abort("connectionreset");
  });
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.uncertain);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);

  await status(page).getByRole("button", { name: en.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("a repeat answered with PostgREST's real 409 duplicate key counts as saved", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be);
  await page.route(ENQUIRIES, (r: Route) =>
    r.request().method() === "POST"
      ? r.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            code: "23505",
            message: 'duplicate key value violates unique constraint "enquiries_pkey"',
          }),
        })
      : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
});

test("pressing send again with the same details doesn't create a second record; changed details are a new enquiry", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toBeVisible();
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
  await page.locator('input[name="travellers"]').fill("4");
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toBeVisible();
  expect(ids[2]).not.toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(2);
});

test("spaces only in name or phone: refused before WhatsApp opens or anything is sent", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let popups = 0;
  page.on("popup", () => popups++);
  await fill(page, "     ", "0300-1112223");
  await submit(page).click();
  await expect
    .poll(() =>
      page.locator('input[name="name"]').evaluate((e: HTMLInputElement) => e.validationMessage),
    )
    .toBe(en.contact.nameRequired);
  await fill(page, "Bilal Ahmed", "          ");
  await submit(page).click();
  await expect
    .poll(() =>
      page.locator('input[name="phone"]').evaluate((e: HTMLInputElement) => e.validationMessage),
    )
    .toBe(en.contact.phoneRequired);
  await page.waitForTimeout(500); // give a wrongly opened window or request time to appear
  expect(popups).toBe(0);
  expect(ids).toHaveLength(0);
  await expect(status(page)).toBeEmpty();
});

test("WhatsApp window blocked: says so, never claims it opened, offers a working link and the phone; enquiry still saved", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await page.addInitScript(() => {
    window.open = () => null; // what a pop-up blocker does
  });
  await visitor(page, context, be);
  await fill(page);
  await submit(page).click();
  await expect(status(page).locator('[data-whatsapp="blocked"]')).toHaveText(en.contact.waBlocked);
  await expect(status(page).locator('[data-whatsapp="opened"]')).toHaveCount(0);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  await expectDirectContact(page);
  const href = await status(page)
    .getByRole("link", { name: en.contact.openWhatsapp })
    .getAttribute("href");
  for (const part of ["Name: Bilal Ahmed", "Phone/WhatsApp: 0300-1112223", "Travellers: 3"])
    expect(decodeURIComponent(href!)).toContain(part);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("several quick presses while saving: one WhatsApp window, one request, one record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  // Hold the save for a moment so the extra presses arrive while it is in progress.
  await page.route(ENQUIRIES, async (r: Route) => {
    if (r.request().method() === "POST") await new Promise((res) => setTimeout(res, 1500));
    return r.fallback();
  });
  let popups = 0;
  page.on("popup", () => popups++);
  await fill(page);
  await submit(page).dblclick();
  await expect(submit(page)).toBeDisabled();
  await submit(page).click({ force: true });
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  await expect(submit(page)).toBeEnabled();
  expect(popups).toBe(1);
  expect(ids).toHaveLength(1);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("Urdu: validation, not-confirmed and saved messages, right to left", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be, "ur");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await fill(page, "   ", "0300-1112223");
  await submit(page).click();
  await expect
    .poll(() =>
      page.locator('input[name="name"]').evaluate((e: HTMLInputElement) => e.validationMessage),
    )
    .toBe(ur.contact.nameRequired);
  let fail = true;
  await page.route(ENQUIRIES, (r: Route) =>
    fail && r.request().method() === "POST" ? r.abort("failed") : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(ur.contact.uncertain);
  await expect(status(page).locator('[data-whatsapp="opened"]')).toHaveText(ur.contact.waOpened);
  await expect(status(page).getByRole("link", { name: ur.contact.openWhatsapp })).toBeVisible();
  await expect(status(page).getByRole("link", { name: /پر کال کریں/ })).toHaveAttribute(
    "href",
    "tel:0514853348",
  );
  fail = false;
  await status(page).getByRole("button", { name: ur.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(ur.contact.saved);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("Pakistani mobile numbers: local and international, with spaces or hyphens, are accepted and kept exactly as typed", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be);
  const typed = [
    "03001112223",
    "0300 111 2223",
    "0300-111-2223",
    "+923001112223",
    "+92 300 111 2223", // 16 characters: refused by the old browser pattern
    "+92-300-111-2223",
  ];
  for (const phone of typed) {
    await fill(page, "Bilal Ahmed", ` ${phone} `);
    const wa = await sendAndGetWhatsApp(page);
    expect(decodeURIComponent(wa.url())).toContain(`Phone/WhatsApp: ${phone}\n`);
    await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
    await wa.close();
  }
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed").map((e) => e.phone)).toEqual(
    typed,
  );
});

test("incomplete, wrongly prefixed or lettered numbers are refused with a clear message, before anything is sent", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let popups = 0;
  page.on("popup", () => popups++);
  const phone = page.locator('input[name="phone"]');
  for (const bad of [
    "0300-111222", // incomplete: 10 digits
    "+92 300 111222", // incomplete international
    "0514853348", // landline prefix
    "04001112223", // wrong mobile prefix
    "923001112223", // 92 without +
    "+92 0300 1112223", // +92 together with the leading 0
    "0300-111ABCD", // letters
    "O3001112223", // letter O for zero
  ]) {
    await fill(page, "Bilal Ahmed", bad);
    await submit(page).click();
    await expect
      .poll(() => phone.evaluate((e: HTMLInputElement) => e.validationMessage), { message: bad })
      .toBe(en.contact.phoneRequired);
    await expect(phone).toHaveValue(bad); // the customer's input is left as typed, to correct
  }
  await page.waitForTimeout(500); // give a wrongly opened window or request time to appear
  expect(popups).toBe(0);
  expect(ids).toHaveLength(0);
  await expect(status(page)).toBeEmpty();
  // Correcting the number clears the message and the enquiry goes through.
  await phone.fill("0300-1112223");
  await expect.poll(() => phone.evaluate((e: HTMLInputElement) => e.validationMessage)).toBe("");
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
});

test("Urdu: a wrong mobile number gets the Urdu message; an international number with spaces is accepted", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be, "ur");
  const phone = page.locator('input[name="phone"]');
  for (const bad of ["0300-111222", "0514853348", "0300-111ABCD"]) {
    await fill(page, "Bilal Ahmed", bad);
    await submit(page).click();
    await expect
      .poll(() => phone.evaluate((e: HTMLInputElement) => e.validationMessage), { message: bad })
      .toBe(ur.contact.phoneRequired);
  }
  await fill(page, "Bilal Ahmed", "+92 300 111 2223");
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(ur.contact.saved);
  expect(be.db.enquiries!.find((e) => e.name === "Bilal Ahmed")!.phone).toBe("+92 300 111 2223");
});

test("the number field is labelled Mobile / WhatsApp, in English and in Urdu", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be);
  const field = page.getByRole("textbox", { name: en.contact.phoneField });
  await expect(field).toHaveAttribute("name", "phone");
  expect(en.contact.phoneField).toBe("Mobile / WhatsApp");
  await page.evaluate(() => localStorage.setItem("kh-lang", "ur"));
  await page.addInitScript(() => localStorage.setItem("kh-lang", "ur"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("textbox", { name: ur.contact.phoneField })).toHaveAttribute(
    "name",
    "phone",
  );
});

test("saved but the answer was lost, then the page is reloaded: sending the same details again doesn't create a second record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let loseAnswer = true;
  await page.route(ENQUIRIES, async (r: Route) => {
    if (!loseAnswer || r.request().method() !== "POST") return r.fallback();
    loseAnswer = false;
    // The database saves the enquiry, then the answer never reaches the browser.
    be.db.enquiries!.push({
      ...JSON.parse(r.request().postData()!).enquiry,
      status: "new",
      admin_note: null,
      created_at: new Date().toISOString(),
    });
    return r.abort("connectionreset");
  });
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.uncertain);

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(status(page)).toBeEmpty(); // a fresh page: the earlier attempt is only remembered in this tab
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);

  // Different details after a reload are a different enquiry, with a new id.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await fill(page, "Bilal Ahmed", "0300-1112224");
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(ids[2]).not.toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(2);
});

test("with browser storage blocked the form still saves, retries still reuse the id on the page", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  await visitor(page, context, be);
  let fail = true;
  await page.route(ENQUIRIES, (r: Route) =>
    fail && r.request().method() === "POST" ? r.abort("failed") : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.uncertain);
  fail = false;
  await status(page).getByRole("button", { name: en.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

test("answer lost in English, customer switches to Urdu and sends the same details again: still one record", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await visitor(page, context, be);
  let loseAnswer = true;
  await page.route(ENQUIRIES, async (r: Route) => {
    if (!loseAnswer || r.request().method() !== "POST") return r.fallback();
    loseAnswer = false;
    be.db.enquiries!.push({
      ...JSON.parse(r.request().postData()!).enquiry,
      status: "new",
      admin_note: null,
      created_at: new Date().toISOString(),
    });
    return r.abort("connectionreset");
  });
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.uncertain);

  await page.locator("header a", { hasText: "اردو" }).first().click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  // What was typed is still there after the page has loaded in Urdu, so the same details are sent again.
  await expect(page.locator('input[name="name"]')).toHaveValue("Bilal Ahmed");
  await expect(page.locator('textarea[name="message"]')).toHaveValue("Elderly parents");
  expect(await page.evaluate(() => sessionStorage.getItem("kh-enquiry-typed"))).toBeNull();
  await sendAndGetWhatsApp(page);
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(ur.contact.saved);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
});

// Early send (found 2026-10-22): before the page's JavaScript has taken over, the server-rendered form used to be
// sendable, and the browser then submitted it itself as GET /contact?name=…&phone=…&message=… (details in the page
// address, history and server logs; nothing saved). Send must stay disabled until the app is ready.
/** The app's JavaScript only (not stylesheets or images, which must load for the page to render at all). */
const APP_CODE = (u: URL) => {
  if (u.origin === new URL(ORIGIN).origin) return false;
  if (
    /\.(css|png|jpe?g|svg|webp|gif|ico|woff2?)$/.test(u.pathname) ||
    u.pathname.endsWith("/styles.css")
  )
    return false;
  return (
    /^\/(src|node_modules|@id|@vite|@fs|@react-refresh)\//.test(u.pathname) ||
    /\.(m?js|tsx?)$/.test(u.pathname)
  );
};

async function fillEarly(page: Page) {
  const f = page.locator("form").first();
  await f.locator('input[name="name"]').fill("Bilal Ahmed");
  await f.locator('input[name="phone"]').fill("0300-1112223");
  await f.locator('select[name="package"]').selectOption({ index: 1 });
  await f.locator('input[name="month"]').fill("2027-01");
  await f.locator('textarea[name="message"]').fill("Elderly parents");
}
function recordPageLoads(page: Page) {
  const loads: string[] = [];
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame())
      loads.push(`${r.method()} ${r.url()}`);
  });
  return loads;
}
async function expectNothingSentNatively(page: Page, loads: string[]) {
  await page.waitForTimeout(1000); // give a native submission time to start
  expect(new URL(page.url()).search).toBe("");
  expect(loads).toHaveLength(1);
  expect(loads[0]).toMatch(/^GET .*\/contact$/);
  for (const secret of ["Bilal", "1112223", "Elderly"]) expect(page.url()).not.toContain(secret);
}

for (const mode of ["app code never arrives", "JavaScript switched off"] as const) {
  test(`before the form is ready (${mode}): it can't be sent, nothing goes into the address, WhatsApp and phone are offered`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: mode !== "JavaScript switched off",
    });
    await context.route(APP_CODE, (r) => r.abort("blockedbyclient"));
    const page = await context.newPage();
    const loads = recordPageLoads(page);
    await page.goto("/contact", { waitUntil: "domcontentloaded" });
    const send = page.locator('form button[type="submit"]');
    await expect(send).toBeDisabled();
    const notice = page.getByTestId("enquiry-not-ready");
    await expect(notice).toContainText(en.contact.formNotReady);
    await expect(notice.getByRole("link", { name: en.contact.whatsapp })).toHaveAttribute(
      "href",
      "https://wa.me/923154488600",
    );
    await expect(notice.getByRole("link", { name: /Call 051-4853348/ })).toHaveAttribute(
      "href",
      "tel:0514853348",
    );
    await fillEarly(page);
    await page.locator('input[name="name"]').press("Enter"); // implicit submission
    await send.click({ force: true }); // a disabled button does nothing even when clicked
    await expectNothingSentNatively(page, loads);
    await context.close();
  });
}

test("if the app code arrives late, the form becomes usable, keeps what was typed, and saves normally", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  await routeToFakeBackend(page, be);
  await page.addInitScript(() => localStorage.removeItem("kh-admin-auth"));
  await context.route("https://wa.me/**", (r) => r.fulfill({ status: 200, body: "whatsapp" }));
  let release!: () => void;
  const released = new Promise<void>((res) => (release = res));
  await context.route(APP_CODE, async (r) => {
    await released;
    return r.fallback();
  });
  const loads = recordPageLoads(page);
  // Module scripts hold back DOMContentLoaded, so wait for the server-rendered form itself.
  await page.goto("/contact", { waitUntil: "commit" });
  const send = page.locator('form button[type="submit"]');
  await expect(send).toBeDisabled();
  await fillEarly(page);
  await page.locator('input[name="name"]').press("Enter");
  await send.click({ force: true });
  await expectNothingSentNatively(page, loads);

  release();
  await expect(send).toBeEnabled();
  await expect(page.getByTestId("enquiry-not-ready")).toHaveCount(0);
  await expect(page.locator('input[name="name"]')).toHaveValue("Bilal Ahmed");
  await expect(page.locator('textarea[name="message"]')).toHaveValue("Elderly parents");
  const wa = await sendAndGetWhatsApp(page);
  expect(decodeURIComponent(wa.url())).toContain("Name: Bilal Ahmed");
  await expect(status(page).locator('[data-outcome="saved"]')).toHaveText(en.contact.saved);
  expect(ids).toHaveLength(1);
  expect(be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed")).toHaveLength(1);
  expect(new URL(page.url()).search).toBe("");
});

test("the not-ready notice is shown in both languages (also before the app runs)", async ({
  browser,
}) => {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem("kh-lang", "ur"));
  await context.route(APP_CODE, (r) => r.abort("blockedbyclient"));
  const page = await context.newPage();
  await page.goto("/contact", { waitUntil: "domcontentloaded" });
  await expect(page.locator('form button[type="submit"]')).toBeDisabled();
  const notice = page.getByTestId("enquiry-not-ready");
  await expect(notice.locator('p[lang="ur"][dir="rtl"]')).toHaveText(ur.contact.formNotReady);
  await expect(notice.locator('p[lang="en"][dir="ltr"]')).toHaveText(en.contact.formNotReady);
  await context.close();
});

test("captcha: until it has passed, nothing opens or is sent; every send carries a new answer", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const ids = recordInserts(page);
  const tokens: string[] = [];
  page.on("request", (r) => {
    if (r.url() === ENQUIRIES && r.method() === "POST")
      tokens.push(JSON.parse(r.postData()!).token);
  });
  let pass = () => {};
  const held = new Promise<void>((res) => (pass = res));
  await visitor(page, context, be);
  await page.route(TURNSTILE, async (r) => {
    await held;
    return r.fallback();
  });
  await page.reload();
  await expect(submit(page)).toBeEnabled();
  let popups = 0;
  page.on("popup", () => popups++);
  await fill(page);
  await submit(page).click();
  await expect(page.getByText(en.contact.captchaRequired)).toBeVisible();
  await page.waitForTimeout(500); // give a wrongly opened window or request time to appear
  expect(popups).toBe(0);
  expect(ids).toHaveLength(0);

  pass();
  await sendAndGetWhatsApp(page);
  await expect(page.getByText(en.contact.captchaRequired)).toHaveCount(0);
  await expect(status(page).locator('[data-outcome="saved"]')).toBeVisible();
  await page.locator('input[name="travellers"]').fill("5");
  await sendAndGetWhatsApp(page);
  await expect.poll(() => new Set(tokens).size).toBe(2);
  await expect.poll(() => be.db.enquiries!.filter((e) => e.name === "Bilal Ahmed").length).toBe(2);
});

test("captcha refused: the customer is told the enquiry was not recorded, and can try again", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  await visitor(page, context, be);
  let refuse = true;
  await page.route(ENQUIRIES, (r: Route) =>
    refuse && r.request().method() === "POST"
      ? r.fulfill({
          status: 403,
          headers: { "access-control-allow-origin": "*" },
          json: { code: "captcha_failed", message: "Captcha not accepted" },
        })
      : r.fallback(),
  );
  await fill(page);
  await sendAndGetWhatsApp(page);
  await expect(status(page).getByRole("alert")).toHaveText(en.contact.failed);
  await expectDirectContact(page);
  refuse = false;
  await status(page).getByRole("button", { name: en.contact.retry }).click();
  await expect(status(page).locator('[data-outcome="saved"]')).toBeVisible();
});

test("captcha blocked from loading: says so in Urdu and points to WhatsApp and phone", async ({
  page,
  context,
}) => {
  await visitor(page, context, new FakeBackend(), "ur");
  await page.route(TURNSTILE, (r) => r.abort("blockedbyclient"));
  await page.reload();
  await expect(page.locator('[data-captcha="error"]')).toContainText(ur.contact.captchaError);
});
