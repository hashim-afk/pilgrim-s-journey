import { expect, test } from "./test";
import type { Page } from "@playwright/test";
import { FakeBackend, useFakeBackend as connectFakeBackend } from "./fake-backend";

// Admin → Hotels against the fake backend (never a real database): saving, deleting, and above all that unsaved
// hotel edits are never lost without asking (I19).

const hotel = (be: FakeBackend, id: string) => be.db.site_hotels!.find((h) => h.id === id)!;

/** Fails the test if the page opens a browser pop-up (alert / confirm / prompt); returns the ones seen. */
function noPopups(page: Page) {
  const seen: string[] = [];
  page.on("dialog", (d) => {
    seen.push(d.type());
    void d.dismiss();
  });
  return seen;
}

async function openHotels(page: Page, be: FakeBackend) {
  await connectFakeBackend(page, be);
  await page.goto("/admin#hotels");
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
}

async function editKiswa(page: Page) {
  await page.getByRole("button", { name: "Edit: KISWA TOWER" }).click();
  await expect(page.getByRole("heading", { name: "Edit KISWA TOWER" })).toBeVisible();
}

async function pngBytes(page: Page) {
  return page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 30;
    c.getContext("2d")!.fillRect(0, 0, 40, 30);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
}

test("editing a hotel and saving it updates the record", async ({ page }) => {
  const be = new FakeBackend();
  const popups = noPopups(page);
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByLabel("Distance from Haram (metres)").fill("950");
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("KISWA TOWER saved. The website shows it within a minute."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
  expect(hotel(be, "sh1").distance_m).toBe(950);
  expect(hotel(be, "sh1").images).toHaveLength(1);
  // Saved, so opening and leaving the form again asks nothing.
  await editKiswa(page);
  await page.getByRole("button", { name: "Back to hotels" }).click();
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
  expect(popups).toEqual([]);
});

test("Back and Cancel with unsaved changes ask in the page: Keep editing keeps them, Leave without saving drops them", async ({
  page,
}) => {
  const be = new FakeBackend();
  const popups = noPopups(page);
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByLabel("Hotel name").fill("KISWA TOWERS");

  await page.getByRole("button", { name: "Back to hotels" }).click();
  const ask = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await expect(ask).toBeVisible();
  await expect(ask).toContainText("Your changes to KISWA TOWERS will be lost.");
  await expect(ask.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWERS");

  // Escape also means "keep editing".
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWERS");

  await page.getByRole("button", { name: "Cancel" }).click();
  await ask.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWER");
  await editKiswa(page);
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWER");
  expect(popups).toEqual([]);
});

test("switching to another section keeps the unsaved hotel, which can then be saved", async ({
  page,
}) => {
  const be = new FakeBackend();
  const popups = noPopups(page);
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByLabel("Hotel name").fill("KISWA TOWERS");
  await page.getByRole("button", { name: "Invoices", exact: true }).first().click();
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();

  await page.getByRole("button", { name: "Hotels", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Edit KISWA TOWER" })).toBeVisible();
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWERS");
  await expect(page.getByText("Your unsaved changes to this hotel were kept.")).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWER");

  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText("KISWA TOWERS saved.")).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWERS");
  // Saved: the draft is gone, so the next visit shows the list.
  await page.getByRole("button", { name: "Overview", exact: true }).first().click();
  await page.getByRole("button", { name: "Hotels", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Hotels Management" })).toBeVisible();
  expect(popups).toEqual([]);
});

test("a new hotel with a picked photo survives a section switch and the browser's Back button; saving uploads the photo", async ({
  page,
}) => {
  const be = new FakeBackend();
  const popups = noPopups(page);
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("ROU AL SALAM");
  await page.getByLabel("City").selectOption("madina");
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      { name: "Front.png", mimeType: "image/png", buffer: Buffer.from(await pngBytes(page)) },
    ]);
  await expect(page.getByText("Not saved yet")).toBeVisible();

  await page.getByRole("button", { name: "Overview", exact: true }).first().click();
  await expect(page).toHaveURL(/#overview$/);
  await page.goBack();
  await expect(page).toHaveURL(/#hotels$/);
  await expect(page.getByRole("heading", { name: "Add a hotel" })).toBeVisible();
  await expect(page.getByLabel("Hotel name")).toHaveValue("ROU AL SALAM");
  await expect(page.getByLabel("City")).toHaveValue("madina");
  const photo = page.getByRole("img", { name: "Photo 1 of ROU AL SALAM" });
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0))
    .toBe(true);

  // Leaving now names the photo that would be lost.
  await page.getByRole("button", { name: "Back to hotels" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("including 1 new photo(s)");
  await page.getByRole("button", { name: "Keep editing" }).click();

  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText("ROU AL SALAM saved.")).toBeVisible();
  const saved = be.db.site_hotels!.find((h) => h.name === "ROU AL SALAM")!;
  expect(saved.city).toBe("madina");
  const images = saved.images as Array<{ path: string }>;
  expect(images).toHaveLength(1);
  expect(saved.cover).toBe(images[0]!.path);
  expect(be.db["storage:gallery"]!.map((f) => f.name)).toContain(images[0]!.path);
  expect(popups).toEqual([]);
});

test("with an unsaved hotel the browser asks before the page closes; with nothing unsaved it doesn't", async ({
  page,
  context,
}) => {
  const be = new FakeBackend();
  const seen: string[] = [];
  page.on("dialog", (d) => {
    seen.push(d.type());
    void d.dismiss();
  });
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByLabel("Hotel name").fill("KISWA TOWERS");
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => seen).toEqual(["beforeunload"]);
  expect(page.isClosed()).toBe(false);

  // A second page with nothing unsaved closes without asking.
  const clean = await context.newPage();
  const cleanSeen: string[] = [];
  clean.on("dialog", (d) => {
    cleanSeen.push(d.type());
    void d.accept();
  });
  await openHotels(clean, new FakeBackend());
  await editKiswa(clean);
  await clean.close({ runBeforeUnload: true });
  await expect.poll(() => clean.isClosed()).toBe(true);
  expect(cleanSeen).toEqual([]);
});

test("signing out with an unsaved hotel asks first, in the page", async ({ page }) => {
  const be = new FakeBackend();
  const popups = noPopups(page);
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByLabel("Hotel name").fill("KISWA TOWERS");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  const ask = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await expect(ask).toContainText("If you sign out now, they will be lost.");
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWERS");

  await page.getByRole("button", { name: "Sign out" }).first().click();
  await ask.getByRole("button", { name: "Sign out without saving" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWER");
  expect(popups).toEqual([]);
});

test("deleting a hotel still asks first and removes it", async ({ page }) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.getByRole("button", { name: "Delete: QILA AJYAD" }).click();
  await page.getByRole("button", { name: "Yes, delete hotel" }).click();
  await expect(page.getByText("QILA AJYAD deleted.")).toBeVisible();
  expect(be.db.site_hotels!.some((h) => h.id === "sh2")).toBe(false);
});
