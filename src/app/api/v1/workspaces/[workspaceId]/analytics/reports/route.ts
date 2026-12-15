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
import { generateReportSchema } from "@/modules/analytics/schemas";
import { AnalyticsService } from "@/modules/analytics/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:reports:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "analytics:read");

    const service = new AnalyticsService();
    const bundle = await service.getDashboardBundle(workspaceId, 30);
    return apiSuccess({ reports: bundle.reports }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "analytics:reports:generate");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "analytics:read",
    );

    const body = await parseJsonBody(request);
    const parsed = generateReportSchema.parse(body);

    const service = new AnalyticsService();
    const result = await service.generateReport({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
