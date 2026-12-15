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
import { upsertDailyMetricSchema } from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:metrics:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "analytics:read");

    const service = new AnalyticsService();
    const bundle = await service.getDashboardBundle(workspaceId, 30);
    return apiSuccess({ metrics: bundle.dailyMetrics }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:metrics:upsert");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = upsertDailyMetricSchema.parse(body);

    const service = new AnalyticsService();
    const metric = await service.upsertDailyMetric({
      actor: access.actor,
      workspaceId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ metric }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
