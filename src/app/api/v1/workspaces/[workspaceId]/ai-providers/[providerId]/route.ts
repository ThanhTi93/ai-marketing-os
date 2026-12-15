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
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; providerId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "ai-providers:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, providerId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể xóa API Key.",
      );
    }

    const service = new AgentService();
    const res = await service.deleteProvider(
      access.actor,
      workspaceId,
      providerId,
      correlationId,
    );
    return apiSuccess(res, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
