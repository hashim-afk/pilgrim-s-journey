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

  await page.getByRole("button", { name: "Website", exact: true }).first().click();
  await page.getByRole("button", { name: /^Hotels( \(.+\))?$/ }).first().click();
  await expect(page.getByRole("heading", { name: "Edit KISWA TOWER" })).toBeVisible();
  await expect(page.getByLabel("Hotel name")).toHaveValue("KISWA TOWERS");
  await expect(page.getByText("Your unsaved changes to this hotel were kept.")).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWER");

  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText("KISWA TOWERS saved.")).toBeVisible();
  expect(hotel(be, "sh1").name).toBe("KISWA TOWERS");
  // Saved: the draft is gone, so the next visit shows the list.
  await page.getByRole("button", { name: "Today", exact: true }).first().click();
  await page.getByRole("button", { name: "Website", exact: true }).first().click();
  await page.getByRole("button", { name: /^Hotels( \(.+\))?$/ }).first().click();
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

  await page.getByRole("button", { name: "Today", exact: true }).first().click();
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
  await expect(page.getByRole("alertdialog")).toContainText("including 1 new photo");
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
  await page.getByRole("button", { name: "More: QILA AJYAD" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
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
  await page.getByRole("button", { name: "More: KISWA TOWER" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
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
          status: 400,
          contentType: "application/json",
          // A refusal from the database itself (a rule raised an error, SQLSTATE P0001): definitely not applied.
          body: JSON.stringify({ message: "Refused by a database rule", code: "P0001" }),
        })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(
    page.getByText("KISWA TOWER was not deleted: Refused by a database rule. Nothing was changed."),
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
    page.getByText("KISWA TOWER deleted, but 2 photo files could not be removed."),
  ).toBeVisible();
  expect(be.db.site_hotels!.some((h) => h.id === "sh1")).toBe(false);
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 2 files");
  expect(files(be)).toEqual(
    expect.arrayContaining(["hotels/sh1/front.jpg", "hotels/sh1/lobby.jpg"]),
  );

  // Still failing: nothing is lost and the list stays.
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/2 photo files still could not be removed/)).toBeVisible();
  await expect(left).toContainText("KISWA TOWER: 2 files");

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
    page.getByText("KISWA TOWER deleted, but 1 photo file could not be removed."),
  ).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).toContain("hotels/sh1/lobby.jpg");

  await page.getByRole("button", { name: "Today", exact: true }).first().click();
  await page.getByRole("button", { name: "Website", exact: true }).first().click();
  await page.getByRole("button", { name: /^Hotels( \(.+\))?$/ }).first().click();
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file");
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
    page.getByText("KISWA TOWER saved, but 1 old photo file could not be removed."),
  ).toBeVisible();
  const images = hotel(be, "sh1").images as Array<{ path: string }>;
  expect(images).toHaveLength(1);
  expect(images[0]!.path).toMatch(/^hotels\/sh1\/\d+-new\.(png|jpg)$/);
  expect(files(be)).toContain(images[0]!.path);
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file");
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
  await expect(page.getByText(/1 old photo file could not be removed/)).toBeVisible();
  // Meanwhile the photo is put back on the hotel (e.g. from another device).
  hotel(be, "sh1").images = [{ path: "hotels/sh1/front.jpg", url: "x" }];
  be.opts.keepFiles!.clear();
  await page
    .getByRole("region", { name: "Photo files still to remove" })
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(
    page.getByText("Nothing left to remove: 1 file was kept because the hotel uses them."),
  ).toBeVisible();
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
          status: 400,
          contentType: "application/json",
          // A refusal from the database itself (a rule raised an error, SQLSTATE P0001): definitely not applied.
          body: JSON.stringify({ message: "Refused by a database rule", code: "P0001" }),
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText("Not saved: Refused by a database rule")).toBeVisible();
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
    page.getByText("1 photo file uploaded before the failed save could not be removed."),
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

