import {
  apiError,
  apiSuccess,
  extractCorrelationId,
  parseJsonBody,
} from "@/core/errors/api-response";
import { ForbiddenError } from "@/core/errors/app-error";
import {
  assertSameOriginForCookieAuth,
  enforceRateLimit,
  requireWorkspaceAccess,
} from "@/core/security/guard";
import { apiRateLimiter } from "@/core/security/rate-limit";
import { approvalDecisionSchema } from "@/modules/marketing/schemas";
import { createMarketingService } from "@/modules/marketing/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; contentId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "marketing:contents:approve");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, contentId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "content:approve",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Phê duyệt xuất bản bắt buộc phải do người dùng có thẩm quyền thực hiện (không cho phép tự động phê duyệt bằng Service Account).",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = approvalDecisionSchema.parse(body);

    const service = createMarketingService();
    const result = await service.decideApproval(
      access.actor,
      workspaceId,
      contentId,
      parsed,
      correlationId,
    );
    return apiSuccess(result, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
