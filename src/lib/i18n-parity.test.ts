import { describe, expect, it } from "vitest";
import { adminDicts } from "./admin-i18n";

// Regression: every admin text exists in English and Urdu, and both use the same {placeholders},
// so no screen shows an English fallback or a broken "{amount}" in Urdu.
const holes = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(",");

describe("admin English and Urdu texts", () => {
  const en = adminDicts.en as Record<string, string>;
  const ur = adminDicts.ur as Record<string, string>;
  it("every key has a non-empty Urdu text", () => {
    const missing = Object.keys(en).filter((k) => typeof ur[k] !== "string" || !ur[k]!.trim());
    expect(missing).toEqual([]);
  });
  it("placeholders match in both languages", () => {
    const wrong = Object.keys(en).filter(
      (k) => typeof en[k] === "string" && holes(en[k]!) !== holes(ur[k] ?? ""),
    );
    expect(wrong).toEqual([]);
  });
  it("the new 2026-10-12 messages are written in Urdu script, not copied English", () => {
    for (const k of [
      "tryAgain",
      "loadFailTitle",
      "contentFailTitle",
      "contentConflict",
      "acPayTooMuch",
      "acPayCancelled",
      "galRestoreMissing",
      "tkNoMatch",
    ]) {
      expect(ur[k], k).toMatch(/[؀-ۿ]/);
    }
  });
});
