import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { updateWorkspaceSchema } from "@/modules/workspaces/schemas";
import { WorkspaceService } from "@/modules/workspaces/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "workspace:get");
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workspace:read",
    );

    const service = new WorkspaceService();
    const workspace = await service.getWorkspace(workspaceId);
    return apiSuccess({ workspace, roleSlug: access.roleSlug }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "workspace:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "workspace:manage",
    );

    const body = await parseJsonBody(request);
    const parsed = updateWorkspaceSchema.parse(body);

    const service = new WorkspaceService();
    const workspace = await service.updateWorkspace(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ workspace }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
