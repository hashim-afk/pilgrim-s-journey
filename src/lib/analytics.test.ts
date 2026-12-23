import { describe, expect, it } from "vitest";
import { analyticsAllowed, contactEvent } from "./analytics";
import { business } from "./site-data";

describe("Google Analytics", () => {
  const site = "https://karwanehasnat.com";
  it("runs only on the live address, and only with an ID", () => {
    expect(analyticsAllowed("G-TEST", site, "karwanehasnat.com")).toBe(true);
    expect(analyticsAllowed("", site, "karwanehasnat.com")).toBe(false);
    for (const host of ["127.0.0.1", "karwan-e-hasnat.vercel.app", "preview.vercel.app"])
      expect(analyticsAllowed("G-TEST", site, host)).toBe(false);
  });
  it("counts contact links by kind, so an enquiry's name and phone in the link are never sent", () => {
    expect(contactEvent("https://wa.me/923154488600?text=Name%3A%20Ali")).toBe("whatsapp_click");
    expect(contactEvent("tel:0514853348")).toBe("phone_click");
    expect(contactEvent("mailto:a@b.com")).toBe("email_click");
    expect(contactEvent("/packages")).toBeNull();
  });
  it("the ID is empty or a real GA4 measurement ID", () => {
    expect(business.googleAnalyticsId).toMatch(/^(G-[A-Z0-9]+)?$/);
  });
});
