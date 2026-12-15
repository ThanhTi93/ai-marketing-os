import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { updateAgentSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; agentId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:detail");
    const { workspaceId, agentId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const service = new AgentService();
    const detail = await service.getAgentDetail(workspaceId, agentId);
    return apiSuccess(detail, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể sửa cấu hình AI Agent.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = updateAgentSchema.parse(body);

    const service = new AgentService();
    const agent = await service.updateAgent(
      access.actor,
      workspaceId,
      agentId,
      parsed,
      correlationId,
    );
    return apiSuccess({ agent }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể xóa AI Agent bản sao.",
      );
    }

    const service = new AgentService();
    await service.deleteAgent(access.actor, workspaceId, agentId, correlationId);
    return apiSuccess({ deleted: true }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
