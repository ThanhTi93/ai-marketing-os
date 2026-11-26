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
import { updateTrendStatusSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; trendId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:trends:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, trendId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = updateTrendStatusSchema.parse(body);

    const service = createMarketingService();
    const trend = await service.updateTrendStatus(
      access.actor,
      workspaceId,
      trendId,
      parsed.status,
      correlationId,
    );
    return apiSuccess({ trend }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
