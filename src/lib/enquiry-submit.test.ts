import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifySave,
  enquiryRow,
  enquirySignature,
  isAlreadySaved,
  nameIsValid,
  newEnquiryId,
  normalizedPhone,
  phoneIsValid,
  rememberEnquiryId,
  rememberedEnquiryId,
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

describe("contact enquiry: Pakistani mobile numbers", () => {
  it.each([
    ["03001234567", "local, 11 digits"],
    ["+923001234567", "international"],
    ["0300 1234567", "local with a space"],
    ["0300-1234567", "local with a hyphen"],
    ["0300 - 123 - 4567", "local with spaces and hyphens"],
    ["+92 300 1234567", "international with spaces"],
    ["+92-300-1234567", "international with hyphens"],
    ["+92 300 123 4567", "international, 16 characters (refused by the old browser pattern)"],
    ["  03451234567  ", "spaces around it"],
    ["03991234567", "any 03 operator code"],
    ["0300 1234567\n", "a line break after it (trimmed)"],
  ])("accepts %s (%s)", (n) => {
    expect(phoneIsValid(n)).toBe(true);
    expect(normalizedPhone(n)).toMatch(/^(03\d{9}|\+923\d{9})$/);
  });
  it.each([
    ["0300123456", "local, 10 digits (incomplete)"],
    ["030012345678", "local, 12 digits"],
    ["+92300123456", "international, one digit short"],
    ["+9230012345678", "international, one digit too many"],
    ["3001234567", "without the leading 0"],
    ["923001234567", "92 without the +"],
    ["00923001234567", "00 instead of +"],
    ["+92 0300 1234567", "+92 and the leading 0 together"],
    ["04001234567", "wrong prefix 04"],
    ["0514853348", "a Rawalpindi landline"],
    ["+923101234567x", "trailing letter"],
    ["O3001234567", "letter O instead of zero"],
    ["0300-123ABCD", "letters in the number"],
    ["+44 7700 900123", "another country"],
    ["(0300) 1234567", "brackets"],
    ["0300.123.4567", "dots"],
    ["", "empty"],
    ["   -  - ", "only spaces and hyphens"],
  ])("refuses %s (%s)", (n) => {
    expect(phoneIsValid(n)).toBe(false);
  });
  it("refuses a valid number padded with so many spaces that it wouldn't fit the database's 40 characters", () => {
    expect(phoneIsValid("0 3 0 0 1 2 3 4 5 6 7")).toBe(true);
    expect(phoneIsValid(`0300${" ".repeat(40)}1234567`)).toBe(false);
  });
  it("keeps what the customer typed: normalizing is only for checking, the saved row is unchanged", () => {
    const d = new FormData();
    d.set("name", "A");
    d.set("phone", " +92 300-123 4567 ");
    expect(enquiryRow("x", d, "en").phone).toBe("+92 300-123 4567");
    expect(normalizedPhone(" +92 300-123 4567 ")).toBe("+923001234567");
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

describe("contact enquiry: the id remembered in this tab (reload after an unconfirmed save)", () => {
  const store = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      m,
    };
  };
  const ID = "0b6f3a44-5d1e-4c8a-9f2b-7e1d2c3b4a59";
  it("gives back the id for exactly the same details", () => {
    const s = store();
    rememberEnquiryId(ID, "sig-a", s);
    expect(rememberedEnquiryId("sig-a", s)).toBe(ID);
  });
  it("gives nothing for other details, so a different enquiry gets a new id", () => {
    const s = store();
    rememberEnquiryId(ID, "sig-a", s);
    expect(rememberedEnquiryId("sig-b", s)).toBeNull();
  });
  it("ignores a damaged or tampered value instead of reusing it", () => {
    const s = store();
    s.setItem("kh-enquiry-last", "{not json");
    expect(rememberedEnquiryId("sig-a", s)).toBeNull();
    s.setItem("kh-enquiry-last", JSON.stringify({ id: "not-a-uuid", signature: "sig-a" }));
    expect(rememberedEnquiryId("sig-a", s)).toBeNull();
    s.setItem("kh-enquiry-last", JSON.stringify([ID, "sig-a"]));
    expect(rememberedEnquiryId("sig-a", s)).toBeNull();
  });
  it("works without storage, and never throws when storage refuses", () => {
    expect(rememberedEnquiryId("sig-a", null)).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => rememberEnquiryId(ID, "sig-a", broken)).not.toThrow();
    expect(rememberedEnquiryId("sig-a", broken)).toBeNull();
  });
});

describe("contact enquiry: switching the site language is not a new enquiry", () => {
  it("the same details in English and in Urdu give the same signature (so the same id)", () => {
    const d = new FormData();
    d.set("name", "Bilal Ahmed");
    d.set("phone", "0300-1112223");
    d.set("travellers", "3");
    const { id: _a, ...english } = enquiryRow("x", d, "en");
    const { id: _b, ...urdu } = enquiryRow("x", d, "ur");
    expect(english.language).toBe("en");
    expect(urdu.language).toBe("ur");
    expect(enquirySignature(urdu)).toBe(enquirySignature(english));
  });
});
