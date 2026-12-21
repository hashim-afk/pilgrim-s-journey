import { describe, expect, it } from "vitest";
import { departureDay } from "./departure-day";

describe("departureDay", () => {
  it("reads the date as the Group dates form asks for it", () => {
    expect(departureDay("14 December 2026", "en")).toBe("14 Dec");
  });
  it("reads an ISO date", () => {
    expect(departureDay("2026-12-28", "en")).toBe("28 Dec");
  });
  it("shows text it cannot read as typed, never Invalid Date", () => {
    expect(departureDay("mid-January", "en")).toBe("mid-January");
  });
});
