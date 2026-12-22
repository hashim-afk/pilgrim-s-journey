import { describe, expect, it } from "vitest";
import {
  enquiryAlertEmail,
  monthLabel,
  whatsappFor,
  type AlertEnquiry,
} from "../../supabase/functions/enquiry-alert/email";

const enquiry: AlertEnquiry = {
  id: "11111111-1111-4111-8111-111111111111",
  created_at: "2026-12-22T20:30:00Z",
  name: "Ayesha Khan",
  phone: "0300-1234567",
  package: "Economy Umrah",
  travellers: 4,
  preferred_month: "2027-02",
  message: "Two rooms please",
  language: "ur",
};
const opts = { siteUrl: "https://example.com", lastBeforePause: false };

describe("enquiry alert email", () => {
  it("carries every detail, in Pakistan time, with links to reply and to the record", () => {
    const { subject, text, html } = enquiryAlertEmail(enquiry, opts);
    expect(subject).toBe("New enquiry: Ayesha Khan");
    for (const part of [
      "Name: Ayesha Khan",
      "Phone/WhatsApp: 0300-1234567",
      "Package: Economy Umrah",
      "Travellers: 4",
      "Preferred month: February 2027",
      "Message: Two rooms please",
      "Website language: Urdu",
      "23 Dec 2026, 01:30 (Pakistan time)",
      "https://wa.me/923001234567",
      "https://example.com/admin#enquiries/11111111-1111-4111-8111-111111111111",
    ])
      expect(text).toContain(part);
    expect(html).toContain('href="https://wa.me/923001234567"');
    expect(text).not.toContain("paused");
  });

  it("escapes what the visitor typed and keeps the subject on one line", () => {
    const { subject, html } = enquiryAlertEmail(
      { ...enquiry, name: "A\r\nBcc: x@example.com", message: "<img src=x onerror=alert(1)>" },
      opts,
    );
    expect(subject).toBe("New enquiry: A Bcc: x@example.com");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
  });

  it("copes with missing details and a number that isn't a Pakistani mobile", () => {
    const { text, html } = enquiryAlertEmail(
      {
        ...enquiry,
        phone: "javascript:1",
        package: null,
        travellers: null,
        preferred_month: null,
        message: null,
      },
      opts,
    );
    expect(text).toContain("Package: Not given");
    expect(text).toContain("Message: None");
    expect(html).not.toContain("wa.me");
  });

  it("says when alerts are about to pause", () => {
    expect(enquiryAlertEmail(enquiry, { ...opts, lastBeforePause: true }).text).toContain(
      "alerts are paused",
    );
  });

  it("reads the phone formats the form accepts", () => {
    expect(whatsappFor("+92 300 1234567")).toBe("https://wa.me/923001234567");
    expect(whatsappFor("051-4853348")).toBeNull();
    expect(monthLabel("sometime")).toBe("sometime");
  });
});
