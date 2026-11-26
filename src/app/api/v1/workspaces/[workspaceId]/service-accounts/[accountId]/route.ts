import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; accountId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "service-accounts:revoke");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, accountId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "service_accounts:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể thu hồi Service Account.",
      );
    }

    const service = new WorkspaceService();
    await service.revokeServiceAccount(
      access.actor,
      workspaceId,
      accountId,
      correlationId,
    );
    return apiSuccess({ revoked: true, accountId }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
