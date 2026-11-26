import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ValidationError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { retryPublishingJobSchema } from "@/modules/integrations/schemas";
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; jobId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "publishing:jobs:retry");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, jobId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:execute",
    );

    const rawText = (await request.text()).trim();
    let rawBody: unknown = {};
    if (rawText) {
      try {
        rawBody = JSON.parse(rawText);
      } catch {
        throw new ValidationError("Payload JSON không hợp lệ.");
      }
    }
    const parsed = retryPublishingJobSchema.parse(rawBody);

    const service = new IntegrationsService();
    const result = await service.retryPublishingJob({
      actor: access.actor,
      workspaceId,
      jobId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
