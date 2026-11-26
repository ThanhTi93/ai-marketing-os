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
import { updateIntegrationSchema } from "@/modules/integrations/schemas";
import { IntegrationsService } from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ workspaceId: string; integrationId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:update");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "integrations:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ quản trị viên người dùng mới được cập nhật kết nối nền tảng.",
      );
    }

    const body = await parseJsonBody(request);
    const parsed = updateIntegrationSchema.parse(body);

    const service = new IntegrationsService();
    const integration = await service.updateIntegration(
      access.actor,
      workspaceId,
      integrationId,
      parsed,
      correlationId,
    );
    return apiSuccess({ integration }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const correlationId = extractCorrelationId(request);
  try {
    enforceRateLimit(request, apiRateLimiter, "integrations:delete");
    assertSameOriginForCookieAuth(request);
    const { workspaceId, integrationId } = await context.params;
    const access = await requireWorkspaceAccess(
      request,
      workspaceId,
      "integrations:manage",
    );
    if (access.actor.type !== "user") {
      throw new ForbiddenError(
        "Chỉ quản trị viên người dùng mới được ngắt kết nối nền tảng.",
      );
    }

    const service = new IntegrationsService();
    await service.deleteIntegration(
      access.actor,
      workspaceId,
      integrationId,
      correlationId,
    );
    return apiSuccess({ deleted: true }, correlationId);
  } catch (error) {
    return apiError(error, correlationId);
  }
}
