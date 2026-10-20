import { describe, expect, it } from "vitest";
import { duplicateKind, planRetry, sameVersion } from "./hotel-cleanup";

const A = "hotels/h/a.jpg";
const B = "hotels/h/b.jpg";
const U = "hotels/h/u.jpg";

describe("Try again: what may be removed", () => {
  it("fence failed: nothing is removed, everything stays listed", () => {
    expect(planRetry([A, U], [], { state: "failed", reason: "x" })).toEqual({
      remove: [],
      inUse: [],
      waiting: [],
      keep: [A, U],
    });
  });

  it("fenced: only files the hotel's photo list (as of the fence) doesn't use are removed", () => {
    expect(planRetry([A, U], [], { state: "fenced", images: [{ path: U, url: "u" }] })).toEqual({
      remove: [A],
      inUse: [U],
      waiting: [],
      keep: [],
    });
  });

  it("fenced: a new hotel that turned out saved uses its upload, so it is kept", () => {
    expect(planRetry([U], [U], { state: "fenced", images: [{ path: U, url: "u" }] }).inUse).toEqual(
      [U],
    );
  });

  it("no hotel found: files of an existing (deleted) hotel are removed", () => {
    expect(planRetry([A, B], [], { state: "absent" })).toEqual({
      remove: [A, B],
      inUse: [],
      waiting: [],
      keep: [],
    });
  });

  it("no hotel found: uploads of a new hotel whose save is unresolved are kept (it may still arrive)", () => {
    expect(planRetry([A, U], [U], { state: "absent" })).toEqual({
      remove: [A],
      inUse: [],
      waiting: [U],
      keep: [],
    });
  });

  it("a malformed photo list protects nothing extra but breaks nothing", () => {
    expect(planRetry([A], [], { state: "fenced", images: "oops" }).remove).toEqual([A]);
  });
});

describe("same version (updated_at)", () => {
  it("identical text", () =>
    expect(
      sameVersion("2026-10-20T01:23:45.678901+00:00", "2026-10-20T01:23:45.678901+00:00"),
    ).toBe(true));
  it("the same instant in another time zone or spelling", () => {
    expect(
      sameVersion("2026-10-20T13:57:39.353878+11:00", "2026-10-20T02:57:39.353878+00:00"),
    ).toBe(true);
    expect(sameVersion("2026-10-20T02:57:39.35+00:00", "2026-10-20T02:57:39.350000Z")).toBe(true);
    expect(sameVersion("2026-10-20T02:57:39+00", "2026-10-20T02:57:39.000000+00:00")).toBe(true);
  });
  it("one microsecond apart is a different version", () => {
    expect(
      sameVersion("2026-10-20T02:57:39.353878+00:00", "2026-10-20T02:57:39.353879+00:00"),
    ).toBe(false);
  });
  it("unparsable text only matches itself", () => {
    expect(sameVersion("", "2026-10-20T02:57:39+00:00")).toBe(false);
    expect(sameVersion("x", "y")).toBe(false);
  });
});

describe("which duplicate", () => {
  it("the hotel's id", () => {
    expect(
      duplicateKind({
        message: 'duplicate key value violates unique constraint "site_hotels_pkey"',
      }),
    ).toBe("id");
  });
  it("same name in the same city", () => {
    expect(
      duplicateKind({
        message: 'duplicate key value violates unique constraint "site_hotels_name_city_key"',
      }),
    ).toBe("listing");
  });
  it("anything else", () =>
    expect(duplicateKind({ message: "duplicate key", details: null })).toBe("other"));
});