// ---------------------------------------------------------------------------------------------------------------
// Two admins editing the same hotel. A form opened before someone else saved the hotel must not overwrite the newer
// version, and above all must not bring back a photo the other admin removed (and whose file is already deleted).
// ---------------------------------------------------------------------------------------------------------------
const CONFLICT =
  "KISWA TOWER was changed by someone else after you opened it. Your changes were not saved, and the newer version was kept. Load the latest version, then make your changes again.";

/** Admin B, elsewhere, saves KISWA TOWER: new photos, a new version stamp. */
function savedElsewhere(be: FakeBackend, images: Array<{ path: string; url: string }>) {
  const h = hotel(be, "sh1");
  h.images = images;
  h.cover = images[0]?.path ?? null;
  h.updated_at = "2026-10-20T01:23:45.678901+00:00";
}

async function addPhoto(page: Page, name = "Extra.png") {
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([{ name, mimeType: "image/png", buffer: Buffer.from(await pngBytes(page)) }]);
}

test("two admins: an older form can't bring back a photo another admin removed and deleted", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page); // Admin A opens KISWA TOWER, which has photo X (front.jpg).
  await page.getByLabel("Distance from Haram (metres)").fill("777");
  await addPhoto(page);
  // Admin B removes photo X and saves; B's clean-up deletes X's file.
  savedElsewhere(be, []);
  be.db["storage:gallery"] = be.db["storage:gallery"]!.filter(
    (f) => f.name !== "hotels/sh1/front.jpg",
  );
  const before = files(be);

  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: CONFLICT })).toBeVisible();
  // B's newer version is kept as it is: no photo X, B's distance.
  expect(hotel(be, "sh1").images).toEqual([]);
  expect(hotel(be, "sh1").distance_m).toBe(1000);
  expect(hotel(be, "sh1").updated_at).toBe("2026-10-20T01:23:45.678901+00:00");
  // A's fresh upload was removed again; nothing else in storage changed.
  await expect.poll(() => files(be).sort()).toEqual(before.sort());
  // Saving again would only conflict again, so it's blocked until the latest version is loaded.
  await expect(page.getByRole("button", { name: "Save hotel" })).toBeDisabled();

  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByRole("heading", { name: "Edit KISWA TOWER" })).toBeVisible();
  await expect(page.getByLabel("Distance from Haram (metres)")).toHaveValue("1000");
  await expect(page.getByRole("button", { name: "Remove 1" })).toHaveCount(0); // no photo X
  await page.getByLabel("Distance from Haram (metres)").fill("777");
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText(/KISWA TOWER saved\./)).toBeVisible();
  expect(hotel(be, "sh1").distance_m).toBe(777);
  expect(hotel(be, "sh1").images).toEqual([]);
});

test("two admins: an older form that removed a photo deletes no file the newer version uses", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByRole("button", { name: "Remove 1" }).click(); // A removes X …
  // … while B keeps X and adds another photo.
  be.db["storage:gallery"]!.push({ name: "hotels/sh1/b.jpg" });
  savedElsewhere(be, [
    { path: "hotels/sh1/front.jpg", url: "x" },
    { path: "hotels/sh1/b.jpg", url: "y" },
  ]);
  let removals = 0;
  page.on("request", (r) => {
    if (r.method() === "DELETE" && r.url().endsWith("/storage/v1/object/gallery")) removals++;
  });
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: CONFLICT })).toBeVisible();
  expect(files(be)).toEqual(expect.arrayContaining(["hotels/sh1/front.jpg", "hotels/sh1/b.jpg"]));
  expect((hotel(be, "sh1").images as unknown[]).length).toBe(2);
  expect(removals).toBe(0);
});

