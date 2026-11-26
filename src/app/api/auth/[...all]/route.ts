import { toNextJsHandler } from "better-auth/next-js";
import { apiError, extractCorrelationId } from "@/core/errors/api-response";
import { enforceRateLimit } from "@/core/security/guard";
import { authRateLimiter } from "@/core/security/rate-limit";
import { getAuth } from "@/modules/auth/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, authRateLimiter, "auth:get");
    const handler = toNextJsHandler(getAuth());
    return await handler.GET(request);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, authRateLimiter, "auth:post");
    const handler = toNextJsHandler(getAuth());
    return await handler.POST(request);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
