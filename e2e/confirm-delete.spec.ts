import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

// Decision D2: everything that can't be undone asks in one dialog, with "Keep it" first and focused.
test("deleting an enquiry asks first; Keep it (and Esc) change nothing; confirming deletes it", async ({ page }) => {
  const be = new FakeBackend();
  await useFakeBackend(page, be);
  await page.goto("/admin#enquiries");
  const row = page.getByRole("listitem").filter({ hasText: "Farah Qureshi" }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole("button", { name: /^Farah Qureshi/ }).click();

  await row.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("This can't be undone.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Farah Qureshi").first()).toBeVisible();

  await row.getByRole("button", { name: "Delete" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  expect((be.db.enquiries ?? []).some((e) => e.name === "Farah Qureshi")).toBe(true);

  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Farah Qureshi")).toHaveCount(0);
  expect((be.db.enquiries ?? []).some((e) => e.name === "Farah Qureshi")).toBe(false);
});