test("after a save, old photos are removed only once the current record confirms they're unused; if that check fails, nothing is removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await page.getByRole("button", { name: "Remove 1" }).click();
  let checkDown = true;
  await page.route(/\/rest\/v1\/site_hotels\?select=id%2Cimages/, (route) =>
    checkDown && route.request().method() === "GET"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "Database unavailable", code: "XX000" }),
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("KISWA TOWER saved, but 1 old photo file could not be removed."),
  ).toBeVisible();
  expect(hotel(be, "sh1").images).toEqual([]);
  expect(files(be)).toContain("hotels/sh1/front.jpg"); // not removed without the check
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file");
  checkDown = false;
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
});

const SAVE_UNKNOWN =
  "We couldn't confirm whether KISWA TOWER was saved: the connection failed or timed out. Load the latest version to check before saving again.";

test("a save whose answer never arrives: nothing is assumed, and its fresh upload is kept for a checked clean-up", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "PATCH" ? route.abort("timedout") : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
  const upload = files(be).find((f) => /^hotels\/sh1\/\d+-extra\.(png|jpg)$/.test(f))!;
  expect(upload).toBeTruthy();
  // Not removed straight away: the save may still have gone through and be using it.
  const left = page.getByRole("region", { name: "Photo files still to remove" });
  await expect(left).toContainText("KISWA TOWER: 1 file");
  expect(files(be)).toContain(upload);
  await expect(page.getByRole("button", { name: "Save hotel" })).toBeDisabled();
  // While the connection is still failing, the clean-up's own fence gets no answer either: nothing is removed.
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/1 photo file still could not be removed/)).toBeVisible();
  expect(files(be)).toContain(upload);
  await expect(left).toContainText("KISWA TOWER: 1 file");
  // Connection back. Here the save did not go through: the fence finds the upload unused and it is removed.
  await page.unroute("**/rest/v1/site_hotels?*");
  await left.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).not.toContain(upload);
  expect(hotel(be, "sh1").images).toHaveLength(1);
});

test("a save that went through but whose answer was lost never loses the new photo", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  await page.route("**/rest/v1/site_hotels?*", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    // The database applies the change, then the connection drops before the answer arrives.
    Object.assign(hotel(be, "sh1"), JSON.parse(route.request().postData()!), {
      updated_at: "2026-10-20T02:00:00.000001+00:00",
    });
    return route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
  const saved = (hotel(be, "sh1").images as Array<{ path: string }>).map((i) => i.path);
  expect(saved).toHaveLength(2);
  expect(files(be)).toEqual(expect.arrayContaining(saved)); // every photo the record uses still exists
  await page.unroute("**/rest/v1/site_hotels?*"); // the connection is back
  // Try again fences and checks the hotel: the upload is in use, so it is kept and dropped from the list.
  await page
    .getByRole("region", { name: "Photo files still to remove" })
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(page.getByRole("region", { name: "Photo files still to remove" })).toHaveCount(0);
  expect(files(be)).toEqual(expect.arrayContaining(saved));
  // Loading the latest version shows the save did go through.
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByRole("button", { name: "Remove 2" })).toBeVisible();
});

// Deleting: confirmed, definitely failed, or unknown.
const DELETE_UNKNOWN =
  "We couldn't confirm whether KISWA TOWER was deleted: the connection failed or timed out. Its photo files were not touched. Check the reloaded list to see whether it is still there before trying again.";

test("a delete whose answer never arrives says the outcome is unknown and touches no photo", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "DELETE" ? route.abort("timedout") : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(page.getByText(DELETE_UNKNOWN)).toBeVisible();
  await expect(page.getByText(/Nothing was changed/)).toHaveCount(0);
  expect(files(be)).toContain("hotels/sh1/front.jpg");
  expect(hotel(be, "sh1").images).toHaveLength(1);
  await expect(page.getByRole("button", { name: "Edit: KISWA TOWER" })).toBeVisible();
});

test("a gateway error without a database answer (502) is also reported as unknown", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(page.getByText(DELETE_UNKNOWN)).toBeVisible();
  expect(files(be)).toContain("hotels/sh1/front.jpg");
});

