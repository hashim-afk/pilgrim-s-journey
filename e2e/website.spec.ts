import { expect, test } from "./test";
import { ADMIN_EMAIL, FakeBackend, ORIGIN, useFakeBackend } from "./fake-backend";

// Website content, version history and gallery in the real admin, against the fake backend.
const g = (n: string) => `${ORIGIN}/storage/v1/object/public/gallery/${n}`;

test("edit payment details and publish; the change is recorded in history", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#payment");
  await page.getByLabel("IBAN").fill("PK36MEZN0001");
  await page.getByRole("button", { name: "Save & publish" }).click();
  await expect(
    page.getByText("Saved. The website shows the change on the next page load."),
  ).toBeVisible();
  const row = be.db.site_content!.find((r) => r.key === "payment")!;
  expect((row.value as { iban: string; bankName: string }).iban).toBe("PK36MEZN0001");
  expect((row.value as { bankName: string }).bankName).toBe("Meezan Bank"); // the rest kept
  expect(be.db.site_content_history!.filter((h) => h.key === "payment")).toHaveLength(1);
});

test("if website content can't load, the editors stay closed and nothing can be published", async ({
  page,
}) => {
  const be = new FakeBackend({ fail: new Set(["site_content"]) });
  await useFakeBackend(page, be);
  await page.goto("/admin#payment");
  await expect(page.getByText("Couldn't load the website content.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save & publish" })).toHaveCount(0);
  be.opts.fail = new Set();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Bank name")).toHaveValue("Meezan Bank");
  expect(be.log.some((l) => l.startsWith("POST /rest/v1/site_content"))).toBe(false);
});

test("a section changed elsewhere since it was opened is not overwritten", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#payment");
  await expect(page.getByLabel("Bank name")).toHaveValue("Meezan Bank");
  // Someone else publishes a change meanwhile.
  const row = be.db.site_content!.find((r) => r.key === "payment")!;
  row.value = { ...(row.value as object), bankName: "HBL" };
  row.updated_at = "2026-10-12T08:00:00+00:00";
  await page.getByLabel("IBAN").fill("PK00");
  await page.getByRole("button", { name: "Save & publish" }).click();
  await expect(page.getByText(/changed somewhere else/)).toBeVisible();
  expect(
    (be.db.site_content!.find((r) => r.key === "payment")!.value as { bankName: string }).bankName,
  ).toBe("HBL");
});

test("unsaved edits survive switching to another page and back", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#payment");
  await page.getByLabel("IBAN").fill("PK99DRAFT");
  await page.getByRole("button", { name: "Invoices" }).first().click();
  await expect(page.getByText("Hamza Ali").first()).toBeVisible();
  await page.getByRole("button", { name: "Website", exact: true }).first().click();
  await page.getByRole("button", { name: "Payment details" }).first().click();
  await expect(page.getByLabel("IBAN")).toHaveValue("PK99DRAFT");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
});

test("deleting a picture takes it off the website but keeps its file while an older version still shows it", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  const card = page
    .getByRole("listitem")
    .filter({ has: page.locator(`img[src="${g("old-shared.jpg")}"]`) });
  await card.getByRole("button", { name: "Delete" }).click();
  // D2: the confirmation is now the one dialog (Keep it first), not a box inside the card.
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.locator(`img[src="${g("old-shared.jpg")}"]`)).toHaveCount(0);
  const live = be.db.site_content!.find((r) => r.key === "gallery")!.value as Array<{
    src: string;
  }>;
  expect(live.map((x) => x.src)).toEqual([g("keep.jpg")]);
  expect(be.db["storage:gallery"]!.map((f) => f.name)).toContain("old-shared.jpg"); // still restorable
});

test("a picture no restorable version uses is deleted for good after publishing", async ({
  page,
}) => {
  const be = new FakeBackend();
  be.db["storage:gallery"]!.push({ name: "only-live.jpg" });
  const live = be.db.site_content!.find((r) => r.key === "gallery")!;
  live.value = [
    ...(live.value as object[]),
    { src: g("only-live.jpg"), caption: { en: "", ur: "" }, season: "" },
  ];
  // 30 newer saved versions without it: it has dropped out of what can be restored.
  for (let i = 0; i < 30; i++)
    be.db.site_content_history!.push({
      id: 500 + i,
      key: "gallery",
      value: [{ src: g("keep.jpg") }],
      saved_at: `2026-10-11T10:${String(i).padStart(2, "0")}:00+00:00`,
      saved_by_email: ADMIN_EMAIL,
    });
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  const card = page
    .getByRole("listitem")
    .filter({ has: page.locator(`img[src="${g("only-live.jpg")}"]`) });
  await card.getByRole("button", { name: "Delete" }).click();
  // D2: the confirmation is now the one dialog (Keep it first), not a box inside the card.
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, delete" }).click();
  await expect
    .poll(() => be.db["storage:gallery"]!.map((f) => f.name))
    .not.toContain("only-live.jpg");
});

