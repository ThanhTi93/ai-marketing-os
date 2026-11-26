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
import { paginationQuerySchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "audit-logs:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "audit:read");

    const url = new URL(request.url);
    const pagination = paginationQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });

    const service = new WorkspaceService();
    const data = await service.listAuditLogs(workspaceId, pagination);
    return apiSuccess(
      {
        items: data.items,
        total: data.total,
        limit: pagination.limit,
        offset: pagination.offset,
      },
      correlationId,
    );
  } catch (error) {
    return apiError(error, correlationId);
  }
}
