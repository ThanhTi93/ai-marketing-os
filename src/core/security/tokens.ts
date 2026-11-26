import "server-only";
import crypto from "crypto";

export const SERVICE_TOKEN_PREFIX = "amos_sk_";

export interface GeneratedServiceToken {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}

export function hashServiceToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateServiceToken(): GeneratedServiceToken {
  const randomHex = crypto.randomBytes(32).toString("hex");
  const rawToken = `${SERVICE_TOKEN_PREFIX}${randomHex}`;
  const tokenPrefix = rawToken.slice(0, 16);
  const tokenHash = hashServiceToken(rawToken);

  return { rawToken, tokenPrefix, tokenHash };
}

export function verifyServiceTokenHash(
  rawToken: string,
  expectedHashHex: string,
): boolean {
  if (!rawToken.startsWith(SERVICE_TOKEN_PREFIX)) {
    return false;
  }
  if (!/^[0-9a-fA-F]{64}$/.test(expectedHashHex)) {
    return false;
  }
  const actualHash = Buffer.from(hashServiceToken(rawToken), "hex");
  const expectedHash = Buffer.from(expectedHashHex, "hex");
  if (actualHash.length !== expectedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualHash, expectedHash);
}
