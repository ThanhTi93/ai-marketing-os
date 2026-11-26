import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import { hasPermission } from "@/config/permissions";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; contentId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:review");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, contentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:read",
    );

    const canRunQualityGate =
      hasPermission(access.permissions, "content:review") ||
      hasPermission(access.permissions, "content:write");
    if (!canRunQualityGate) {
      throw new ForbiddenError(
        "Cần quyền 'content:review' hoặc 'content:write' để chạy kiểm định Quality Gate.",
      );
    }

    const service = createMarketingService();
    const result = await service.reviewContent({
      actor: access.actor,
      actorPermissions: access.permissions,
      workspaceId,
      contentId,
      correlationId,
    });
    return apiSuccess(result, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