test("a delete whose answer was lost but which did go through is confirmed by the re-check, then its photos are removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    be.db.site_hotels = be.db.site_hotels!.filter((h) => h.id !== "sh1"); // applied …
    return route.abort("connectionreset"); // … but the answer is lost
  });
  await deleteKiswa(page);
  await expect(page.getByText("KISWA TOWER deleted.")).toBeVisible();
  await expect.poll(() => files(be)).not.toContain("hotels/sh1/front.jpg");
  await expect(page.getByRole("button", { name: "Edit: KISWA TOWER" })).toHaveCount(0);
});

test("if the re-check after an unknown delete also fails, the outcome stays unknown and no photo is touched", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) => {
    const m = route.request().method();
    if (m === "DELETE") return route.abort("timedout");
    if (m === "GET" && route.request().url().includes("select=id%2Cimages"))
      return route.abort("failed");
    return route.fallback();
  });
  await deleteKiswa(page);
  await expect(page.getByText(DELETE_UNKNOWN)).toBeVisible();
  expect(files(be)).toContain("hotels/sh1/front.jpg");
});

test("a save conflict whose re-check fails says the hotel was changed or deleted, and still blocks saving", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  savedElsewhere(be, []);
  await page.route(/\/rest\/v1\/site_hotels\?select=id%2Cimages/, (route) => route.abort("failed"));
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "KISWA TOWER was not saved: it was changed or deleted elsewhere after you opened it. Load the latest version, then make your changes again.",
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save hotel" })).toBeDisabled();
  expect(hotel(be, "sh1").updated_at).toBe("2026-10-20T01:23:45.678901+00:00");
});

test("a new hotel whose save answer never arrives and turns out not saved keeps everything typed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("SAFWA ORCHID");
  await page.getByLabel("City").selectOption("makkah");
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "POST" ? route.abort("timedout") : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "We couldn't confirm whether SAFWA ORCHID was saved: the connection failed or timed out. Load the latest version to check before saving again.",
    }),
  ).toBeVisible();
  await page.unroute("**/rest/v1/site_hotels?*");
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(
    page.getByText(
      "SAFWA ORCHID was not saved. Everything you entered is still here, so you can save it again.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Hotel name")).toHaveValue("SAFWA ORCHID");
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText(/SAFWA ORCHID saved\./)).toBeVisible();
  expect(be.db.site_hotels!.filter((h) => h.name === "SAFWA ORCHID")).toHaveLength(1);
});

// ---------------------------------------------------------------------------------------------------------------
// F1: a save whose answer never arrived may still be applied later. Try again must never remove a photo such a late
// save could still start to use. It first "fences" the hotel (a guarded no-op write that gives it a new version, so a
// save guarded by an older version can never be applied any more), and removes only what the fenced hotel doesn't use.
// The database's side of this is tested for real in supabase/tests/hotel_fence.test.sh.
// ---------------------------------------------------------------------------------------------------------------
type Captured = { guard: string | null; body: Record<string, unknown> };

/** Lets the app's write leave but loses its answer: the test holds it, to be applied (or not) later. */
async function loseAnswer(page: Page, method: "PATCH" | "POST", into: Captured[]) {
  await page.route("**/rest/v1/site_hotels?*", (route) => {
    const r = route.request();
    const body = JSON.parse(r.postData() ?? "{}") as Record<string, unknown>;
    if (r.method() !== method || (method === "PATCH" && Object.keys(body).join() === "cover"))
      return route.fallback();
    const eq = new URL(r.url()).searchParams.get("updated_at");
    into.push({ guard: eq ? eq.replace(/^eq\./, "") : null, body });
    return route.abort("timedout");
  });
}

