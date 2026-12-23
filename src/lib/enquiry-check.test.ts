import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { solveChallenge, stillUsable } from "./enquiry-check";

const make = (number: number, max: number) => ({
  salt: "ab.1.",
  signature: "s",
  max,
  challenge: createHash("sha256").update(`ab.1.${number}`).digest("hex"),
});

describe("enquiry check", () => {
  it.each([0, 499, 500, 1234])("finds the number %i, also at the edges", async (n) => {
    expect((await solveChallenge(make(n, 1234))).number).toBe(n);
  });
  it("gives up when no number fits", async () => {
    await expect(solveChallenge(make(1235, 1234))).rejects.toThrow();
  });
  it("doesn't reuse an answer older than 20 minutes", () => {
    const answer = { salt: "", challenge: "", signature: "", number: 1 };
    expect(stillUsable(null)).toBe(false);
    expect(stillUsable({ answer, at: 0 }, 19 * 60_000)).toBe(true);
    expect(stillUsable({ answer, at: 0 }, 21 * 60_000)).toBe(false);
  });
});
