import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Encrypts OAuth refresh tokens at rest.
 *
 * A refresh token is a long-lived credential for the client's Search Console
 * property. Storing one in plaintext in a database means a backup, a SQL dump,
 * or a compromised query is a permanent compromise of the client's account.
 * AES-256-GCM gives confidentiality plus an auth tag, so a tampered ciphertext
 * fails loudly rather than decrypting to garbage.
 *
 * Format: `v1:<iv>:<authTag>:<ciphertext>` — all base64url. The version prefix
 * leaves room to rotate the algorithm or key without ambiguity.
 */

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_LENGTH = 12; // 96 bits, the GCM-recommended size
const KEY_LENGTH = 32;

export class TokenEncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenEncryptionError";
  }
}

/**
 * Derive a 32-byte key from the configured secret.
 *
 * SHA-256 is used so the operator can supply any length passphrase. A passphrase
 * of real entropy is still required — this normalises length, it does not
 * invent strength.
 */
function deriveKey(secret: string): Buffer {
  if (!secret || secret.length < 16) {
    throw new TokenEncryptionError(
      "GSC_TOKEN_SECRET must be set to a passphrase of at least 16 characters.",
    );
  }
  return createHash("sha256").update(secret).digest();
}

/** Encrypt a refresh token for storage. */
export function encryptToken(plaintext: string, secret: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}

/** Decrypt a stored refresh token. Throws if the ciphertext was tampered with. */
export function decryptToken(payload: string, secret: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new TokenEncryptionError("Stored token is malformed.");
  }

  const [version, ivRaw, tagRaw, ciphertextRaw] = parts as [string, string, string, string];
  if (version !== VERSION) {
    throw new TokenEncryptionError(`Unsupported token version: ${version}`);
  }

  try {
    const key = deriveKey(secret);
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivRaw, "base64url"));
    decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextRaw, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Deliberately vague: a wrong key and a tampered payload are indistinguishable
    // here, and the detail would tell an attacker which one they achieved.
    throw new TokenEncryptionError(
      "Could not decrypt token. The key may have changed, or the stored value was altered.",
    );
  }
}

/**
 * Constant-time string comparison for values that must not leak by timing,
 * such as verifying a returned `code` against a stored state nonce.
 */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);

  // timingSafeEqual throws on a length mismatch, so guard first. Length is not
  // a secret here (these are opaque tokens of known format).
  if (bufferA.length !== bufferB.length) return false;

  return timingSafeEqual(bufferA, bufferB);
}