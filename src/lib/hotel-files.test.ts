import { describe, expect, it } from "vitest";
import { evaluateRemoval, isOwnedHotelPhotoPath, splitOwned, stillUnused } from "./hotel-files";

const ID = "0b6f3c1e-8d2a-4f7e-9c11-2a3b4c5d6e7f";

describe("hotel photo ownership guard (I16)", () => {
  it("accepts only a file directly inside the hotel's own folder", () => {
    expect(isOwnedHotelPhotoPath(`hotels/${ID}/1729000000-front.jpg`, ID)).toBe(true);
  });

  it.each([
    ["the Hotels page's opening photo", "hotels/page/hero-al-kiswah-towers.jpg", "page"],
    ["a folder called page, any case", "hotels/Page/x.jpg", "Page"],
    ["another hotel's photo", `hotels/other-hotel/x.jpg`, ID],
    ["a Gallery picture", "keep.jpg", ID],
    ["a package poster", "posters/nov.jpg", ID],
    ["a sub-folder", `hotels/${ID}/deep/x.jpg`, ID],
    ["a parent-folder trick", `hotels/${ID}/../page/hero.jpg`, ID],
    ["the folder itself", `hotels/${ID}/`, ID],
    ["a dot file name", `hotels/${ID}/..`, ID],
    ["a back-slash", `hotels/${ID}/a\\b.jpg`, ID],
    ["a different prefix", `xhotels/${ID}/a.jpg`, ID],
    ["an empty hotel id", "hotels//a.jpg", ""],
    ["a hotel id with a slash", "hotels/a/b/c.jpg", "a/b"],
  ])("refuses %s", (_label, path, id) => {
    expect(isOwnedHotelPhotoPath(path, id)).toBe(false);
  });

  it("splits a list into owned and refused, without duplicates", () => {
    expect(
      splitOwned(ID, [
        `hotels/${ID}/a.jpg`,
        `hotels/${ID}/a.jpg`,
        "hotels/page/hero.jpg",
        "keep.jpg",
      ]),
    ).toEqual({ owned: [`hotels/${ID}/a.jpg`], refused: ["hotels/page/hero.jpg", "keep.jpg"] });
  });
});

describe("judging a storage removal by what it actually removed (I16)", () => {
  const asked = ["hotels/h/a.jpg", "hotels/h/b.jpg"];

  it("everything confirmed: nothing remaining", () => {
    expect(
      evaluateRemoval(asked, [{ name: "hotels/h/a.jpg" }, { name: "hotels/h/b.jpg" }], null),
    ).toEqual({
      removed: asked,
      remaining: [],
      error: null,
    });
  });

  it("a partial answer leaves the rest remaining", () => {
    expect(evaluateRemoval(asked, [{ name: "hotels/h/b.jpg" }], null)).toMatchObject({
      removed: ["hotels/h/b.jpg"],
      remaining: ["hotels/h/a.jpg"],
    });
  });

  it("'OK' with nothing removed (e.g. no permission) is NOT success", () => {
    expect(evaluateRemoval(asked, [], null).remaining).toEqual(asked);
    expect(evaluateRemoval(asked, null, null).remaining).toEqual(asked);
  });

  it("an error means nothing counts as removed", () => {
    expect(evaluateRemoval(asked, [{ name: "hotels/h/a.jpg" }], "Storage unavailable")).toEqual({
      removed: [],
      remaining: asked,
      error: "Storage unavailable",
    });
  });

  it("ignores malformed answers", () => {
    expect(evaluateRemoval(asked, [null, 3, { nope: 1 }, { name: 5 }], null).remaining).toEqual(
      asked,
    );
  });
});

describe("only files the hotel's current record doesn't use are clean-up candidates (I16)", () => {
  const paths = ["hotels/h/a.jpg", "hotels/h/b.jpg"];

  it("a hotel that no longer exists uses none of them", () => {
    expect(stillUnused(paths, null)).toEqual(paths);
  });

  it("files the current record uses are never candidates", () => {
    expect(stillUnused(paths, { images: [{ path: "hotels/h/b.jpg", url: "x" }] })).toEqual([
      "hotels/h/a.jpg",
    ]);
  });

  it("a malformed record protects nothing extra but breaks nothing", () => {
    expect(stillUnused(paths, { images: "oops" })).toEqual(paths);
  });
});
