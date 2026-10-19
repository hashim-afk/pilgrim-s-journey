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

// ---------------------------------------------------------------------------------------------------------------
// I16: safe deletion and photo-file clean-up. The record goes first and must be confirmed; files are removed only
// afterwards, only inside the hotel's own folder, and anything storage didn't actually remove is reported and can
// be retried.
// ---------------------------------------------------------------------------------------------------------------
const files = (be: FakeBackend) => be.db["storage:gallery"]!.map((f) => String(f.name));

/** Gives KISWA TOWER (sh1) a second photo, so partial removals can be seen. */
function twoPhotos(be: FakeBackend) {
  const h = hotel(be, "sh1");
  h.images = [
    ...(h.images as Array<{ path: string; url: string }>),
    {
      path: "hotels/sh1/lobby.jpg",
      url: "https://e2e-fake-supabase.invalid/storage/v1/object/public/gallery/hotels/sh1/lobby.jpg",
    },
  ];
  be.db["storage:gallery"]!.push({ name: "hotels/sh1/lobby.jpg" });
}

async function deleteKiswa(page: Page) {
  await page.getByRole("button", { name: "Delete: KISWA TOWER" }).click();
  await page.getByRole("button", { name: "Yes, delete hotel" }).click();
}

test("deleting a hotel removes the record first, then only its own photo files", async ({
  page,
}) => {
  const be = new FakeBackend();
  be.db["storage:gallery"]!.push(
    { name: "hotels/page/hero-al-kiswah-towers.jpg" },
    { name: "hotels/sh2/other.jpg" },
  );
  const order: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "DELETE" && /site_hotels|storage\/v1\/object\/gallery/.test(r.url()))
      order.push(r.url().includes("site_hotels") ? "record" : "files");
  });
  await openHotels(page, be);
  await deleteKiswa(page);
  await expect(page.getByText("KISWA TOWER deleted.")).toBeVisible();
  expect(order).toEqual(["record", "files"]);
  expect(be.db.site_hotels!.some((h) => h.id === "sh1")).toBe(false);
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  // Nothing outside the hotel's own folder is touched.
  expect(files(be)).toEqual(
    expect.arrayContaining([
      "keep.jpg",
      "old-shared.jpg",
      "hotels/page/hero-al-kiswah-towers.jpg",
      "hotels/sh2/other.jpg",
    ]),
  );
  await expect(page.getByRole("region", { name: "Photo files still to remove" })).toHaveCount(0);
});

test("if the database refuses the delete, the hotel and its photos stay and a clear error is shown", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "Database unavailable" }),
        })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(
    page.getByText("KISWA TOWER was not deleted: Database unavailable. Nothing was changed."),
  ).toBeVisible();
  expect(hotel(be, "sh1").images).toHaveLength(1);
  expect(files(be)).toContain("hotels/sh1/front.jpg");
  await expect(page.getByRole("button", { name: "Edit: KISWA TOWER" })).toBeVisible();
});

test("a delete that removes no row (already gone, or not allowed) changes nothing", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(
    page.getByText(/KISWA TOWER was not deleted\. It may already have been removed/),
  ).toBeVisible();
  expect(files(be)).toContain("hotels/sh1/front.jpg");
  expect(hotel(be, "sh1").images).toHaveLength(1);
});

test("if storage fails after the delete, the hotel stays deleted, the files are reported and Try again removes them", async ({
  page,
}) => {
  const be = new FakeBackend();
  twoPhotos(be);
  await openHotels(page, be);
  let storageDown = true;
  await page.route("**/storage/v1/object/gallery", (route) =>
    storageDown && route.request().method() === "DELETE"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "Storage unavailable" }),
        })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(
    page.getByText("KISWA TOWER deleted, but 2 photo file(s) could not be removed."),
  ).toBeVisible();
  expect(be.db.site_hotels!.some((h) => h.id === "sh1")).toBe(false);
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 2 file(s)");
  expect(files(be)).toEqual(
    expect.arrayContaining(["hotels/sh1/front.jpg", "hotels/sh1/lobby.jpg"]),
  );

  // Still failing: nothing is lost and the list stays.
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/2 photo file\(s\) still could not be removed/)).toBeVisible();
  await expect(left).toContainText("KISWA TOWER: 2 file(s)");

  storageDown = false;
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  await expect(left).toHaveCount(0);
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).not.toContain("hotels/sh1/lobby.jpg");
});

