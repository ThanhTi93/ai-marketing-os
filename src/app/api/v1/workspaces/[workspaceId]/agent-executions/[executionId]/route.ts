import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import {
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { AgentService } from "@/modules/agents/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; executionId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agent-executions:detail");
    const { workspaceId, executionId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const service = new AgentService();
    const detail = await service.getExecutionDetail(workspaceId, executionId);
    return apiSuccess(detail, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
