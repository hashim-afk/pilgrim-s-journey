import { describe, expect, it } from "vitest";
import { seasonPhase } from "./umrah-season";

describe("seasonPhase", () => {
  it("changes the day after each last date, in Pakistan time", () => {
    const at = (iso: string) => seasonPhase(new Date(iso));
    expect(at("2026-12-28T06:00:00Z")).toBe("open");
    expect(at("2027-03-09T18:59:00Z")).toBe("open");
    expect(at("2027-03-09T19:00:00Z")).toBe("entry");
    expect(at("2027-03-23T18:59:00Z")).toBe("entry");
    expect(at("2027-03-24T06:00:00Z")).toBe("leave");
    expect(at("2027-04-07T18:59:00Z")).toBe("leave");
    expect(at("2027-04-08T06:00:00Z")).toBe("over");
  });
});
