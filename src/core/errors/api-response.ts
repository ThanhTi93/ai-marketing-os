import crypto from "crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { logger } from "@/lib/logger";
import {
  AppError,
  RateLimitError,
  ValidationError,
  type ErrorCode,
  type ErrorDetail,
} from "./app-error";

export interface ApiMeta {
  correlationId: string;
  timestamp: string;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: ApiMeta;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
  };
  meta: ApiMeta;
}

export function extractCorrelationId(request?: Request): string {
  const incoming = request?.headers.get("x-correlation-id")?.trim();
  if (incoming && incoming.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType && !contentType.includes("application/json")) {
    throw new ValidationError(
      "Content-Type phải là application/json.",
    );
  }

  try {
    return await request.json();
  } catch {
    throw new ValidationError("JSON body không hợp lệ hoặc bị rỗng.");
  }
}

function getPostgresErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") return direct;
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === "object") {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === "string") return nested;
  }
  return null;
}

export function apiSuccess<T>(
  data: T,
  correlationId: string,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse<ApiSuccessEnvelope<T>> {
  const body: ApiSuccessEnvelope<T> = {
    success: true,
    data,
    meta: {
      correlationId,
      timestamp: new Date().toISOString(),
    },
  };

  return NextResponse.json(body, {
    status,
    headers: {
      "x-correlation-id": correlationId,
      ...extraHeaders,
    },
  });
}

export function apiError(
  error: unknown,
  correlationId: string,
): NextResponse<ApiErrorEnvelope> {
  if (error instanceof ZodError) {
    const details: ErrorDetail[] = error.issues.map((issue) => ({
      field: issue.path.join(".") || undefined,
      message: issue.message,
    }));
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu đầu vào không hợp lệ.",
          details,
        },
        meta: { correlationId, timestamp: new Date().toISOString() },
      },
      {
        status: 400,
        headers: { "x-correlation-id": correlationId },
      },
    );
  }

  if (error instanceof RateLimitError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: error.code,
          message: error.message,
        },
        meta: { correlationId, timestamp: new Date().toISOString() },
      },
      {
        status: error.statusCode,
        headers: {
          "x-correlation-id": correlationId,
          "Retry-After": String(error.retryAfterSeconds),
        },
      },
    );
  }

  if (error instanceof AppError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
        meta: { correlationId, timestamp: new Date().toISOString() },
      },
      {
        status: error.statusCode,
        headers: { "x-correlation-id": correlationId },
      },
    );
  }

  // Map PostgreSQL unique constraint violation (23505) to 409 Conflict
  if (getPostgresErrorCode(error) === "23505") {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "CONFLICT",
          message: "Dữ liệu đã tồn tại hoặc xảy ra xung đột đồng thời.",
        },
        meta: { correlationId, timestamp: new Date().toISOString() },
      },
      {
        status: 409,
        headers: { "x-correlation-id": correlationId },
      },
    );
  }

  logger.error("Unhandled API exception", {
    correlationId,
    error: error instanceof Error ? error : String(error),
  });

  return NextResponse.json(
    {
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
      },
      meta: { correlationId, timestamp: new Date().toISOString() },
    },
    {
      status: 500,
      headers: { "x-correlation-id": correlationId },
    },
  );
}
