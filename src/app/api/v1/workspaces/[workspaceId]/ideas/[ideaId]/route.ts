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
import { updateIdeaStatusSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; ideaId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:ideas:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, ideaId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const body = await parseJsonBody(request);
    const parsed = updateIdeaStatusSchema.parse(body);

    const service = createMarketingService();
    const idea = await service.updateIdeaStatus(
      access.actor,
      workspaceId,
      ideaId,
      parsed.status,
      correlationId,
    );
    return apiSuccess({ idea }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:ideas:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, ideaId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );

    const service = createMarketingService();
    const deleted = await service.deleteIdea(
      access.actor,
      workspaceId,
      ideaId,
      correlationId,
    );
    return apiSuccess({ deletedId: deleted.id }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
