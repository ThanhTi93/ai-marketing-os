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
import { paginationQuerySchema } from "@/modules/workspaces/schemas";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "agent-executions:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "agents:read");

    const url = new URL(request.url);
    const pagination = paginationQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });
    const agentId = url.searchParams.get("agentId")?.trim() || undefined;

    const service = new AgentService();
    const data = await service.listExecutions(workspaceId, {
      ...pagination,
      agentId,
    });

    return apiSuccess(
      {
        ...data,
        limit: pagination.limit,
        offset: pagination.offset,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
