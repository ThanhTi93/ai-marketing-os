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
import { generateIdeasSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:ideas:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "content:read");

    const service = createMarketingService();
    const ideas = await service.listIdeas(workspaceId);
    return apiSuccess({ ideas }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:ideas:generate");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );
    if (!hasPermission(access.permissions, "agents:execute")) {
      throw new ForbiddenError(
        "Thiếu quyền 'agents:execute' để chạy AI Idea Generator.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = generateIdeasSchema.parse(body);

    const service = createMarketingService();
    const result = await service.generateIdeas({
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
