import { describe, expect, it } from "vitest";
import { writeOutcomeUnknown } from "./write-outcome";

describe("is a failed write's outcome known?", () => {
  it("an ordinary database rejection (constraint, permission, rule): definitely not applied", () => {
    expect(writeOutcomeUnknown({ status: 409, error: { code: "23505" } })).toBe(false); // unique violation
    expect(writeOutcomeUnknown({ status: 400, error: { code: "23514" } })).toBe(false); // check constraint
    expect(writeOutcomeUnknown({ status: 403, error: { code: "42501" } })).toBe(false); // permission
    expect(writeOutcomeUnknown({ status: 400, error: { code: "P0001" } })).toBe(false); // raised by a rule
    expect(writeOutcomeUnknown({ status: 500, error: { code: "23502" } })).toBe(false); // SQLSTATE on a 500
  });

  it("a refusal below 500 without a code (e.g. an expired sign-in at the gateway): definitely not applied", () => {
    expect(writeOutcomeUnknown({ status: 401, error: {} })).toBe(false);
    expect(
      writeOutcomeUnknown({ status: 429, error: { message: "Too many requests" } as never }),
    ).toBe(false);
  });

  // N1: a success status that still comes with an error, e.g. a 2xx whose body isn't valid JSON (supabase-js then
  // reports error = { message: <body> } and keeps the 2xx status). Something answered "success": the write may well
  // have been applied, so it must not count as a definite failure.
  it.each([
    ["200 with an unreadable body", { status: 200, error: { message: "<html>OK</html>" } }],
    ["201 with an unreadable body", { status: 201, error: { message: "created?" } }],
    ["204 with an error", { status: 204, error: { message: "" } }],
    ["a 3xx with an error", { status: 302, error: { message: "moved" } }],
    ["a 2xx with an error that even carries a SQLSTATE", { status: 200, error: { code: "23505" } }],
  ])("unknown: %s", (_label, reply) => {
    expect(writeOutcomeUnknown(reply as never)).toBe(true);
  });

  it.each([
    ["the connection failed or timed out (status 0)", { status: 0, error: { code: "" } }],
    ["no status at all", { error: { code: "23505" } }],
    ["request timeout", { status: 408, error: { code: "23505" } }],
    ["the client closed the request (499)", { status: 499, error: {} }],
    ["bad gateway", { status: 502, error: {} }],
    ["service unavailable, even with a code", { status: 503, error: { code: "PGRST001" } }],
    ["gateway timeout", { status: 504, error: {} }],
    ["a server error that isn't from the database", { status: 500, error: { code: null } }],
    ["a 5xx with a non-PostgreSQL code", { status: 500, error: { code: "PGRST000" } }],
    ["a 5xx with a made-up code", { status: 520, error: { code: "upstream_error" } }],
    ["a 5xx with a numeric code", { status: 500, error: { code: 500 } }],
    ["a 524 (origin timed out) with a numeric code", { status: 524, error: { code: 524 } }],
    ["connection failure (class 08)", { status: 500, error: { code: "08006" } }],
    ["server shut down (class 57)", { status: 500, error: { code: "57P01" } }],
    ["statement cancelled (class 57)", { status: 500, error: { code: "57014" } }],
    ["insufficient resources (class 53)", { status: 500, error: { code: "53100" } }],
    ["system error (class 58)", { status: 500, error: { code: "58030" } }],
    ["internal error (class XX)", { status: 500, error: { code: "XX000" } }],
    ["a lower-case look-alike code", { status: 500, error: { code: "23505x" } }],
  ])("unknown: %s", (_label, reply) => {
    expect(writeOutcomeUnknown(reply as never)).toBe(true);
  });

  it("no reply at all (the call threw): unknown", () => {
    expect(writeOutcomeUnknown(null)).toBe(true);
  });

  it("a successful reply is not a failure", () => {
    expect(writeOutcomeUnknown({ status: 200, error: null })).toBe(false);
  });
});
