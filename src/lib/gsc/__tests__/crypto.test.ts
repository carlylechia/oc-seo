import { describe, it, expect } from "vitest";
import { encryptToken, decryptToken, safeEqual, TokenEncryptionError } from "@/lib/gsc/crypto";

const SECRET = "a-sufficiently-long-passphrase-for-tests";
const OTHER_SECRET = "a-completely-different-passphrase-x";

describe("encryptToken / decryptToken", () => {
  it("round-trips a token", () => {
    const token = "1//0gRefreshTokenValueWithSlashes";
    const encrypted = encryptToken(token, SECRET);
    expect(decryptToken(encrypted, SECRET)).toBe(token);
  });

  it("never stores the token in plaintext", () => {
    const token = "super-secret-refresh-token";
    const encrypted = encryptToken(token, SECRET);
    expect(encrypted).not.toContain(token);
    expect(encrypted).not.toContain("secret");
  });

  it("uses a fresh IV each time, so identical tokens differ on disk", () => {
    const token = "same-token";
    expect(encryptToken(token, SECRET)).not.toBe(encryptToken(token, SECRET));
  });

  it("tags the format with a version", () => {
    expect(encryptToken("t", SECRET).startsWith("v1:")).toBe(true);
  });

  it("refuses to decrypt with the wrong key", () => {
    const encrypted = encryptToken("token", SECRET);
    expect(() => decryptToken(encrypted, OTHER_SECRET)).toThrow(TokenEncryptionError);
  });

  it("detects tampering rather than returning garbage", () => {
    const encrypted = encryptToken("token", SECRET);
    const parts = encrypted.split(":");
    // Flip a byte in the ciphertext.
    const flipped = [
      parts[0],
      parts[1],
      parts[2],
      Buffer.from("different").toString("base64url"),
    ].join(":");

    // GCM's auth tag must reject this.
    expect(() => decryptToken(flipped, SECRET)).toThrow(TokenEncryptionError);
  });

  it("rejects a malformed payload", () => {
    // Wrong segment count.
    expect(() => decryptToken("not-a-token", SECRET)).toThrow(/malformed/);
    // Right shape, unknown version.
    expect(() => decryptToken("v2:a:b:c", SECRET)).toThrow(/Unsupported token version/);
  });

  it("requires a secret of adequate length", () => {
    expect(() => encryptToken("token", "short")).toThrow(/at least 16/);
    expect(() => encryptToken("token", "")).toThrow(/at least 16/);
  });

  it("handles an empty string and unicode", () => {
    expect(decryptToken(encryptToken("", SECRET), SECRET)).toBe("");
    const unicode = "tökén-ünïcode-🔐";
    expect(decryptToken(encryptToken(unicode, SECRET), SECRET)).toBe(unicode);
  });
});

describe("safeEqual", () => {
  it("matches equal strings", () => {
    expect(safeEqual("abc123", "abc123")).toBe(true);
  });

  it("rejects different strings and length mismatches without throwing", () => {
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcdef")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});