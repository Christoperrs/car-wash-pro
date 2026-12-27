import { afterEach, describe, expect, it } from "vitest";
import {
  AuthConfigError,
  getAuthSecret,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../netlify/functions/lib/auth.mts";
import {
  escapeLike,
  maskName,
  maskPlate,
  parsePositiveInt,
  sanitizeCsvCell,
  validateStrongPassword,
  verifyCsrfOrigin,
} from "../netlify/functions/lib/security.mts";

describe("Security Hardening Library", () => {
  const originalContext = process.env.CONTEXT;
  const originalSecret = process.env.AUTH_SECRET;

  afterEach(() => {
    if (originalContext === undefined) delete process.env.CONTEXT;
    else process.env.CONTEXT = originalContext;

    if (originalSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalSecret;
  });

  it("enforces fail-closed AUTH_SECRET in production and deploy-preview", () => {
    process.env.CONTEXT = "production";
    delete process.env.AUTH_SECRET;
    expect(() => getAuthSecret()).toThrow(AuthConfigError);

    process.env.AUTH_SECRET = "too-short-secret";
    expect(() => getAuthSecret()).toThrow(AuthConfigError);

    const strong = "a".repeat(32);
    process.env.AUTH_SECRET = strong;
    expect(getAuthSecret()).toBe(strong);
  });

  it("hashes and verifies passwords with scrypt + timingSafeEqual", () => {
    const hash = hashPassword("StrongPass123");
    expect(hash).toContain(":");
    expect(verifyPassword("StrongPass123", hash)).toBe(true);
    expect(verifyPassword("WrongPass123", hash)).toBe(false);
    expect(verifyPassword("StrongPass123", "malformed")).toBe(false);
  });

  it("validates strong password policy", () => {
    expect(validateStrongPassword("short1A")).not.toBeNull();
    expect(validateStrongPassword("alllowercase123")).not.toBeNull();
    expect(validateStrongPassword("ALLUPPERCASE123")).not.toBeNull();
    expect(validateStrongPassword("NoDigitsHere")).not.toBeNull();
    expect(validateStrongPassword("ValidPass2026")).toBeNull();
  });

  it("signs, verifies, rejects tampered and expired session tokens", () => {
    process.env.AUTH_SECRET = "x".repeat(40);
    const token = signSessionToken({
      jti: "test-jti-1",
      userId: 1,
      tenantId: 1,
      tenantSlug: "prowash",
      email: "owner@example.com",
      name: "Owner",
      role: "owner",
    });

    const verified = verifySessionToken(token);
    expect(verified?.userId).toBe(1);
    expect(verified?.role).toBe("owner");

    // Tampered signature
    expect(verifySessionToken(token.slice(0, -2) + "AA")).toBeNull();

    // Expired token
    const expired = signSessionToken(
      {
        jti: "test-jti-exp",
        userId: 1,
        tenantId: 1,
        tenantSlug: "prowash",
        email: "owner@example.com",
        name: "Owner",
        role: "owner",
      },
      -1000
    );
    expect(verifySessionToken(expired)).toBeNull();
  });

  it("blocks cross-origin mutations via CSRF Origin check", () => {
    const sameOrigin = new Request("https://car-wash-pro.netlify.app/api/appointments", {
      method: "POST",
      headers: {
        host: "car-wash-pro.netlify.app",
        origin: "https://car-wash-pro.netlify.app",
      },
    });
    expect(verifyCsrfOrigin(sameOrigin)).toBeNull();

    const crossOrigin = new Request("https://car-wash-pro.netlify.app/api/appointments", {
      method: "POST",
      headers: {
        host: "car-wash-pro.netlify.app",
        origin: "https://evil.example.com",
      },
    });
    expect(verifyCsrfOrigin(crossOrigin)?.status).toBe(403);

    const getReq = new Request("https://car-wash-pro.netlify.app/api/services", {
      method: "GET",
      headers: { origin: "https://evil.example.com" },
    });
    expect(verifyCsrfOrigin(getReq)).toBeNull();
  });

  it("escapes LIKE wildcards and parses positive ints strictly", () => {
    expect(escapeLike("100%_test\\a")).toBe("100\\%\\_test\\\\a");
    expect(parsePositiveInt("42")).toBe(42);
    expect(parsePositiveInt("0")).toBeNull();
    expect(parsePositiveInt("-5")).toBeNull();
    expect(parsePositiveInt("12abc")).toBeNull();
  });

  it("masks customer PII for public tracking responses", () => {
    expect(maskName("John Doe")).toBe("J**n D*e");
    expect(maskPlate("B 1234 XYZ")).toBe("B ******YZ");
  });

  it("neutralizes CSV formula injection payloads", () => {
    expect(sanitizeCsvCell("=CMD|'/C calc'!A0")).toBe(`"'=CMD|'/C calc'!A0"`);
    expect(sanitizeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell("-100")).toBe(`"'-100"`);
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(sanitizeCsvCell('Normal "quoted" text')).toBe(`"Normal ""quoted"" text"`);
  });
});