/** The database applying a held save NOW, exactly like the real guarded UPDATE … WHERE id AND updated_at = guard. */
function applyLate(be: FakeBackend, id: string, w: Captured): boolean {
  const h = be.db.site_hotels!.find((x) => x.id === id);
  if (!h || h.updated_at !== w.guard) return false;
  Object.assign(h, w.body, {
    updated_at: `2026-10-20T03:00:00.${String(Date.now() % 1e6).padStart(6, "0")}+00:00`,
  });
  return true;
}
function insertLate(be: FakeBackend, w: Captured) {
  be.db.site_hotels!.push({
    ...w.body,
    updated_at: "2026-10-20T03:30:00.000001+00:00",
    created_at: "x",
  });
}
const referenced = (be: FakeBackend, id: string) =>
  (hotel(be, id).images as Array<{ path: string }>).map((i) => i.path);
const leftList = (page: Page) => page.getByRole("region", { name: "Photo files still to remove" });

test("F1: a save applied AFTER Try again's fence can't land, so the upload Try again removed is never used", async ({
  page,
}) => {
  const be = new FakeBackend();
  const held: Captured[] = [];
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  await loseAnswer(page, "PATCH", held);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
  const upload = files(be).find((f) => /-extra\.(png|jpg)$/.test(f))!;
  expect(held).toHaveLength(1);

  const order: string[] = [];
  page.on("request", (r) => {
    const body = r.postData() ?? "";
    if (r.method() === "PATCH" && body.includes('"cover"') && !body.includes('"images"'))
      order.push("fence");
    if (r.method() === "DELETE" && r.url().endsWith("/storage/v1/object/gallery"))
      order.push("remove");
  });
  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(order).toEqual(["fence", "remove"]);
  expect(files(be)).not.toContain(upload);

  // Now the original save finally reaches the database: its version is out of date, so it changes nothing.
  expect(applyLate(be, "sh1", held[0]!)).toBe(false);
  expect(referenced(be, "sh1")).not.toContain(upload);
  for (const p of referenced(be, "sh1")) expect(files(be)).toContain(p); // no broken photo
});

test("F1: a save applied while Try again is running (after its check, before its fence) makes the fence fail: nothing is removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  const held: Captured[] = [];
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  await loseAnswer(page, "PATCH", held);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
  const upload = files(be).find((f) => /-extra\.(png|jpg)$/.test(f))!;
  await page.unroute("**/rest/v1/site_hotels?*");

  // The clean-up has started (it has read the hotel); just before its fence arrives, the original save lands.
  let landed = false;
  await page.route("**/rest/v1/site_hotels?*", (route) => {
    const r = route.request();
    if (
      r.method() === "PATCH" &&
      Object.keys(JSON.parse(r.postData() ?? "{}")).join() === "cover" &&
      !landed
    )
      landed = applyLate(be, "sh1", held[0]!);
    return route.fallback();
  });
  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByText(
      /1 photo file still could not be removed.*the hotel changed while it was being checked/,
    ),
  ).toBeVisible();
  expect(landed).toBe(true);
  expect(referenced(be, "sh1")).toContain(upload);
  expect(files(be)).toContain(upload); // still there: the hotel now uses it
  await expect(leftList(page)).toContainText("KISWA TOWER: 1 file");

  // Next Try again: the fence succeeds, sees the photo in use, keeps it and drops it from the list.
  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByText("Nothing left to remove: 1 file was kept because the hotel uses them."),
  ).toBeVisible();
  expect(files(be)).toContain(upload);
});

test("F1: a new hotel's uploads stay while its unanswered save may still arrive, even though no hotel is found", async ({
  page,
}) => {
  const be = new FakeBackend();
  const held: Captured[] = [];
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("SAFWA ORCHID");
  await page.getByLabel("City").selectOption("makkah");
  await addPhoto(page);
  await loseAnswer(page, "POST", held);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /couldn't confirm whether SAFWA ORCHID was saved/ }),
  ).toBeVisible();
  const id = String(held[0]!.body.id);
  const upload = files(be).find((f) => f.startsWith(`hotels/${id}/`))!;
  expect(upload).toBeTruthy();

  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByText(/1 photo file was kept: it isn't confirmed yet whether the new hotel/),
  ).toBeVisible();
  expect(files(be)).toContain(upload);
  await expect(leftList(page)).toContainText("SAFWA ORCHID: 1 file");

  // The original save arrives late and uses the photo: Try again now sees it in use and keeps it.
  insertLate(be, held[0]!);
  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByText("Nothing left to remove: 1 file was kept because the hotel uses them."),
  ).toBeVisible();
  expect(files(be)).toContain(upload);
  expect(be.db.site_hotels!.find((h) => h.id === id)!.images).toEqual(held[0]!.body.images);
});

