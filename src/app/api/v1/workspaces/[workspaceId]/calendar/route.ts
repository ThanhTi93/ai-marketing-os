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
import { scheduleCalendarSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:calendar:list");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "publishing:read");

    const service = createMarketingService();
    const entries = await service.listCalendar(workspaceId);
    return apiSuccess({ entries }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:calendar:schedule");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "publishing:read",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ người dùng có quyền phê duyệt/xuất bản mới được lên lịch đăng bài.",
      );
    }
    const canSchedule =
      hasPermission(access.permissions, "publishing:execute") ||
      hasPermission(access.permissions, "content:approve");
    if (!canSchedule) {
      throw new ForbiddenError(
        "Cần quyền 'publishing:execute' hoặc 'content:approve' để lên lịch xuất bản.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = scheduleCalendarSchema.parse(body);

    const service = createMarketingService();
    const entry = await service.scheduleContent(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ entry }, correlationId, 201);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
