import "server-only";
import crypto from "crypto";
import { UnauthorizedError, ValidationError } from "@/core/errors/app-error";

export const WEBHOOK_TIMESTAMP_HEADER = "x-amos-timestamp";
export const WEBHOOK_DELIVERY_HEADER = "x-amos-delivery-id";
export const WEBHOOK_SIGNATURE_HEADER = "x-amos-signature";

export const DEFAULT_MAX_WEBHOOK_SKEW_SECONDS = 300;
const MIN_SECRET_LENGTH = 16;

export function generateWebhookSecret(): { secret: string; hint: string } {
  const secret = `amos_whsec_${crypto.randomBytes(24).toString("hex")}`;
  return {
    secret,
    hint: `${secret.slice(0, 14)}…${secret.slice(-4)}`,
  };
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Computes canonical HMAC-SHA256 signature binding timestamp + deliveryId + rawBody.
 */
export function signWebhookPayload(params: {
  secret: string;
  timestamp: string;
  deliveryId: string;
  rawBody: string;
}): string {
  if (params.secret.length < MIN_SECRET_LENGTH) {
    throw new ValidationError(
      `Webhook secret phải dài tối thiểu ${MIN_SECRET_LENGTH} ký tự.`,
    );
  }
  const canonical = `${params.timestamp}.${params.deliveryId}.${params.rawBody}`;
  const digest = crypto
    .createHmac("sha256", params.secret)
    .update(canonical, "utf8")
    .digest("hex");
  return `sha256=${digest}`;
}

export interface VerifyWebhookParams {
  secret: string;
  timestampHeader: string | null;
  deliveryIdHeader: string | null;
  signatureHeader: string | null;
  rawBody: string;
  maxSkewSeconds?: number;
  nowMs?: number;
}

export interface VerifiedWebhookMeta {
  deliveryId: string;
  timestampSec: number;
  payloadHash: string;
}

/**
 * Verifies inbound n8n webhook authenticity using:
 * 1) Strict timestamp freshness window (default ±300s)
 * 2) Safe delivery ID format (for DB replay deduplication)
 * 3) Constant-time HMAC-SHA256 verification over `${timestamp}.${deliveryId}.${rawBody}`
 */
export function verifyWebhookSignature(
  params: VerifyWebhookParams,
): VerifiedWebhookMeta {
  if (!params.secret || params.secret.length < MIN_SECRET_LENGTH) {
    throw new UnauthorizedError(
      "Webhook secret chưa được cấu hình hợp lệ cho workspace này.",
    );
  }

  const timestampStr = params.timestampHeader?.trim() ?? "";
  if (!/^(?:\d{10}|\d{13})$/.test(timestampStr)) {
    throw new UnauthorizedError(
      `Thiếu hoặc sai định dạng header '${WEBHOOK_TIMESTAMP_HEADER}' (Unix timestamp 10 chữ số giây hoặc 13 chữ số ms).`,
    );
  }
  // Support 10-digit seconds (canonical)
  const timestampSec =
    timestampStr.length === 13
      ? Math.floor(Number(timestampStr) / 1000)
      : Number(timestampStr);
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const maxSkew = params.maxSkewSeconds ?? DEFAULT_MAX_WEBHOOK_SKEW_SECONDS;
  if (Math.abs(nowSec - timestampSec) > maxSkew) {
    throw new UnauthorizedError(
      `Webhook timestamp đã hết hạn hoặc lệch quá ${maxSkew} giây (chống replay attack).`,
    );
  }

  const deliveryId = params.deliveryIdHeader?.trim() ?? "";
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(deliveryId)) {
    throw new UnauthorizedError(
      `Header '${WEBHOOK_DELIVERY_HEADER}' phải dài 8–128 ký tự hợp lệ.`,
    );
  }

  const rawSig = params.signatureHeader?.trim() ?? "";
  const hexSig = rawSig.startsWith("sha256=") ? rawSig.slice(7) : rawSig;
  if (!/^[0-9a-fA-F]{64}$/.test(hexSig)) {
    throw new UnauthorizedError(
      `Header '${WEBHOOK_SIGNATURE_HEADER}' sai định dạng HMAC-SHA256.`,
    );
  }

  const expectedFull = signWebhookPayload({
    secret: params.secret,
    timestamp: timestampStr,
    deliveryId,
    rawBody: params.rawBody,
  });
  const expectedHex = expectedFull.slice(7);

  const actualBuf = Buffer.from(hexSig.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new UnauthorizedError("Chữ ký HMAC-SHA256 webhook không hợp lệ.");
  }

  return {
    deliveryId,
    timestampSec,
    payloadHash: sha256Hex(params.rawBody),
  };
}
