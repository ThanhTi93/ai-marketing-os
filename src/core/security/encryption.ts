import "server-only";
import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const VERSION_PREFIX = "v1";
const HEX_PATTERN = /^[0-9a-fA-F]*$/;

function parseMasterKey(hexKey: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error(
      "Encryption master key must be a 64-character hex string (32 bytes).",
    );
  }
  return Buffer.from(hexKey, "hex");
}

function isValidHex(value: string): boolean {
  return value.length % 2 === 0 && HEX_PATTERN.test(value);
}

export function encryptSecret(plaintext: string, masterKeyHex: string): string {
  const key = parseMasterKey(masterKeyHex);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString("hex"),
    authTag.toString("hex"),
    encrypted.toString("hex"),
  ].join(":");
}

export function decryptSecret(payload: string, masterKeyHex: string): string {
  const key = parseMasterKey(masterKeyHex);
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error("Unsupported or malformed encrypted payload format.");
  }

  const [, ivHex, authTagHex, cipherHex] = parts;
  if (
    !ivHex ||
    !authTagHex ||
    cipherHex === undefined ||
    !isValidHex(ivHex) ||
    !isValidHex(authTagHex) ||
    !isValidHex(cipherHex)
  ) {
    throw new Error("Malformed encrypted payload hex components.");
  }

  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(cipherHex, "hex");

  if (
    iv.length !== IV_LENGTH_BYTES ||
    authTag.length !== AUTH_TAG_LENGTH_BYTES
  ) {
    throw new Error("Invalid IV or authentication tag length.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
