import { describe, it, expect } from "vitest";
import {
  generateNumericOtp,
  hashOtpCode,
  verifyOtpHash,
  normalizeBrazilianPhone,
  maskEmail,
  maskPhone,
} from "../../src/modules/captacao/otp.utils.js";

describe("Captação OTP & Phone Utils", () => {
  it("generates a 6-digit numeric OTP string", () => {
    for (let i = 0; i < 20; i++) {
      const code = generateNumericOtp(6);
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  it("hashes and verifies OTP bound to profileId and target email", () => {
    const profileId = "11111111-1111-4000-8000-000000000001";
    const email = "Cliente@Pontus.com.br";
    const code = "482910";

    const hash = hashOtpCode(code, profileId, email);
    expect(hash).toHaveLength(64);
    expect(verifyOtpHash("482910", profileId, "cliente@pontus.com.br", hash)).toBe(true);
    expect(verifyOtpHash("000000", profileId, email, hash)).toBe(false);
    expect(verifyOtpHash(code, profileId, "outro@pontus.com.br", hash)).toBe(false);
    expect(verifyOtpHash(code, "22222222-2222-4000-8000-000000000002", email, hash)).toBe(false);
  });

  it("normalizes valid Brazilian mobile and landline numbers to E.164", () => {
    expect(normalizeBrazilianPhone("(11) 98765-4321")).toEqual({
      isValid: true,
      e164: "+5511987654321",
    });

    expect(normalizeBrazilianPhone("+55 21 91234-5678")).toEqual({
      isValid: true,
      e164: "+5521912345678",
    });

    expect(normalizeBrazilianPhone("47 3322-1100")).toEqual({
      isValid: true,
      e164: "+554733221100",
    });
  });

  it("rejects invalid DDD, non-9 mobile numbers, and repeated digits", () => {
    expect(normalizeBrazilianPhone("(05) 98765-4321").isValid).toBe(false);
    expect(normalizeBrazilianPhone("(11) 88765-4321").isValid).toBe(false);
    expect(normalizeBrazilianPhone("(11) 99999-9999").isValid).toBe(false);
    expect(normalizeBrazilianPhone("12345").isValid).toBe(false);
  });

  it("masks emails and Brazilian phone numbers cleanly", () => {
    expect(maskEmail("guilherme@gmail.com")).toBe("gu***@gmail.com");
    expect(maskPhone("+5511987654321")).toBe("(11) *****-4321");
  });
});
