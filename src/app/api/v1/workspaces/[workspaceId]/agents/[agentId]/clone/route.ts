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
  params: Promise<{ workspaceId: string; agentId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:clone");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ quản trị viên mới có thể nhân bản AI Agent.");
    }

    const service = new AgentService();
    const cloned = await service.cloneAgent(
      access.actor,
      workspaceId,
      agentId,
      correlationId,
    );
    return apiSuccess(cloned, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
