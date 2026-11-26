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
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; offeringId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "offerings:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, offeringId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể xóa sản phẩm/dịch vụ.");
    }

    const service = new KnowledgeService();
    await service.deleteOffering(
      access.actor,
      workspaceId,
      offeringId,
      correlationId,
    );
    return apiSuccess({ deleted: true, offeringId }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
