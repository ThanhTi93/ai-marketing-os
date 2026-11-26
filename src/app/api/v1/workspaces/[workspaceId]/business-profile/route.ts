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
import { upsertBrandSchema } from "@/modules/knowledge/schemas";
import { KnowledgeService } from "@/modules/knowledge/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "business-profile:get");
    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(request, workspaceId, "knowledge:read");

    const service = new KnowledgeService();
    const profile = await service.getBusinessProfile(workspaceId);
    return apiSuccess(profile, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "business-profile:upsert");
    assertSameOriginForCookieAuth(request);
    const { workspaceId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "knowledge:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError("Chỉ người dùng mới có thể cập nhật Hồ sơ doanh nghiệp.");
    }

    const body = await parseJsonBody(request);
    const parsed = upsertBrandSchema.parse(body);

    const service = new KnowledgeService();
    const brand = await service.upsertBrand(
      access.actor,
      workspaceId,
      parsed,
      correlationId,
    );
    return apiSuccess({ brand }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