test("if publishing fails, the picture and its file stay", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await expect(page.locator(`img[src="${g("old-shared.jpg")}"]`)).toHaveCount(1);
  be.opts.fail = new Set(["site_content"]); // publishing now fails
  const card = page
    .getByRole("listitem")
    .filter({ has: page.locator(`img[src="${g("old-shared.jpg")}"]`) });
  await card.getByRole("button", { name: "Delete" }).click();
  // D2: the confirmation is now the one dialog (Keep it first), not a box inside the card.
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByText(/Not saved/).first()).toBeVisible();
  expect(be.db["storage:gallery"]!.map((f) => f.name)).toContain("old-shared.jpg");
  expect((be.db.site_content!.find((r) => r.key === "gallery")!.value as unknown[]).length).toBe(2);
});

test("restoring an older version leaves out pictures whose file is gone", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("button", { name: "Load this version" }).last().click();
  await expect(
    page.getByText("1 picture in that version no longer exists, so it was left out."),
  ).toBeVisible();
  await expect(page.locator(`img[src="${g("deleted-long-ago.jpg")}"]`)).toHaveCount(0);
  await expect(page.locator(`img[src="${g("keep.jpg")}"]`)).toHaveCount(1);
});

test("uploading pictures puts them in storage and on the website straight away", async ({
  page,
}) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await expect(page.locator(`img[src="${g("keep.jpg")}"]`)).toHaveCount(1);
  // A real 40×30 PNG made in the browser, so the admin's resizing step runs as it does for a phone photo.
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 30;
    c.getContext("2d")!.fillRect(0, 0, 40, 30);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles([
      { name: "Group Photo.png", mimeType: "image/png", buffer: Buffer.from(png) },
      { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
    ]);
  await expect(page.getByText("1 photo uploaded and now on the website.")).toBeVisible();
  await expect(page.getByText(/notes\.pdf is not a JPG, PNG or WebP picture/)).toBeVisible();
  const live = be.db.site_content!.find((r) => r.key === "gallery")!.value as Array<{
    src: string;
  }>;
  expect(live).toHaveLength(3);
  const name = live.at(-1)!.src.split("/gallery/")[1]!;
  expect(be.db["storage:gallery"]!.map((f) => f.name)).toContain(decodeURIComponent(name));
});

// ---------------------------------------------------------------------------------------------------------------
// Deleting a picture's file is only reported as done when storage confirms it removed that file. Storage can answer
// "OK" and remove nothing (e.g. without permission to see the file), so an answer without an error is not proof.
// ---------------------------------------------------------------------------------------------------------------
const GAL_NOT_CONFIRMED =
  "Picture removed from the website, but deleting its file from storage could not be confirmed.";
const POS_NOT_CONFIRMED =
  "Poster removed from the Packages page, but deleting its file from storage could not be confirmed.";

/** A gallery picture that no restorable version uses any more, so its file is due to be deleted. */
function onlyLivePicture(be: FakeBackend) {
  be.db["storage:gallery"]!.push({ name: "only-live.jpg" });
  const live = be.db.site_content!.find((r) => r.key === "gallery")!;
  live.value = [
    ...(live.value as object[]),
    { src: g("only-live.jpg"), caption: { en: "", ur: "" }, season: "" },
  ];
  for (let i = 0; i < 30; i++)
    be.db.site_content_history!.push({
      id: 700 + i,
      key: "gallery",
      value: [{ src: g("keep.jpg") }],
      saved_at: `2026-10-11T11:${String(i).padStart(2, "0")}:00+00:00`,
      saved_by_email: ADMIN_EMAIL,
    });
}

/** One package poster, live, in storage and in no saved version. */
function onePoster(be: FakeBackend) {
  be.db["storage:gallery"]!.push({ name: "posters/nov.jpg" });
  be.db.site_content!.find((r) => r.key === "posters")!.value = [
    { src: g("posters/nov.jpg"), title: "November" },
  ];
}

const storedFiles = (be: FakeBackend) => be.db["storage:gallery"]!.map((f) => f.name);
const liveList = (be: FakeBackend, key: string) =>
  (be.db.site_content!.find((r) => r.key === key)!.value as Array<{ src: string }>).map(
    (x) => x.src,
  );

async function deletePicture(
  page: import("@playwright/test").Page,
  src: string,
  yes = "Yes, delete",
) {
  const card = page.getByRole("listitem").filter({ has: page.locator(`img[src="${src}"]`) });
  await card.getByRole("button", { name: /^(Delete|حذف کریں)$/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: yes }).click();
}

