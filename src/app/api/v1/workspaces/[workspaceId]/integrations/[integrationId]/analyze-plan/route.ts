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
import { analyzeIntegrationAndBuildGrowthPlan } from "@/modules/integrations/channel-planner";
import { analyzeChannelPlanSchema } from "@/modules/integrations/schemas";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:analyze-plan");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );

    const body = await parseJsonBody(request);
    const parsed = analyzeChannelPlanSchema.parse(body);

    const result = await analyzeIntegrationAndBuildGrowthPlan({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      integrationId,
      input: parsed,
      correlationId,
    });

    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
