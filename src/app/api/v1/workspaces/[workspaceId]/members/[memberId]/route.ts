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
  params: Promise<{ workspaceId: string; memberId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "members:remove");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, memberId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "members:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể xóa thành viên.",
      );
    }

    const service = new WorkspaceService();
    await service.removeMember(
      access.actor,
      access.roleSlug,
      workspaceId,
      memberId,
      correlationId,
    );
    return apiSuccess({ removed: true, memberId }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
