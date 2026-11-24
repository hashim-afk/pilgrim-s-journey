import { describe, expect, it } from "vitest";
import { adminHash, parseAdminHash } from "./admin-route";
import { fill } from "./admin-i18n";

describe("admin address", () => {
  it("reads a section on its own", () => {
    expect(parseAdminHash("#invoices")).toEqual({ tab: "invoices", record: null });
    expect(parseAdminHash("")).toEqual({ tab: "overview", record: null });
    expect(parseAdminHash("#nonsense")).toEqual({ tab: "overview", record: null });
  });
  it("reads a record in sections that have records", () => {
    expect(parseAdminHash("#invoices/KH-2026-0018")).toEqual({ tab: "invoices", record: "KH-2026-0018" });
    expect(parseAdminHash("#tickets/abc/edit")).toEqual({ tab: "tickets", record: "abc/edit" });
    expect(parseAdminHash("#agency/5f2c")).toEqual({ tab: "agency", record: "5f2c" });
    expect(parseAdminHash("#enquiries/e1")).toEqual({ tab: "enquiries", record: "e1" });
  });
  it("ignores a record in sections without records", () => {
    expect(parseAdminHash("#reports/2026")).toEqual({ tab: "reports", record: null });
    expect(parseAdminHash("#invoices/")).toEqual({ tab: "invoices", record: null });
  });
  it("writes addresses that read back the same", () => {
    for (const [tab, rec] of [["invoices", "KH-2026-0018"], ["tickets", "a b/edit"], ["agency", null], ["overview", "x"]] as const) {
      const back = parseAdminHash(adminHash(tab, rec));
      expect(back.tab).toBe(tab);
      expect(back.record).toBe(tab === "overview" ? null : rec);
    }
  });
});

describe("plural texts", () => {
  it("picks one or many from the count", () => {
    expect(fill("{n} {n|ticket|tickets}", { n: 1 })).toBe("1 ticket");
    expect(fill("{n} {n|ticket|tickets}", { n: 0 })).toBe("0 tickets");
    expect(fill("{n} {n|ticket|tickets}", { n: 3 })).toBe("3 tickets");
    expect(fill("{a} {a|booking|bookings} · {b} {b|ticket|tickets}", { a: 1, b: 2 })).toBe("1 booking · 2 tickets");
  });
  it("leaves unknown placeholders alone", () => {
    expect(fill("{x|a|b} {y}", {})).toBe("{x|a|b} {y}");
  });
});
