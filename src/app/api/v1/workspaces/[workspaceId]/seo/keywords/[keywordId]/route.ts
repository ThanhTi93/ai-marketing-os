import {
  apiError,
  apiSuccess,
  extractCorrelationId,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; keywordId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:seo:keywords:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, keywordId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:write",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới được xóa từ khóa SEO.",
      );
    }

    const service = createMarketingService();
    await service.deleteSeoKeyword(
      access.actor,
      workspaceId,
      keywordId,
      correlationId,
    );
    return apiSuccess({ deleted: true }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
