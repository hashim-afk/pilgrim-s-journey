import type { Page } from "@playwright/test";

/**
 * UX audit (Nov 2026): history sections (payments, agency costs, documents, agency payments, statement) start folded.
 * Opens the one named, as a member of staff would with one tap. Does nothing if it is already open.
 */
export async function unfold(page: Page, title: string | RegExp) {
  const b = page.locator("#admin-main").getByRole("button", { name: title, expanded: false }).first();
  if (await b.count()) await b.click();
}