test("F1: once a new hotel turns out saved by a later attempt, the first attempt's unused uploads are removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  const held: Captured[] = [];
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("SAFWA ORCHID");
  await page.getByLabel("City").selectOption("makkah");
  await addPhoto(page, "First.png");
  await loseAnswer(page, "POST", held);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /couldn't confirm/ })).toBeVisible();
  await page.unroute("**/rest/v1/site_hotels?*");
  const first = files(be).find((f) => /-first\.(png|jpg)$/.test(f))!;
  // It turns out the first attempt never arrived: Load the latest version → not saved → save again (no photo now).
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await page.getByRole("button", { name: "Remove 1" }).click();
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText(/SAFWA ORCHID saved\./)).toBeVisible();
  // The hotel exists now (so the first attempt can never arrive: same id); its photo is unused and can go.
  await leftList(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Leftover photo files removed.")).toBeVisible();
  expect(files(be)).not.toContain(first);
});

// F3 in the app: an uncertain server error must never lead to removing a save's uploads.
for (const [label, status, body] of [
  ["a 5xx with a non-PostgreSQL code", 500, { message: "Upstream error", code: "PGRST000" }],
  ["a 5xx with a numeric code", 524, { message: "Origin timeout", code: 524 }],
  ["a connection-class PostgreSQL error", 500, { message: "connection failure", code: "08006" }],
  ["a server-shutdown PostgreSQL error", 500, { message: "terminating connection", code: "57P01" }],
] as const) {
  test(`F3: a save answered with ${label} is treated as unknown and its upload is kept`, async ({
    page,
  }) => {
    const be = new FakeBackend();
    await openHotels(page, be);
    await editKiswa(page);
    await addPhoto(page);
    await page.route("**/rest/v1/site_hotels?*", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
        : route.fallback(),
    );
    await page.getByRole("button", { name: "Save hotel" }).click();
    await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
    const upload = files(be).find((f) => /-extra\.(png|jpg)$/.test(f))!;
    expect(upload).toBeTruthy();
    await expect(leftList(page)).toContainText("KISWA TOWER: 1 file");
  });
}

test("F3: a definite constraint error is reported as not saved, and its upload is removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  const before = files(be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            message: 'new row violates check constraint "site_hotels_distance_m_check"',
            code: "23514",
          }),
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByText(/Not saved: new row violates check constraint/)).toBeVisible();
  await expect.poll(() => files(be).sort()).toEqual(before.sort());
  await expect(page.getByRole("button", { name: "Save hotel" })).toBeEnabled();
});

test("F3: a delete answered with a connection-class error is reported as unknown", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "x", code: "08006" }),
        })
      : route.fallback(),
  );
  await deleteKiswa(page);
  await expect(page.getByText(DELETE_UNKNOWN)).toBeVisible();
  expect(files(be)).toContain("hotels/sh1/front.jpg");
});

test("F2: a save the database refuses without a newer version existing is not called a conflict", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  const before = files(be);
  // Row-level security refusing the update: no error, no row changed, the version stays the same.
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText(
      "KISWA TOWER was not saved: the database refused the change. This account may no longer be allowed to edit hotels. Nothing was changed.",
    ),
  ).toBeVisible();
  await expect(page.getByText(/changed by someone else/)).toHaveCount(0);
  await expect.poll(() => files(be).sort()).toEqual(before.sort());
});

