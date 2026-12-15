import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; contentId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:detail");
    const { workspaceId, contentId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const service = createMarketingService();
    const detail = await service.getContentDetail(workspaceId, contentId);
    return apiSuccess(detail, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, contentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const service = createMarketingService();
    const deleted = await service.deleteContentItem(
      access.actor,
      workspaceId,
      contentId,
      correlationId,
    );
    return apiSuccess({ deletedId: deleted.id }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
