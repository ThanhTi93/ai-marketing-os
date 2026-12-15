import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { enforceRateLimit, requireWorkspaceAccess } from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:overview");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "analytics:read");

    const url = new URL(request.url);
    const daysRaw = Number(url.searchParams.get("days") ?? 30);
    const periodDays =
      Number.isFinite(daysRaw) && daysRaw >= 1 && daysRaw <= 365
        ? Math.floor(daysRaw)
        : 30;

    const service = new AnalyticsService();
    const bundle = await service.getDashboardBundle(workspaceId, periodDays);
    return apiSuccess(bundle, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
