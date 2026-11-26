import "server-only";
import crypto from "crypto";
import { and, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { ConflictError, ValidationError } from "@/core/errors/app-error";
import { getDb, type Database } from "@/database";
import { idempotencyKeys } from "@/database/schema";
import { sha256Hex } from "./webhook-hmac";

export const IDEMPOTENCY_KEY_HEADER = "idempotency-key";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const IN_PROGRESS_LOCK_TTL_MS = 60 * 1000;

export function extractIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get(IDEMPOTENCY_KEY_HEADER)?.trim();
  if (!raw) return null;
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(raw)) {
    throw new ValidationError(
      "Header 'Idempotency-Key' phải dài 8–128 ký tự (chữ, số, '.', '_', ':', '-').",
    );
  }
  return raw;
}

/**
 * Recursively sorts object keys lexicographically so semantically identical JSON
 * payloads produce identical SHA-256 hashes regardless of key ordering.
 */
function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const val = (value as Record<string, unknown>)[key];
    if (val !== undefined) {
      sorted[key] = canonicalizeValue(val);
    }
  }
  return sorted;
}

export function hashCanonicalPayload(payload: unknown): string {
  const stableJson = JSON.stringify(canonicalizeValue(payload ?? null));
  return sha256Hex(stableJson);
}

function isCacheableStatus(status: number): boolean {
  return status >= 100 && status < 500 && status !== 408 && status !== 429;
}

/**
 * Two-Phase Atomic DB-backed Idempotency Middleware:
 * 1) Cleans up any expired row for the same (workspaceId, key, method, routePath).
 * 2) Atomically reserves an in-progress row (statusCode = 0) via INSERT ... ON CONFLICT DO NOTHING.
 * 3) On conflict: replays cached response if completed & requestHash matches, or throws 409 on payload mismatch / concurrent in-flight execution.
 * 4) On winner: runs `execute()`, persists cacheable (<500, !=408/429) responses, or releases reservation on throw/transient failure.
 */
export async function executeWithIdempotency<
  T extends Record<string, unknown>,
>(params: {
  request: Request;
  workspaceId: string;
  routePath: string;
  requestPayload: unknown;
  correlationId: string;
  execute: () => Promise<{ status: number; body: T }>;
  shouldCache?: (result: { status: number; body: T }) => boolean;
  db?: Database;
  ttlMs?: number;
}): Promise<NextResponse> {
  const key = extractIdempotencyKey(params.request);
  const method = params.request.method.toUpperCase();

  if (!key) {
    const res = await params.execute();
    return NextResponse.json(res.body, {
      status: res.status,
      headers: { "x-correlation-id": params.correlationId },
    });
  }

  const db = params.db ?? getDb();
  const requestHash = hashCanonicalPayload(params.requestPayload);
  const now = new Date();

  // Reclaim expired key if present
  await db
    .delete(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.workspaceId, params.workspaceId),
        eq(idempotencyKeys.idempotencyKey, key),
        eq(idempotencyKeys.method, method),
        eq(idempotencyKeys.routePath, params.routePath),
        lte(idempotencyKeys.expiresAt, now),
      ),
    );

  // Phase 1: Atomic lock reservation before running side effects
  const reservationId = crypto.randomUUID();
  const lockExpiresAt = new Date(Date.now() + IN_PROGRESS_LOCK_TTL_MS);
  const [reserved] = await db
    .insert(idempotencyKeys)
    .values({
      id: reservationId,
      workspaceId: params.workspaceId,
      idempotencyKey: key,
      method,
      routePath: params.routePath,
      requestHash,
      statusCode: 0,
      responseBody: {},
      expiresAt: lockExpiresAt,
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeys.id });

  if (!reserved) {
    const [existing] = await db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.workspaceId, params.workspaceId),
          eq(idempotencyKeys.idempotencyKey, key),
          eq(idempotencyKeys.method, method),
          eq(idempotencyKeys.routePath, params.routePath),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new ConflictError(
        "Xung đột Idempotency-Key đồng thời. Vui lòng thử lại.",
      );
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(
        "Idempotency-Key này đã được sử dụng với nội dung yêu cầu khác.",
      );
    }
    if (existing.statusCode === 0) {
      throw new ConflictError(
        "Yêu cầu với Idempotency-Key này đang được xử lý. Vui lòng thử lại sau giây lát.",
      );
    }

    return NextResponse.json(existing.responseBody, {
      status: existing.statusCode,
      headers: {
        "x-correlation-id": params.correlationId,
        "x-idempotent-replayed": "true",
      },
    });
  }

  // Phase 2: Execute side effects as the single winning owner
  let result: { status: number; body: T };
  try {
    result = await params.execute();
  } catch (err) {
    await db
      .delete(idempotencyKeys)
      .where(eq(idempotencyKeys.id, reservationId))
      .catch(() => {});
    throw err;
  }

  const cacheable =
    isCacheableStatus(result.status) &&
    (params.shouldCache ? params.shouldCache(result) : true);

  if (!cacheable) {
    await db
      .delete(idempotencyKeys)
      .where(eq(idempotencyKeys.id, reservationId))
      .catch(() => {});
  } else {
    const expiresAt = new Date(Date.now() + (params.ttlMs ?? DEFAULT_TTL_MS));
    await db
      .update(idempotencyKeys)
      .set({
        statusCode: result.status,
        responseBody: result.body,
        expiresAt,
      })
      .where(eq(idempotencyKeys.id, reservationId));
  }

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "x-correlation-id": params.correlationId,
      "x-idempotency-key": key,
    },
  });
}
