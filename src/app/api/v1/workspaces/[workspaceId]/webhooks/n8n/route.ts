import { apiError, apiSuccess, extractCorrelationId } from "@/core/errors/api-response";
import { AppError, UnauthorizedError } from "@/core/errors/app-error";
import { enforceRateLimit, extractClientIp } from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import {
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from "@/core/security/webhook-hmac";
import { AutomationService } from "@/modules/automation/service";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

async function readBoundedRequestBody(
  request: Request,
  maxBytes: number,
): Promise<string> {
  const clHeader = request.headers.get("content-length");
  if (clHeader !== null) {
    const parsedLen = Number(clHeader.trim());
    if (
      !Number.isFinite(parsedLen) ||
      parsedLen < 0 ||
      parsedLen > maxBytes
    ) {
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        `Payload webhook không hợp lệ hoặc vượt giới hạn ${maxBytes} bytes.`,
        413,
      );
    }
  }

  if (!request.body) {
    return "";
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new AppError(
          "PAYLOAD_TOO_LARGE",
          `Payload webhook vượt quá giới hạn ${maxBytes} bytes.`,
          413,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "automation:webhook:n8n");
    const { workspaceId } = await context.params;

    // Pre-check required HMAC headers BEFORE reading stream to prevent unauthenticated body buffering DoS
    if (
      !request.headers.get(WEBHOOK_TIMESTAMP_HEADER) ||
      !request.headers.get(WEBHOOK_DELIVERY_HEADER) ||
      !request.headers.get(WEBHOOK_SIGNATURE_HEADER)
    ) {
      throw new UnauthorizedError(
        "Thiếu header xác thực HMAC-SHA256 webhook bắt buộc.",
      );
    }

    const rawBody = await readBoundedRequestBody(
      request,
      MAX_WEBHOOK_BODY_BYTES,
    );

    const service = new AutomationService();
    const result = await service.handleInboundN8nWebhook({
      workspaceId,
      rawBody,
      headers: request.headers,
      ipAddress: extractClientIp(request.headers) ?? undefined,
      correlationId,
    });

    return apiSuccess(result, correlationId, 200);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