test("a partial removal reports exactly the files left; the list survives switching sections", async ({
  page,
}) => {
  const be = new FakeBackend({ keepFiles: new Set(["hotels/sh1/lobby.jpg"]) });
  twoPhotos(be);
  await openHotels(page, be);
  await deleteKiswa(page);
  await expect(
    page.getByText("KISWA TOWER deleted, but 1 photo file(s) could not be removed."),
  ).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).toContain("hotels/sh1/lobby.jpg");

  await page.getByRole("button", { name: "Overview", exact: true }).first().click();
  await page.getByRole("button", { name: "Hotels", exact: true }).first().click();
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file(s)");
  be.opts.keepFiles!.clear();
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/lobby.jpg");
});

test("a hotel record pointing at files outside its own folder never gets those files deleted", async ({
  page,
}) => {
  const be = new FakeBackend();
  const h = hotel(be, "sh1");
  h.images = [
    ...(h.images as Array<{ path: string; url: string }>),
    { path: "hotels/page/hero-al-kiswah-towers.jpg", url: "x" },
    { path: "keep.jpg", url: "x" },
    { path: "hotels/sh2/other.jpg", url: "x" },
  ];
  be.db["storage:gallery"]!.push(
    { name: "hotels/page/hero-al-kiswah-towers.jpg" },
    { name: "hotels/sh2/other.jpg" },
  );
  await openHotels(page, be);
  await deleteKiswa(page);
  await expect(page.getByText("KISWA TOWER deleted.")).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).toEqual(
    expect.arrayContaining([
      "keep.jpg",
      "hotels/page/hero-al-kiswah-towers.jpg",
      "hotels/sh2/other.jpg",
    ]),
  );
});

test("replacing a photo: the old file goes only after the save, and a failed removal is reported and retried", async ({
  page,
}) => {
  const be = new FakeBackend({ keepFiles: new Set(["hotels/sh1/front.jpg"]) });
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByRole("button", { name: "Remove 1" }).click();
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      { name: "New.png", mimeType: "image/png", buffer: Buffer.from(await pngBytes(page)) },
    ]);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("KISWA TOWER saved, but 1 old photo file(s) could not be removed."),
  ).toBeVisible();
  const images = hotel(be, "sh1").images as Array<{ path: string }>;
  expect(images).toHaveLength(1);
  expect(images[0]!.path).toMatch(/^hotels\/sh1\/\d+-new\.(png|jpg)$/);
  expect(files(be)).toContain(images[0]!.path);
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file(s)");
  be.opts.keepFiles!.clear();
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).toContain(images[0]!.path);
});

test("Try again never removes a file the hotel uses again by then", async ({ page }) => {
  const be = new FakeBackend({ keepFiles: new Set(["hotels/sh1/front.jpg"]) });
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByRole("button", { name: "Remove 1" }).click();
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText(/1 old photo file\(s\) could not be removed/)).toBeVisible();
  // Meanwhile the photo is put back on the hotel (e.g. from another device).
  hotel(be, "sh1").images = [{ path: "hotels/sh1/front.jpg", url: "x" }];
  be.opts.keepFiles!.clear();
  await page
    .getByRole("region", { name: "Photo files still to remove" })
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).toContain("hotels/sh1/front.jpg");
});

test("a failed save removes the photos it had just uploaded; any it can't are reported", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      { name: "Extra.png", mimeType: "image/png", buffer: Buffer.from(await pngBytes(page)) },
    ]);
  const before = files(be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "Database unavailable" }),
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText("Not saved: Database unavailable")).toBeVisible();
  await expect.poll(() => files(be).sort()).toEqual(before.sort());
  expect(hotel(be, "sh1").images).toHaveLength(1);
  // The form keeps the edit, so it can be saved again.
  await expect(page.getByText("Not saved yet")).toBeVisible();

  // Now storage also refuses to remove the fresh upload: it is reported for clean-up.
  be.opts.keepFiles = new Set();
  await page.route("**/storage/v1/object/gallery/hotels/sh1/*", async (route) => {
    await route.fallback();
    const name = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/object/gallery/")[1]!,
    );
    be.opts.keepFiles!.add(name);
  });
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("1 photo file(s) uploaded before the failed save could not be removed."),
  ).toBeVisible();
});

test("saving a hotel that was deleted elsewhere is refused, and its fresh uploads are removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      { name: "Extra.png", mimeType: "image/png", buffer: Buffer.from(await pngBytes(page)) },
    ]);
  be.db.site_hotels = be.db.site_hotels!.filter((h) => h.id !== "sh1");
  const before = files(be);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("Not saved: this hotel no longer exists. It may have been deleted elsewhere."),
  ).toBeVisible();
  expect(be.db.site_hotels!.some((h) => h.id === "sh1")).toBe(false);
  await expect.poll(() => files(be).sort()).toEqual(before.sort());
});
