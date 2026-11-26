import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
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