test("F5: deleting a hotel removes the photos of the record actually deleted, even ones added after the list loaded", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  // After the list loaded, another admin added a photo to KISWA TOWER.
  hotel(be, "sh1").images = [
    ...(hotel(be, "sh1").images as object[]),
    { path: "hotels/sh1/later.jpg", url: "x" },
  ];
  be.db["storage:gallery"]!.push(
    { name: "hotels/sh1/later.jpg" },
    { name: "hotels/page/hero-al-kiswah-towers.jpg" },
  );
  await deleteKiswa(page);
  await expect(page.getByText("KISWA TOWER deleted.")).toBeVisible();
  expect(files(be)).not.toContain("hotels/sh1/front.jpg");
  expect(files(be)).not.toContain("hotels/sh1/later.jpg");
  expect(files(be)).toContain("hotels/page/hero-al-kiswah-towers.jpg");
});

test("F7: a duplicate hotel id (an earlier attempt arrived after all) is not reported as a duplicate name", async ({
  page,
}) => {
  const be = new FakeBackend();
  const held: Captured[] = [];
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("SAFWA ORCHID");
  await page.getByLabel("City").selectOption("makkah");
  await loseAnswer(page, "POST", held);
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /couldn't confirm/ })).toBeVisible();
  await page.unroute("**/rest/v1/site_hotels?*");
  await page.getByRole("button", { name: "Load the latest version" }).click(); // not there yet
  await expect(page.getByText(/SAFWA ORCHID was not saved\. Everything you entered/)).toBeVisible();
  insertLate(be, held[0]!); // … and now the first attempt arrives
  await page.getByLabel("Distance from Haram (metres)").fill("300");
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "SAFWA ORCHID has already been saved, probably by an earlier attempt whose answer was lost. Your latest changes were not saved. Load the latest version to check it.",
    }),
  ).toBeVisible();
  await expect(page.getByText(/is already listed in/)).toHaveCount(0);
  expect(be.db.site_hotels!.filter((h) => h.name === "SAFWA ORCHID")).toHaveLength(1);
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByRole("heading", { name: "Edit SAFWA ORCHID" })).toBeVisible();
});

test("F7: a duplicate name in the same city still gets the duplicate-name message", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await page.getByRole("button", { name: "Add hotel" }).click();
  await page.getByLabel("Hotel name").fill("SAFWA ORCHID");
  await page.getByLabel("City").selectOption("makkah");
  // Someone else adds the same hotel meanwhile (the form's own check can't know).
  be.db.site_hotels!.push({
    id: "other",
    name: "SAFWA ORCHID",
    city: "makkah",
    images: [],
    updated_at: "x",
  });
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(
    page.getByText("Not saved: SAFWA ORCHID is already listed in Makkah."),
  ).toBeVisible();
});

test("N1: a save answered 200 with an unreadable body is treated as unknown: its upload is kept, not removed", async ({
  page,
}) => {
  const be = new FakeBackend();
  await openHotels(page, be);
  await editKiswa(page);
  await addPhoto(page);
  let removals = 0;
  page.on("request", (r) => {
    if (r.method() === "DELETE" && r.url().endsWith("/storage/v1/object/gallery")) removals++;
  });
  // Something answers "200 OK" but the body isn't the database's JSON (supabase-js: error = { message: body }).
  await page.route("**/rest/v1/site_hotels?*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 200, contentType: "text/html", body: "<html>OK</html>" })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Save hotel" }).click();
  await expect(page.getByRole("alert").filter({ hasText: SAVE_UNKNOWN })).toBeVisible();
  await expect(page.getByText(/^Not saved:/)).toHaveCount(0);
  const upload = files(be).find((f) => /-extra\.(png|jpg)$/.test(f))!;
  expect(upload).toBeTruthy();
  await expect(leftList(page)).toContainText("KISWA TOWER: 1 file");
  expect(files(be)).toContain(upload);
  expect(removals).toBe(0); // no clean-up was attempted
  await expect(page.getByRole("button", { name: "Save hotel" })).toBeDisabled();
});
