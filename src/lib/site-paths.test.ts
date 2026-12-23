import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { ur } from "@/i18n/ur";
import { hotelSlugs, langPath, publicPaths, splitLang } from "./site-paths";

describe("English and Urdu page addresses", () => {
  it("go there and back for every public page", () => {
    for (const p of publicPaths) {
      expect(splitLang(langPath(p, "ur"))).toEqual({ lang: "ur", path: p });
      expect(splitLang(p)).toEqual({ lang: "en", path: p });
    }
    expect(langPath("/", "ur")).toBe("/ur");
  });

  it("leave other addresses alone", () => {
    for (const p of ["/ur/admin", "/ur/nope", "/urdu", "/admin"]) {
      expect(splitLang(p)).toEqual({ lang: "en", path: p });
      expect(langPath(p, "ur")).toBe(p);
    }
  });

  it("include every page in src/routes, so none is missing from the sitemap", () => {
    const pages = readdirSync("src/routes")
      .filter((f) => f.endsWith(".tsx") && !["__root.tsx", "admin.tsx"].includes(f))
      .map((f) => "/" + f.replace(/\.tsx$/, "").replace(/(^|\.)index$/, "").replaceAll(".", "/"))
      // One file serves every hotel page.
      .flatMap((p) => (p === "/hotels/$slug" ? hotelSlugs.map((s) => `/hotels/${s}`) : [p]));
    expect(pages.sort()).toEqual([...publicPaths].sort());
  });

  it("have titles and descriptions short enough for Google's results", () => {
    for (const t of [en, ur]) {
      for (const [page, s] of Object.entries(t.seo)) {
        expect(s.title.length, page).toBeLessThanOrEqual(62);
        expect(s.description.length, page).toBeLessThanOrEqual(160);
      }
    }
  });
});
