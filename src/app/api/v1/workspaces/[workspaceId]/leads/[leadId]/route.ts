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
import { updateLeadSchema } from "@/modules/crm/schemas";
import { CrmService } from "@/modules/crm/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; leadId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:detail");
    const { workspaceId, leadId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "leads:read");

    const service = new CrmService();
    const detail = await service.getLeadDetail(workspaceId, leadId);
    return apiSuccess(detail, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = updateLeadSchema.parse(body);

    const service = new CrmService();
    const lead = await service.updateLead({
      actor: access.actor,
      workspaceId,
      leadId,
      input: parsed,
      correlationId,
    });
    return apiSuccess({ lead }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "crm:leads:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, leadId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "leads:manage",
    );

    const service = new CrmService();
    await service.deleteLead({
      actor: access.actor,
      workspaceId,
      leadId,
      correlationId,
    });
    return apiSuccess({ deleted: true }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
