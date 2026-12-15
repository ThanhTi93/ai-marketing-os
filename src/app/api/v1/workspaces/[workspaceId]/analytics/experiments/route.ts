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
import { createExperimentSchema } from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:experiments:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "analytics:read");

    const service = new AnalyticsService();
    const bundle = await service.getDashboardBundle(workspaceId, 30);
    return apiSuccess({ experiments: bundle.experiments }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:experiments:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = createExperimentSchema.parse(body);

    const service = new AnalyticsService();
    const experiment = await service.createExperiment({
      actor: access.actor,
      workspaceId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ experiment }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
