import { expect, test } from "./test";
import { FakeBackend, useFakeBackend } from "./fake-backend";

const ENQUIRY = "00000000-0000-4000-8000-0000000000a1";

function withAssistant() {
  const be = new FakeBackend();
  const at = new Date().toISOString();
  be.db.assistant_settings = [{ id: 1, enabled: false, channels: ["whatsapp", "messenger", "instagram"] }];
  be.db.enquiries!.unshift({
    id: ENQUIRY, created_at: at, name: "Bilal Ahmed", phone: "Not given", package: "Umrah, 15 days", travellers: 4, preferred_month: "Ramadan 2027",
    message: "Instagram: Ready to send documents.\nWants 15 days in Ramadan for 4 people.", language: "en", status: "new", admin_note: null,
  });
  be.db.assistant_conversations = [
    { id: "c1", channel: "instagram", contact_name: "Bilal Ahmed", phone: null, status: "human", summary: "Ready to book 15 days in Ramadan for 4.", enquiry_id: ENQUIRY, last_message_at: at },
    { id: "c2", channel: "whatsapp", contact_name: "Sana", phone: "923001112233", status: "assistant", summary: "Asking about March prices.", enquiry_id: null, last_message_at: at },
  ];
  be.db.assistant_messages = [
    { id: 1, conversation_id: "c1", role: "customer", body: "Ramzan mein 15 din, 4 log" },
    { id: 2, conversation_id: "c1", role: "assistant", body: "Ji zaroor. Aap ko kaun sa room chahiye?" },
  ];
  return be;
}

test("staff switch the assistant on, take over a chat, and read the chat behind an enquiry", async ({ page }) => {
  const be = withAssistant();
  await useFakeBackend(page, be);
  await page.goto("/admin#enquiries");
  await page.getByRole("button", { name: "Turn on" }).click({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Turn off" })).toBeVisible();
  expect(be.db.assistant_settings![0]!["enabled"]).toBe(true);

  await page.getByRole("button", { name: "Enquiry assistant" }).click();
  await page.getByRole("button", { name: "I'll answer" }).click();
  await expect(page.getByRole("button", { name: "Let the assistant answer" })).toHaveCount(2);
  expect(be.db.assistant_conversations!.find((c) => c["id"] === "c2")!["status"]).toBe("human");
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/panel.png` });

  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("Ji zaroor. Aap ko kaun sa room chahiye?")).toBeVisible();
  // No number to open WhatsApp with, so the reply is in Meta's inbox.
  await expect(page.locator("#admin-main").getByRole("button", { name: "Reply on WhatsApp" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open Facebook and Instagram inbox" })).toBeVisible();
  if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/chat.png`, fullPage: true });
});

test("nothing is shown until the assistant's tables exist", async ({ page }) => {
  await useFakeBackend(page, new FakeBackend());
  await page.goto("/admin#enquiries");
  await expect(page.getByRole("heading", { name: "Enquiries" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Enquiry assistant")).toHaveCount(0);
});
