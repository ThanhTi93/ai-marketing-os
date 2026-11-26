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
import { evaluateExecutionSchema } from "@/modules/agents/schemas";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; executionId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agent-executions:evaluate");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, executionId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "agents:execute",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới có thể gửi đánh giá thủ công từ Playground.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = evaluateExecutionSchema.parse(body);

    const service = new AgentService();
    const evaluation = await service.evaluateExecution(
      access.actor,
      workspaceId,
      executionId,
      parsed,
      correlationId,
    );
    return apiSuccess({ evaluation }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
