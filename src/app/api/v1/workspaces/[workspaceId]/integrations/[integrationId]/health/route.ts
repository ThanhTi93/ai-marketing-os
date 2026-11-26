import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import { hasPermission } from "@/config/permissions";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:health:check");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:read",
    );
    const canCheck =
      hasPermission(access.permissions, "integrations:manage") ||
      hasPermission(access.permissions, "publishing:execute");
    if (!canCheck) {
      throw new ForbiddenError(
        "Cần quyền 'integrations:manage' hoặc 'publishing:execute' để kiểm tra sức khỏe kết nối.",
      );
    }

    const service = new IntegrationsService();
    const result = await service.checkIntegrationHealth({
      actor: access.actor,
      workspaceId,
      integrationId,
      correlationId,
    });
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
