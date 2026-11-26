import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import { hasPermission } from "@/config/permissions";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { runResearchSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:research:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const service = createMarketingService();
    const reports = await service.listResearch(workspaceId);
    return apiSuccess({ reports }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:research:run");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );
    if (!hasPermission(access.permissions, "agents:execute")) {
      throw new ForbiddenError(
        "Thiếu quyền 'agents:execute' để chạy AI Market Researcher.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = runResearchSchema.parse(body);

    const service = createMarketingService();
    const result = await service.runResearch({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      input: parsed,
      correlationId,
    });
    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
