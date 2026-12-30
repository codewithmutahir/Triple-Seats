import { afterEach, describe, expect, it } from "vitest";
import { cleanCatererName, resendFromEmailFor } from "./mail";

const ORIGINAL = process.env.RESEND_FROM_EMAIL;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = ORIGINAL;
});

describe("resendFromEmailFor", () => {
  it("uses caterer name with the env address", () => {
    process.env.RESEND_FROM_EMAIL = "Tripeseats <quotes@mail.example.com>";
    expect(resendFromEmailFor("Sunset Catering")).toBe("Sunset Catering <quotes@mail.example.com>");
  });

  it("accepts a bare address in env", () => {
    process.env.RESEND_FROM_EMAIL = "quotes@mail.example.com";
    expect(resendFromEmailFor("Sunset Catering")).toBe("Sunset Catering <quotes@mail.example.com>");
  });

  it("never uses the platform name as display name", () => {
    process.env.RESEND_FROM_EMAIL = "Tripeseats <quotes@mail.example.com>";
    expect(resendFromEmailFor("   ")).toBe("Catering Team <quotes@mail.example.com>");
    expect(resendFromEmailFor(null)).toBe("Catering Team <quotes@mail.example.com>");
    expect(resendFromEmailFor("Tripeseats")).toBe("Tripeseats <quotes@mail.example.com>");
  });

  it("strips header-breaking characters from the name", () => {
    process.env.RESEND_FROM_EMAIL = "Tripeseats <quotes@mail.example.com>";
    expect(resendFromEmailFor('Evil <x>"\r\nBcc')).toBe("Evil xBcc <quotes@mail.example.com>");
  });
});

describe("cleanCatererName", () => {
  it("returns null for empty input", () => {
    expect(cleanCatererName("  ")).toBeNull();
    expect(cleanCatererName(undefined)).toBeNull();
  });
});
