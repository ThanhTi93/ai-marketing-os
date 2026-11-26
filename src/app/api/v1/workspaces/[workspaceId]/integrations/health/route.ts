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
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:health:summary");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const service = new IntegrationsService();
    const summary = await service.getHealthSummary(workspaceId);
    return apiSuccess(summary, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
