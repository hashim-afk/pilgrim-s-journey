import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifySave,
  enquiryRow,
  enquirySignature,
  isAlreadySaved,
  nameIsValid,
  newEnquiryId,
  phoneIsValid,
} from "./enquiry-submit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const dup = (status: number, constraint = "enquiries_pkey") => ({
  status,
  error: {
    code: "23505",
    message: `duplicate key value violates unique constraint "${constraint}"`,
  },
});

describe("contact enquiry: validation of trimmed values", () => {
  it("rejects names and phone numbers made only of spaces", () => {
    expect(nameIsValid("     ")).toBe(false);
    expect(nameIsValid("")).toBe(false);
    expect(phoneIsValid("          ")).toBe(false); // ten spaces matched the old browser pattern
    expect(phoneIsValid("  \t  ")).toBe(false);
  });
  it("accepts real names and numbers, with spaces around them", () => {
    expect(nameIsValid("  Bilal Ahmed ")).toBe(true);
    expect(phoneIsValid(" 0300-1234567 ")).toBe(true);
    expect(phoneIsValid("+92 300 1234567")).toBe(true);
  });
  it("rejects a phone without enough digits or with other characters", () => {
    expect(phoneIsValid("----------")).toBe(false);
    expect(phoneIsValid("0300-12")).toBe(false);
    expect(phoneIsValid("0300-123456a")).toBe(false);
  });
  it("rejects a name over the database's 120 characters", () => {
    expect(nameIsValid("a".repeat(121))).toBe(false);
    expect(nameIsValid("a".repeat(120))).toBe(true);
  });
});

describe("contact enquiry: the saved row", () => {
  it("is trimmed and limited exactly as before, with the stable id", () => {
    const d = new FormData();
    d.set("name", "  Bilal Ahmed  ");
    d.set("phone", " 0300-1112223 ");
    d.set("package", "Standard Umrah");
    d.set("travellers", "3");
    d.set("month", "2027-01");
    d.set("message", "  ");
    expect(enquiryRow("id-1", d, "ur")).toEqual({
      id: "id-1",
      name: "Bilal Ahmed",
      phone: "0300-1112223",
      package: "Standard Umrah",
      travellers: 3,
      preferred_month: "2027-01",
      message: null,
      language: "ur",
    });
  });
  it("the same details give the same signature; any change gives another", () => {
    const d = new FormData();
    d.set("name", "A");
    d.set("phone", "0300-1112223");
    const { id: _a, ...one } = enquiryRow("x", d, "en");
    const { id: _b, ...same } = enquiryRow("y", d, "en");
    expect(enquirySignature(one)).toBe(enquirySignature(same));
    d.set("travellers", "2");
    const { id: _c, ...changed } = enquiryRow("x", d, "en");
    expect(enquirySignature(changed)).not.toBe(enquirySignature(one));
  });
});

describe("contact enquiry: stable id", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is a v4 uuid, different every time", () => {
    const a = newEnquiryId();
    expect(a).toMatch(UUID);
    expect(newEnquiryId()).not.toBe(a);
  });
  it("still works where crypto.randomUUID is missing (plain http)", () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: (b: Uint8Array) => real.getRandomValues(b) });
    expect(newEnquiryId()).toMatch(UUID);
  });
});

describe("contact enquiry: what the save reply means", () => {
  it("saved: no error", () => {
    expect(classifySave({ status: 201, error: null })).toBe("saved");
  });
  it("saved: the same id already exists (an earlier attempt was saved), as PostgREST (409) and the fake (400) answer", () => {
    expect(classifySave(dup(409))).toBe("saved");
    expect(classifySave(dup(400))).toBe("saved");
    expect(isAlreadySaved(dup(409))).toBe(true);
  });
  it("failed, not saved: a duplicate on any OTHER unique constraint proves nothing about this enquiry", () => {
    expect(classifySave(dup(409, "enquiries_phone_key"))).toBe("failed");
  });
  it("failed: the database refused it (check, permission)", () => {
    expect(classifySave({ status: 400, error: { code: "23514", message: "check" } })).toBe(
      "failed",
    );
    expect(classifySave({ status: 403, error: { code: "42501", message: "rls" } })).toBe("failed");
  });
  it("uncertain: no answer, a gateway error, or a server error without a database code", () => {
    expect(classifySave(null)).toBe("uncertain");
    expect(classifySave({ status: 0, error: { message: "TypeError: Failed to fetch" } })).toBe(
      "uncertain",
    );
    expect(classifySave({ status: 504, error: { message: "timeout" } })).toBe("uncertain");
    expect(classifySave({ status: 500, error: { message: "internal error" } })).toBe("uncertain");
  });
});
