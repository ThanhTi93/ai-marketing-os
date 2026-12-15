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
import { qualifyLeadSchema } from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:qualify");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = qualifyLeadSchema.parse(body);

    const service = new CrmService();
    const result = await service.qualifyLead({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      leadId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
