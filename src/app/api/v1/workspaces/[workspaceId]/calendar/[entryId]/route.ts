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
  params: Promise<{ workspaceId: string; entryId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:calendar:cancel");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, entryId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:read",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng mới được hủy lịch đăng bài.",
      );
    }
    const canCancel =
      hasPermission(access.permissions, "publishing:execute") ||
      hasPermission(access.permissions, "content:approve");
    if (!canCancel) {
      throw new ForbiddenError(
        "Cần quyền 'publishing:execute' hoặc 'content:approve' để hủy lịch đăng bài.",
      );
    }

    const service = createMarketingService();
    const entry = await service.cancelCalendarEntry(
      access.actor,
      workspaceId,
      entryId,
      correlationId,
    );
    return apiSuccess({ entry }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