test("a confirmed file deletion shows no warning", async ({ page }) => {
  const be = new FakeBackend();
  onlyLivePicture(be);
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await deletePicture(page, g("only-live.jpg"));
  await expect.poll(() => storedFiles(be)).not.toContain("only-live.jpg");
  await expect(page.getByText("Saved").first()).toBeVisible();
  await expect(page.getByText(GAL_NOT_CONFIRMED)).toHaveCount(0);
});

test("if storage answers OK but doesn't remove the file, the admin is told deletion was not confirmed", async ({
  page,
}) => {
  const be = new FakeBackend({ keepFiles: new Set(["only-live.jpg"]) });
  onlyLivePicture(be);
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await deletePicture(page, g("only-live.jpg"));
  await expect(page.getByText(GAL_NOT_CONFIRMED)).toBeVisible();
  // The website no longer shows it; the file is still stored.
  await expect(page.locator(`img[src="${g("only-live.jpg")}"]`)).toHaveCount(0);
  expect(liveList(be, "gallery")).not.toContain(g("only-live.jpg"));
  expect(storedFiles(be)).toContain("only-live.jpg");
});

test("if storage reports an error, the deletion is likewise reported as not confirmed", async ({
  page,
}) => {
  const be = new FakeBackend();
  onlyLivePicture(be);
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await expect(page.locator(`img[src="${g("only-live.jpg")}"]`)).toHaveCount(1);
  be.opts.fail = new Set(["storage:gallery"]);
  await deletePicture(page, g("only-live.jpg"));
  await expect(page.getByText(GAL_NOT_CONFIRMED)).toBeVisible();
  expect(liveList(be, "gallery")).not.toContain(g("only-live.jpg"));
  expect(storedFiles(be)).toContain("only-live.jpg");
});

test("a file kept on purpose for older versions is not reported as a failed deletion", async ({
  page,
}) => {
  const be = new FakeBackend();
  let deleteCalls = 0;
  page.on("request", (r) => {
    if (r.method() === "DELETE" && r.url().endsWith("/storage/v1/object/gallery")) deleteCalls++;
  });
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await deletePicture(page, g("old-shared.jpg"));
  await expect(page.locator(`img[src="${g("old-shared.jpg")}"]`)).toHaveCount(0);
  await expect(page.getByText("Saved").first()).toBeVisible();
  expect(storedFiles(be)).toContain("old-shared.jpg");
  expect(deleteCalls).toBe(0);
  await expect(page.getByText(GAL_NOT_CONFIRMED)).toHaveCount(0);
});

test("posters: a confirmed deletion removes the file without a warning", async ({ page }) => {
  const be = new FakeBackend();
  onePoster(be);
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await deletePicture(page, g("posters/nov.jpg"));
  await expect.poll(() => storedFiles(be)).not.toContain("posters/nov.jpg");
  expect(liveList(be, "posters")).toEqual([]);
  await expect(page.getByText(POS_NOT_CONFIRMED)).toHaveCount(0);
});

test("posters: storage answering OK without removing the file is reported as not confirmed", async ({
  page,
}) => {
  const be = new FakeBackend({ keepFiles: new Set(["posters/nov.jpg"]) });
  onePoster(be);
  await useFakeBackend(page, be);
  await page.goto("/admin#gallery");
  await deletePicture(page, g("posters/nov.jpg"));
  await expect(page.getByText(POS_NOT_CONFIRMED)).toBeVisible();
  expect(liveList(be, "posters")).toEqual([]);
  expect(storedFiles(be)).toContain("posters/nov.jpg");
});

test("the not-confirmed message is shown in Urdu too", async ({ page }) => {
  const be = new FakeBackend({ keepFiles: new Set(["only-live.jpg"]) });
  onlyLivePicture(be);
  await useFakeBackend(page, be, "ur");
  await page.goto("/admin#gallery");
  await deletePicture(page, g("only-live.jpg"), "ہاں، حذف کریں");
  await expect(
    page.getByText(
      "تصویر ویب سائٹ سے ہٹا دی گئی، لیکن اسٹوریج سے اس کی فائل حذف ہونے کی تصدیق نہیں ہو سکی۔",
    ),
  ).toBeVisible();
  expect(storedFiles(be)).toContain("only-live.jpg");
});

test("the privacy page opens from the enquiry form and the footer, in English and Urdu", async ({
  page,
}) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/contact");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Read how we handle your details" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy");
  await expect(page.getByRole("heading", { name: "What we collect" })).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Privacy" })).toBeVisible();
  await page.getByRole("link", { name: "اردو", exact: true }).first().click();
  await expect(page).toHaveURL(/\/ur\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("پرائیویسی");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});
