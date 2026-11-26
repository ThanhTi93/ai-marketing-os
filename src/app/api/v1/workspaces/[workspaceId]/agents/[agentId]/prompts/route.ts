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
import { createAgentPromptSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; agentId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agents:prompts:create");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, agentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng quản trị mới có thể cập nhật System Prompt.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = createAgentPromptSchema.parse(body);

    const service = new AgentService();
    const prompt = await service.createPromptVersion(
      access.actor,
      workspaceId,
      agentId,
      parsed,
      correlationId,
    );
    return apiSuccess({ prompt }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
