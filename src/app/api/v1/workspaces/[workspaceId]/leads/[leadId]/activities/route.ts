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
import { createActivitySchema } from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:activities:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = createActivitySchema.parse(body);

    const service = new CrmService();
    const activity = await service.addActivity({
      actor: access.actor,
      workspaceId,
      leadId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ activity }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
