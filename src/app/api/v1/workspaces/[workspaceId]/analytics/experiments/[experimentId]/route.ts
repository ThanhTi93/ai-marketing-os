import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { updateExperimentSchema } from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; experimentId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:experiments:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, experimentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = updateExperimentSchema.parse(body);

    const service = new AnalyticsService();
    const experiment = await service.updateExperiment({
      actor: access.actor,
      workspaceId,
      experimentId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ experiment }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
